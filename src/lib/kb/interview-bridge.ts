import type { InterviewDebrief, ReviewCard } from '../interview/types';
import type { RevisionCreateInput } from './revision-queue/types';
import type { KbDocSummary, KbEdge, ReviewStateFile, StudyPlan } from './types';

/**
 * 学习 ↔ 面试双向连接的纯函数层。
 *
 * 正向：`spaces/interview-sprints/*.md` 冲刺包通过普通 Markdown 链接引用
 * 知识文档，复用现有 corpus `edges`（零新增 frontmatter 字段）推导关联。
 * 反向：模拟考场卡片与真实复盘可生成一键回流 payload，写入复用的修订队列
 * （`channel: 'interview-debrief'`）与复习激活，不新增第二个队列文件。
 */

export const INTERVIEW_SPRINT_PREFIX = 'spaces/interview-sprints/';

export interface SprintLink {
  id: string;
  title: string;
  relPath: string;
  matchedDocCount?: number;
}

export interface InterviewBridgeCorpus {
  docs?: KbDocSummary[] | null;
  edges?: KbEdge[] | null;
}

function normalizeRelPath(value: string | undefined | null): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  return normalized ? normalized : null;
}

function docIdForSourceFile(sourceFile: string | undefined | null): string | null {
  const relPath = normalizeRelPath(sourceFile);
  if (!relPath) return null;
  return relPath.replace(/\.md$/i, '');
}

function resolveDocRef(
  docId: string | undefined | null,
  sourceFile: string | undefined | null,
  docsById: Map<string, KbDocSummary>
): { docId: string; relPath: string } | null {
  if (docId && docsById.has(docId)) {
    const doc = docsById.get(docId)!;
    return doc.kind === 'md' ? { docId: doc.id, relPath: doc.relPath } : null;
  }
  const fromSource = docIdForSourceFile(sourceFile);
  if (fromSource && docsById.has(fromSource)) {
    const doc = docsById.get(fromSource)!;
    return doc.kind === 'md' ? { docId: doc.id, relPath: doc.relPath } : null;
  }
  return null;
}

function sprintDocs(docs: KbDocSummary[] | null | undefined): KbDocSummary[] {
  return (docs ?? []).filter(
    (doc) =>
      doc.kind === 'md' &&
      typeof doc.relPath === 'string' &&
      doc.relPath.replace(/\\/g, '/').startsWith(INTERVIEW_SPRINT_PREFIX)
  );
}

/**
 * Sprint documents that reference any of `docIds` through outgoing links.
 * Output is deduped per sprint and stable-sorted by id.
 */
export function buildSprintLinksForDocs(
  docIds: Iterable<string> | null | undefined,
  corpus: InterviewBridgeCorpus
): SprintLink[] {
  const targets = new Set(docIds ?? []);
  if (targets.size === 0) return [];
  const edges = corpus.edges ?? [];
  const links: SprintLink[] = [];
  for (const sprint of sprintDocs(corpus.docs)) {
    const matched = new Set<string>();
    for (const edge of edges) {
      if (edge.source !== sprint.id) continue;
      if (!targets.has(edge.target)) continue;
      matched.add(edge.target);
    }
    if (matched.size === 0) continue;
    links.push({
      id: sprint.id,
      title: sprint.title,
      relPath: sprint.relPath,
      matchedDocCount: matched.size,
    });
  }
  return links.sort((a, b) => a.id.localeCompare(b.id));
}

export function buildSprintLinksForDoc(
  docId: string | null | undefined,
  corpus: InterviewBridgeCorpus
): SprintLink[] {
  return docId ? buildSprintLinksForDocs([docId], corpus) : [];
}

/** Sprint links for every effective core doc in a study plan. */
export function buildSprintLinksForPlan(
  plan: StudyPlan | null | undefined,
  corpus: InterviewBridgeCorpus
): SprintLink[] {
  if (!plan) return [];
  const coreIds = new Set<string>();
  for (const stage of plan.stages ?? []) {
    for (const doc of stage.coreDocs ?? []) {
      if (doc.docId && !doc.broken) coreIds.add(doc.docId);
    }
  }
  return buildSprintLinksForDocs(coreIds, corpus);
}

