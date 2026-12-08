import { selectStandaloneDocs } from './learning-model';
import { buildPlanEntries, type PlanWithProgress } from './plan-view';
import { buildPlanDocHref } from './study-plan';
import type {
  DocLearningStatus,
  KbCorpusResponse,
  KbDocSummary,
  KbHealthSummary,
  PlanProgressSummary,
} from './types';
import type { RevisionItemView } from './revision-queue/types';

/**
 * `/` 今日行动台的纯视图模型。
 *
 * 首页只围绕「今日推进·学新 / 今日巩固·复习 / 面试冲刺与短板」做决策，
 * 健康台账收口为页眉胶囊与抽屉。所有排序、文案与跳转都先在这里算好，
 * 组件不再自行推导；旧版 `.kb/` 侧车缺失或字段为 `undefined` 时一律降级。
 */

export interface HomePlanCta {
  kind: 'review' | 'continue' | 'detail';
  label: string;
  href: string;
}

export interface HomeFocusPlan {
  plan: PlanWithProgress['plan'];
  progress: PlanProgressSummary;
  cta: HomePlanCta;
}

export interface HomeStandaloneItem {
  id: string;
  title: string;
  relPath: string;
  layer: KbDocSummary['layer'];
  status: KbDocSummary['status'];
  mtimeIso: string;
}

export interface HomeReviewCta {
  state: 'weak' | 'due' | 'clear';
  label: string;
  href: string;
  weakCount: number;
  dueCount: number;
  secondary: { label: string; href: string } | null;
}

export interface HomeInterviewView {
  sprints: Array<{ id: string; title: string; relPath: string }>;
  gapCount: number;
}

export interface HomeHealthView {
  brokenLinks: number;
  undigestedSources: number;
  orphanDocs: number;
  staleDocs: number;
  total: number;
}

export interface HomeView {
  focusPlans: HomeFocusPlan[];
  emptyPlanCta: { label: string; href: string };
  standalone: { total: number; preview: HomeStandaloneItem[]; docs: HomeStandaloneItem[] };
  review: HomeReviewCta;
  interview: HomeInterviewView;
  health: HomeHealthView;
}

export interface HomeViewInput {
  docs?: KbCorpusResponse['docs'] | null;
  plans?: KbCorpusResponse['plans'] | null;
  learningState?: KbCorpusResponse['learningState'] | null;
  reviewState?: KbCorpusResponse['reviewState'] | null;
  dueIds?: string[] | null;
  weakSpots?: KbCorpusResponse['weakSpots'] | null;
  revisionItems?: RevisionItemView[] | null;
  health?: Partial<KbHealthSummary> | null;
  maxPlans?: number;
  standalonePreviewLimit?: number;
}

const SPRINT_DIR_PREFIX = 'spaces/interview-sprints/';

export function homeReviewCta(weakCount: number, dueCount: number): HomeReviewCta {
  if (weakCount > 0) {
    return {
      state: 'weak',
      label: '开始今日复习（先补弱点）',
      href: '/review?tab=weak-spots',
      weakCount,
      dueCount,
      secondary: null,
    };
  }
  if (dueCount > 0) {
    return {
      state: 'due',
      label: '开始今日到期复习',
      href: '/review',
      weakCount,
      dueCount,
      secondary: null,
    };
  }
  return {
    state: 'clear',
    label: '今日记忆已清零',
    href: '/review',
    weakCount,
    dueCount,
    secondary: { label: '去推进学习计划', href: '/plans' },
  };
}

/** 活跃面试复盘短板：仅 `open` / `needs-info` 且来源为 `interview-debrief`。 */
export function isActiveInterviewGap(
  item: Pick<RevisionItemView, 'channel' | 'status'> | null | undefined
): boolean {
  if (!item) return false;
  return (
    (item.channel as string) === 'interview-debrief' &&
    (item.status === 'open' || item.status === 'needs-info')
  );
}

export function standaloneBarCopy(status: DocLearningStatus): {
  primaryLabel: string;
  archiveLabel: string;
} | null {
  if (status === 'not_started' || status === 'in_progress') {
    return {
      primaryLabel: '消化完成 · 加入定期复习',
      archiveLabel: '读完归档 · 不入复习',
    };
  }
  return null;
}

