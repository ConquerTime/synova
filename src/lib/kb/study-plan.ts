import * as studyPlanCoreModule from '../../../cli/src/lib/study-plan/core.js';
import { resolveRelativeDocId } from './parser';
import type { KbDocDetail, KbRoute, PlanStatus, StudyPlan, StudyPlanStage } from './types';

/**
 * `cli/src/lib/study-plan/core.js` 是 App 与 CLI 共用的解析契约。
 * 这里补上 App 侧的文件扫描、相对链接解析与 fallback 路线拼装。
 */

export interface StudyPlanCore {
  STUDY_PLAN_DIR_REL: string;
  PLAN_STATUSES: PlanStatus[];
  parseFrontmatter(markdown: string): { data: Record<string, unknown>; body: string };
  normalizePlanFrontmatter(frontmatter: Record<string, unknown>): {
    title: string | null;
    domain: string | null;
    status: PlanStatus;
    statusSource: 'plan_status' | 'status' | 'default';
    journal: string | null;
    labRef: string | null;
    map: string | null;
    related: string[];
  };
  resolveRelativePath(fromRelPath: string, rawTarget: string): string | null;
  extractStages(
    markdown: string,
    fromRelPath: string,
    resolveLink?: (fromRelPath: string, rawTarget: string) => unknown
  ): StudyPlanStage[];
  buildFallbackStage(members: unknown[], title?: string): StudyPlanStage;
  parseStudyPlan(input: {
    planId?: string;
    relPath: string;
    markdown: string;
    frontmatter?: Record<string, unknown>;
    bodyMarkdown?: string;
    resolveLink?: (fromRelPath: string, rawTarget: string) => unknown;
    fallbackMembers?: unknown[];
    fallbackTitle?: string;
  }): StudyPlan;
  docIdFromRelPath(relPath: string): string;
}

export const studyPlanCore = studyPlanCoreModule as unknown as StudyPlanCore;

const PLAN_DIR_PREFIX = `${studyPlanCore.STUDY_PLAN_DIR_REL}/`;

function docIdForRelPath(relPath: string): string {
  return studyPlanCore.docIdFromRelPath(relPath);
}

interface PlanLinkResolution {
  docId: string | null;
  broken: boolean;
  kind: 'md' | 'html';
}

function buildResolver(docs: KbDocDetail[]) {
  const byRelPath = new Map(docs.map((doc) => [doc.relPath, doc]));
  return (fromRelPath: string, rawTarget: string): PlanLinkResolution | null => {
    const relPath = studyPlanCore.resolveRelativePath(fromRelPath, rawTarget);
    if (!relPath) return null;
    const doc = byRelPath.get(relPath);
    if (doc) return { docId: doc.id, broken: false, kind: doc.kind };
    // The target is a real relative document path but the file is missing.
    return { docId: null, broken: true, kind: /\.html?$/i.test(relPath) ? 'html' : 'md' };
  };
}

function fallbackMembersFor(
  planRelPath: string,
  frontmatter: { map: string | null; related: string[] },
  docs: KbDocDetail[],
  docsByRelPath: Map<string, KbDocDetail>,
  routes: KbRoute[]
) {
  const mapRel = frontmatter.map
    ? studyPlanCore.resolveRelativePath(planRelPath, frontmatter.map)
    : null;
  const relatedRels = frontmatter.related
    .map((target) => studyPlanCore.resolveRelativePath(planRelPath, target))
    .filter((rel): rel is string => Boolean(rel));

  const candidateMapIds = [mapRel, ...relatedRels]
    .filter((rel): rel is string => Boolean(rel))
    .map((rel) => docIdForRelPath(rel));
  const route = routes.find((candidate) => candidateMapIds.includes(candidate.mapDocId));
  if (route) {
    return {
      title: route.title,
      members: route.members.map((member) => {
        const relPath = studyPlanCore.resolveRelativePath(planRelPath, member.rawTarget);
        const doc = member.docId
          ? docs.find((candidate) => candidate.id === member.docId)
          : relPath
            ? docsByRelPath.get(relPath)
            : undefined;
        return {
          label: member.title,
          rawTarget: member.rawTarget,
          relPath: doc?.relPath ?? relPath ?? member.rawTarget,
          docId: doc?.id ?? null,
          kind: doc?.kind ?? 'md',
          layer: doc?.layer ?? null,
          broken: Boolean(member.broken) || !doc,
        };
      }),
    };
  }

  const members = relatedRels
    .map((relPath) => {
      const doc = docsByRelPath.get(relPath);
      return {
        label: doc?.title ?? relPath,
        rawTarget: relPath,
        relPath,
        docId: doc?.id ?? null,
        kind: doc?.kind ?? 'md',
        layer: doc?.layer ?? relPath.split('/')[0],
        broken: !doc,
      };
    })
    .filter((member) => member.layer === 'wiki' || member.layer === 'self');

  return { title: undefined as string | undefined, members };
}

