import type {
  DocReviewRecord,
  KbDocSummary,
  WeakSpotSummary,
  WeakSpotSummaryItem,
} from './types';

export const WEAK_SPOT_BATCH_SIZE = 5;

/** 文档作用域复合键：同标题/同锚点的弱点在不同文档间不会互相覆盖。 */
export function weakSpotIdentityKey(docId: string, key: string): string {
  return `${docId}::${key}`;
}

export interface WeakSpotCandidate {
  docId: string;
  docTitle: string;
  docLayer: KbDocSummary['layer'];
  key: string;
  currentKey: string;
  kind: WeakSpotSummaryItem['kind'];
  anchorId: string;
  title: string;
  titleSnapshot: string;
  stuckCount: number;
  markedAt: string;
  lastTestedAt?: string;
  dueDate: string | null;
  scheduled: boolean;
}

type ReviewDocLike = Pick<DocReviewRecord, 'dueDate' | 'reviewCount' | 'mastery'>;

function isScheduled(record: ReviewDocLike | undefined): boolean {
  if (!record) return false;
  return record.reviewCount > 0 && record.mastery !== 'untested';
}

function compareCandidates(a: WeakSpotCandidate, b: WeakSpotCandidate): number {
  if (a.stuckCount !== b.stuckCount) return b.stuckCount - a.stuckCount;

  // 从未测试过的弱点优先。
  const testedA = a.lastTestedAt ?? '';
  const testedB = b.lastTestedAt ?? '';
  if (testedA !== testedB) return testedA < testedB ? -1 : 1;

  // 已进入 FSRS 排期的文档优先，其内部按 dueDate 升序。
  if (a.scheduled !== b.scheduled) return a.scheduled ? -1 : 1;
  const dueA = a.scheduled ? (a.dueDate ?? '9999-12-31') : '9999-12-31';
  const dueB = b.scheduled ? (b.dueDate ?? '9999-12-31') : '9999-12-31';
  if (dueA !== dueB) return dueA < dueB ? -1 : 1;

  if (a.markedAt !== b.markedAt) return a.markedAt < b.markedAt ? -1 : 1;
  return 0;
}

export function sortWeakSpotCandidates(
  candidates: WeakSpotCandidate[]
): WeakSpotCandidate[] {
  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort((a, b) => compareCandidates(a.candidate, b.candidate) || a.index - b.index)
    .map((entry) => entry.candidate);
}

/**
 * 只改变顺序不改变集合：按各文档在批次内的首次出现顺序，把同文档弱点聚成相邻项。
 */
export function clusterWithinBatch(
  items: WeakSpotCandidate[]
): WeakSpotCandidate[] {
  const docOrder: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.docId)) continue;
    seen.add(item.docId);
    docOrder.push(item.docId);
  }
  return docOrder.flatMap((docId) => items.filter((item) => item.docId === docId));
}

function toCandidate(
  spot: WeakSpotSummaryItem,
  doc: KbDocSummary,
  record: ReviewDocLike | undefined
): WeakSpotCandidate {
  return {
    docId: spot.docId,
    docTitle: doc.title,
    docLayer: doc.layer,
    key: spot.key,
    currentKey: spot.currentKey,
    kind: spot.kind,
    anchorId: spot.anchorId,
    title: spot.title,
    titleSnapshot: spot.titleSnapshot,
    stuckCount: spot.stuckCount,
    markedAt: spot.markedAt,
    lastTestedAt: spot.lastTestedAt,
    dueDate: record?.dueDate ?? null,
    scheduled: isScheduled(record),
  };
}

/**
 * 跨文档弱点补漏切片流：仅 Markdown 文档、跳过漂移项（summary.spots 已对账），
 * 排序后按 `limit` 切批，并在每批内做同文档相邻聚类。
 */
export function buildWeakSpotBatches(
  summary: WeakSpotSummary,
  docs: KbDocSummary[],
  reviewDocs: Record<string, ReviewDocLike | undefined>,
  options?: {
    limit?: number;
    excludeKeys?: ReadonlySet<string>;
    excludeDocIds?: ReadonlySet<string>;
  }
): WeakSpotCandidate[][] {
  const limit = Math.max(1, options?.limit ?? WEAK_SPOT_BATCH_SIZE);
  const docById = new Map(
    docs.filter((doc) => doc.kind === 'md').map((doc) => [doc.id, doc])
  );

  const candidates: WeakSpotCandidate[] = [];
  for (const spot of summary.spots) {
    if (options?.excludeKeys?.has(weakSpotIdentityKey(spot.docId, spot.key))) {
      continue;
    }
    if (options?.excludeDocIds?.has(spot.docId)) continue;
    if (spot.docId.startsWith('studio/')) continue;
    const doc = docById.get(spot.docId);
    if (!doc || doc.relPath.startsWith('studio/')) continue;
    candidates.push(toCandidate(spot, doc, reviewDocs[spot.docId]));
  }

  const sorted = sortWeakSpotCandidates(candidates);
  const batches: WeakSpotCandidate[][] = [];
  for (let start = 0; start < sorted.length; start += limit) {
    batches.push(clusterWithinBatch(sorted.slice(start, start + limit)));
  }
  return batches;
}

/** 当前轮首批（首页与空态入口使用）。 */
export function buildWeakSpotSlices(
  summary: WeakSpotSummary,
  docs: KbDocSummary[],
  reviewDocs: Record<string, ReviewDocLike | undefined>,
  limit = WEAK_SPOT_BATCH_SIZE
): WeakSpotCandidate[] {
  return buildWeakSpotBatches(summary, docs, reviewDocs, { limit })[0] ?? [];
}