export interface InterviewCardBridgeAction {
  docId: string;
  relPath: string;
  /** 文档尚未首测/入复习时，先写入 learned + 次日 FSRS 激活。 */
  needsEnroll: boolean;
  queueInput: RevisionCreateInput;
}

function cardNote(card: Pick<ReviewCard, 'topic' | 'question' | 'answerMarkdown'>): string {
  const topic = card.topic?.trim();
  const question = card.question?.trim();
  const parts = ['模拟考场卡壳，请伴学带练。'];
  if (topic) parts.push(`主题：${topic}`);
  if (question) parts.push(`题目：${question}`);
  return parts.join('\n');
}

/**
 * Resolves a mock-arena review card into bridge actions. Returns null when the
 * card cannot be tied to a real Markdown KB document, so the UI hides both the
 * review and companion buttons instead of rendering dead actions.
 */
export function buildInterviewCardBridgeAction(
  card: Pick<ReviewCard, 'id' | 'docId' | 'sourceFile' | 'topic' | 'question' | 'answerMarkdown'> | null | undefined,
  docsById: Map<string, KbDocSummary>,
  reviewState?: Pick<ReviewStateFile, 'docs'> | null
): InterviewCardBridgeAction | null {
  if (!card || !card.id) return null;
  const resolved = resolveDocRef(card.docId, card.sourceFile, docsById);
  if (!resolved) return null;
  const record = reviewState?.docs?.[resolved.docId];
  const needsEnroll = !record || ((record.reviewCount ?? 0) === 0 && !record.enrolledAt);
  return {
    docId: resolved.docId,
    relPath: resolved.relPath,
    needsEnroll,
    queueInput: {
      channel: 'interview-debrief',
      kind: 'question',
      intent: 'deepen',
      planId: null,
      relPath: resolved.relPath,
      anchor: { kind: 'document' },
      note: cardNote(card),
      dedupeKey: `interview-card:${card.id}`,
    },
  };
}

export interface InterviewDebriefBridgeAction {
  docId: string;
  relPath: string;
  gapSummary: string;
  queueInput: RevisionCreateInput;
}

function debriefNote(debrief: Pick<InterviewDebrief, 'company' | 'round' | 'sections'>): {
  note: string;
  gapSummary: string;
} {
  const header = [debrief.company, debrief.round].filter(Boolean).join(' · ');
  const gaps = debrief.sections?.gaps?.trim();
  const gapSummary = gaps || '复盘正文未单列薄弱点，请伴学结合对话记录带练。';
  const lines = ['真实面试复盘暴露短板，请伴学带练。'];
  if (header) lines.push(`场次：${header}`);
  lines.push(`短板摘要：${gapSummary}`);
  return { note: lines.join('\n'), gapSummary };
}

/**
 * Builds the "send this debrief's gaps to the companion queue" payload. The
 * dedupe key makes repeated clicks idempotent; no valid Markdown source file
 * means no action (and the UI hides the button).
 */
export function buildInterviewDebriefBridgeAction(
  debrief: Pick<
    InterviewDebrief,
    'id' | 'docId' | 'sourceFile' | 'company' | 'round' | 'sections'
  > | null | undefined,
  docsById: Map<string, KbDocSummary>
): InterviewDebriefBridgeAction | null {
  if (!debrief || !debrief.id) return null;
  const resolved = resolveDocRef(debrief.docId, debrief.sourceFile, docsById);
  if (!resolved) return null;
  const { note, gapSummary } = debriefNote(debrief);
  return {
    docId: resolved.docId,
    relPath: resolved.relPath,
    gapSummary,
    queueInput: {
      channel: 'interview-debrief',
      kind: 'question',
      intent: 'deepen',
      planId: null,
      relPath: resolved.relPath,
      anchor: { kind: 'document' },
      note,
      dedupeKey: `interview-debrief:${debrief.id}`,
    },
  };
}