/** Parses every non-underscore Markdown file under `spaces/study-plans/`. */
export function parseStudyPlans(docs: Iterable<KbDocDetail>, routes: KbRoute[]): StudyPlan[] {
  const allDocs = Array.from(docs);
  const docsByRelPath = new Map(allDocs.map((doc) => [doc.relPath, doc]));
  const resolveLink = buildResolver(allDocs);
  const plans: StudyPlan[] = [];

  for (const doc of allDocs) {
    if (doc.kind !== 'md') continue;
    if (!doc.relPath.startsWith(PLAN_DIR_PREFIX)) continue;
    const base = doc.relPath.slice(PLAN_DIR_PREFIX.length);
    if (!base || base.includes('/') || base.startsWith('_')) continue;

    const frontmatterData = doc.frontmatter ?? {};
    const normalized = studyPlanCore.normalizePlanFrontmatter(frontmatterData);
    const fallback = fallbackMembersFor(
      doc.relPath,
      normalized,
      allDocs,
      docsByRelPath,
      routes
    );

    plans.push(
      studyPlanCore.parseStudyPlan({
        planId: doc.id,
        relPath: doc.relPath,
        markdown: doc.bodyMarkdown,
        frontmatter: doc.frontmatter,
        resolveLink,
        fallbackMembers: fallback.members,
        fallbackTitle: fallback.title,
      })
    );
  }

  return plans.sort((a, b) => a.id.localeCompare(b.id));
}

/** The URL `?plan=` value wins when it names a known plan; decode is best-effort. */
export function parsePlanId(
  raw: string | null | undefined,
  knownPlanIds?: Iterable<string>
): string | null {
  if (!raw) return null;
  const known = knownPlanIds ? new Set(knownPlanIds) : null;
  if (known?.has(raw)) return raw;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // keep raw
  }
  if (!known) return decoded;
  return known.has(decoded) ? decoded : null;
}

/** Finds the plan containing a document (first match, deterministic order). */
export function findPlanForDoc(plans: StudyPlan[], docId: string): StudyPlan | null {
  for (const plan of plans) {
    for (const stage of plan.stages) {
      if (stage.coreDocs.some((doc) => doc.docId === docId && !doc.broken)) return plan;
    }
  }
  return null;
}

/** Finds the stage containing a document. */
export function findStageForDoc(plan: StudyPlan, docId: string): StudyPlanStage | null {
  for (const stage of plan.stages) {
    if (stage.coreDocs.some((doc) => doc.docId === docId && !doc.broken)) return stage;
  }
  return null;
}

/**
 * Flat, deduped openable core-doc sequence for a plan; broken placeholders keep
 * their position in the plan model but are excluded from prev/next navigation.
 */
export function buildPlanDocSequence(plan: StudyPlan): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const stage of plan.stages) {
    for (const doc of stage.coreDocs) {
      if (!doc.docId || doc.broken || seen.has(doc.docId)) continue;
      seen.add(doc.docId);
      ids.push(doc.docId);
    }
  }
  return ids;
}

export function buildPlanDocHref(docId: string, planId: string): string {
  const base = `/doc/${docId.split('/').map(encodeURIComponent).join('/')}`;
  return `${base}?plan=${encodeURIComponent(planId)}`;
}