import * as studyPlanCoreModule from '../../../cli/src/lib/study-plan/core.js';
import { learningModel } from './learning-model';
import type {
  KbCorpusResponse,
  PlanProgressSummary,
  PlanStatus,
  StudyPlan,
  WeakSpotSummary,
} from './types';

const studyPlanPathHelpers = studyPlanCoreModule as unknown as {
  resolveRelativePath(fromRelPath: string, rawTarget: string): string | null;
  docIdFromRelPath(relPath: string): string;
};

/**
 * `/plans` 与 `DocPlanBar` 共用的派生视图。
 *
 * 所有进度都从 corpus 的 `plans` + `learningState` + `reviewState` 现算，
 * 不新增服务端缓存字段；旧数据结构（缺 learningState / reviewState / weakSpots）
 * 一律按空值降级，保证渲染零报错。
 */

export interface PlanWithProgress {
  plan: StudyPlan;
  progress: PlanProgressSummary;
}

export interface PlanViewInput {
  plans?: StudyPlan[] | null;
  learningState?: KbCorpusResponse['learningState'] | null;
  reviewState?: KbCorpusResponse['reviewState'] | null;
  dueIds?: string[] | null;
  weakSpots?: WeakSpotSummary | null;
}

export function buildPlanEntries(input: PlanViewInput): PlanWithProgress[] {
  const plans = input.plans ?? [];
  return plans.map((plan) => ({
    plan,
    progress: derivePlanProgressFor(plan, input),
  }));
}

export function derivePlanProgressFor(
  plan: StudyPlan,
  input: Omit<PlanViewInput, 'plans'>
): PlanProgressSummary {
  const learningState = input.learningState ?? null;
  const reviewState = input.reviewState ?? { version: 1, updatedAt: '', docs: {} };
  const dueDocIds = input.dueIds ?? [];
  const activeWeakSpots = (input.weakSpots?.spots ?? []).map((spot) => ({
    docId: spot.docId,
    key: spot.key,
  }));
  return learningModel.derivePlanProgress(plan, {
    learningState: learningState ?? undefined,
    reviewState,
    dueDocIds,
    activeWeakSpots,
  });
}

/** Pinned plans float to the top inside the current status filter. */
export function sortPlanEntries(entries: PlanWithProgress[]): PlanWithProgress[] {
  return [...entries].sort((a, b) => {
    if (a.progress.pinned !== b.progress.pinned) return a.progress.pinned ? -1 : 1;
    return a.plan.id.localeCompare(b.plan.id);
  });
}

export function filterPlanEntries(
  entries: PlanWithProgress[],
  status: PlanStatus | 'all'
): PlanWithProgress[] {
  const filtered =
    status === 'all' ? entries : entries.filter((entry) => entry.progress.status === status);
  return sortPlanEntries(filtered);
}

export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
  active: '进行中',
  paused: '已暂停',
  completed: '已完成',
};

export const PLAN_STATUS_BADGES: Record<PlanStatus, string> = {
  active: 'border-blue-200 bg-blue-50 text-blue-800',
  paused: 'border-amber-200 bg-amber-50 text-amber-800',
  completed: 'border-emerald-200 bg-emerald-50 text-emerald-800',
};

export const PLAN_TABS: Array<{ key: PlanStatus | 'all'; label: string }> = [
  { key: 'active', label: '进行中' },
  { key: 'completed', label: '已完成' },
  { key: 'paused', label: '已暂停' },
  { key: 'all', label: '全部' },
];

export type PlanPrimaryAction =
  | { kind: 'review' }
  | { kind: 'continue'; docId: string; title: string }
  | { kind: 'detail' };

/**
 * The card's primary action only offers 去复习 when every core doc is learned.
 * Empty plans (no core docs) and plans whose remaining docs are archived fall
 * back to opening the plan detail instead of a misleading review shortcut.
 */
export function planPrimaryAction(progress: PlanProgressSummary): PlanPrimaryAction {
  const { learning } = progress;
  if (learning.total > 0 && learning.learned >= learning.total) {
    return { kind: 'review' };
  }
  if (learning.nextDoc) {
    return {
      kind: 'continue',
      docId: learning.nextDoc.docId,
      title: learning.nextDoc.title,
    };
  }
  return { kind: 'detail' };
}

/**
 * Resolves a plan-relative journal path into the document id used by the App.
 * Broken/missing journals still produce the best-effort id; callers decide
 * whether the target exists in the current corpus.
 */
export function resolvePlanLinkedDocId(
  plan: StudyPlan,
  relativePath: string | null | undefined
): string | null {
  if (!relativePath) return null;
  const relPath = studyPlanPathHelpers.resolveRelativePath(plan.relPath, relativePath);
  return relPath ? studyPlanPathHelpers.docIdFromRelPath(relPath) : null;
}