function homePlanCta(entry: PlanWithProgress): HomePlanCta {
  const { plan, progress } = entry;
  const { learning } = progress;
  if (learning.total > 0 && learning.learned >= learning.total) {
    return { kind: 'review', label: '去复习', href: '/review' };
  }
  if (learning.nextDoc) {
    return {
      kind: 'continue',
      label: `继续学习：${learning.nextDoc.title}`,
      href: buildPlanDocHref(learning.nextDoc.docId, plan.id),
    };
  }
  return { kind: 'detail', label: '查看计划详情', href: '/plans' };
}

function planActivityAt(planId: string, input: HomeViewInput): string {
  return input.learningState?.plans?.[planId]?.updatedAt ?? '';
}

function sortFocusEntries(entries: PlanWithProgress[], input: HomeViewInput): PlanWithProgress[] {
  return [...entries].sort((a, b) => {
    if (a.progress.pinned !== b.progress.pinned) return a.progress.pinned ? -1 : 1;
    const activityDelta = planActivityAt(b.plan.id, input).localeCompare(
      planActivityAt(a.plan.id, input)
    );
    if (activityDelta !== 0) return activityDelta;
    return a.plan.id.localeCompare(b.plan.id);
  });
}

function toStandaloneItem(doc: KbDocSummary): HomeStandaloneItem {
  return {
    id: doc.id,
    title: doc.title,
    relPath: doc.relPath,
    layer: doc.layer,
    status: doc.status,
    mtimeIso: doc.mtimeIso,
  };
}

function sameId(a: { id: string }, b: { id: string }): boolean {
  return a.id === b.id;
}

export function buildHomeView(input: HomeViewInput = {}): HomeView {
  const docs = input.docs ?? [];
  const entries = buildPlanEntries({
    plans: input.plans ?? [],
    learningState: input.learningState ?? null,
    reviewState: input.reviewState ?? null,
    dueIds: input.dueIds ?? [],
    weakSpots: input.weakSpots ?? null,
  });
  const activeEntries = sortFocusEntries(
    entries.filter((entry) => entry.progress.status === 'active'),
    input
  );
  const maxPlans = input.maxPlans ?? 2;
  const focusPlans = activeEntries.slice(0, maxPlans).map((entry) => ({
    plan: entry.plan,
    progress: entry.progress,
    cta: homePlanCta(entry),
  }));

  const standaloneDocs = selectStandaloneDocs({
    docs,
    plans: input.plans ?? [],
    learningState: input.learningState ?? null,
    reviewState: input.reviewState ?? null,
  }).map(toStandaloneItem);
  const previewLimit = input.standalonePreviewLimit ?? 3;

  const sprintDocs = docs.filter((doc) => {
    if (doc.kind !== 'md' || typeof doc.relPath !== 'string') return false;
    return doc.relPath.replace(/\\/g, '/').startsWith(SPRINT_DIR_PREFIX);
  });
  const gapCount = (input.revisionItems ?? []).filter((item) => isActiveInterviewGap(item)).length;

  const health: HomeHealthView = {
    brokenLinks: input.health?.brokenLinks?.length ?? 0,
    undigestedSources: input.health?.undigestedSources?.length ?? 0,
    orphanDocs: input.health?.orphanDocs?.length ?? 0,
    staleDocs: input.health?.staleDocs?.length ?? 0,
    total: 0,
  };
  health.total =
    health.brokenLinks + health.undigestedSources + health.orphanDocs + health.staleDocs;

  return {
    focusPlans,
    emptyPlanCta: { label: '前往学习计划建立第一篇', href: '/plans' },
    standalone: {
      total: standaloneDocs.length,
      preview: standaloneDocs.slice(0, previewLimit),
      docs: standaloneDocs,
    },
    review: homeReviewCta(input.weakSpots?.activeCount ?? 0, (input.dueIds ?? []).length),
    interview: {
      sprints: sprintDocs
        .map((doc) => ({ id: doc.id, title: doc.title, relPath: doc.relPath }))
        .filter(
          (sprint, index, all) => all.findIndex((candidate) => sameId(candidate, sprint)) === index
        ),
      gapCount,
    },
    health,
  };
}