/**
 * `.kb/learning-state.json` 的纯数据模型与双进度聚合（零 Node 依赖）。
 *
 * 存储层（`core.js`）只负责原子读写；所有状态归一、旧数据推导与
 * “学习推进度 / 复习稳固度”口径都在这里单点定义，App 客户端与 CLI 共用。
 */

export const LEARNING_STATE_VERSION = 1;
export const DOC_LEARNING_STATUSES = ['not_started', 'in_progress', 'learned', 'archived'];
export const PLAN_STATUS_OVERRIDES = ['active', 'paused', 'completed'];

export const DOC_LEARNING_LABELS = {
  not_started: '未开始',
  in_progress: '学习中',
  learned: '已学完',
  archived: '已归档',
};

function nowIso(now) {
  return (now instanceof Date ? now : new Date(now ?? Date.now())).toISOString();
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function uniqueStrings(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim()))
  );
}

export function emptyLearningState(now = new Date()) {
  return {
    version: LEARNING_STATE_VERSION,
    updatedAt: nowIso(now),
    docs: {},
    plans: {},
  };
}

export function defaultPlanProgress() {
  return {
    pinned: false,
    lastDocId: null,
    completedCheckpoints: [],
    statusOverride: null,
    updatedAt: new Date(0).toISOString(),
  };
}

function normalizeDocRecord(raw, docId, fallbackNow) {
  if (!isRecord(raw)) return null;
  const status = DOC_LEARNING_STATUSES.includes(raw.status) ? raw.status : 'not_started';
  const record = {
    status,
    reviewEnabled: raw.reviewEnabled !== false,
    lastPlanId: cleanString(raw.lastPlanId),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallbackNow,
  };
  if (typeof raw.startedAt === 'string') record.startedAt = raw.startedAt;
  if (typeof raw.learnedAt === 'string') record.learnedAt = raw.learnedAt;
  if (!docId) return null;
  return record;
}

function normalizePlanRecord(raw, fallbackNow) {
  if (!isRecord(raw)) return null;
  return {
    pinned: raw.pinned === true,
    lastDocId: cleanString(raw.lastDocId),
    completedCheckpoints: uniqueStrings(raw.completedCheckpoints),
    statusOverride: PLAN_STATUS_OVERRIDES.includes(raw.statusOverride)
      ? raw.statusOverride
      : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallbackNow,
  };
}

/** Normalizes an on-disk (or legacy) learning-state file into a safe shape. */
export function normalizeLearningState(raw, now = new Date()) {
  const fallbackNow = nowIso(now);
  const state = emptyLearningState(now);
  if (!isRecord(raw)) return state;
  if (isRecord(raw.docs)) {
    for (const [docId, value] of Object.entries(raw.docs)) {
      const record = normalizeDocRecord(value, docId, fallbackNow);
      if (record) state.docs[docId] = record;
    }
  }
  if (isRecord(raw.plans)) {
    for (const [planId, value] of Object.entries(raw.plans)) {
      const record = normalizePlanRecord(value, fallbackNow);
      if (record) state.plans[planId] = record;
    }
  }
  if (typeof raw.updatedAt === 'string') state.updatedAt = raw.updatedAt;
  return state;
}

export function getPlanProgress(state, planId) {
  const record = state?.plans?.[planId];
  return record ?? defaultPlanProgress();
}

/**
 * Doc learning status with legacy review migration:
 * a document with prior FSRS ratings (`reviewCount > 0`) but no learning record
 * is treated as already learned, so upgrading never resets progress.
 */
export function deriveDocLearningStatus(docId, learningState, reviewState) {
  const record = learningState?.docs?.[docId];
  if (record && DOC_LEARNING_STATUSES.includes(record.status)) return record.status;
  const reviewRecord = reviewState?.docs?.[docId];
  if (reviewRecord && Number(reviewRecord.reviewCount) > 0) return 'learned';
  return 'not_started';
}

export function isDocReviewEnabled(docId, learningState) {
  const record = learningState?.docs?.[docId];
  return !(record && record.reviewEnabled === false);
}

function activePlanCoreDocIds(plans, learningState) {
  const ids = new Set();
  for (const plan of plans ?? []) {
    if (!plan) continue;
    const progress = getPlanProgress(learningState, plan.id);
    if (resolvePlanStatus(plan, progress) !== 'active') continue;
    for (const stage of plan.stages ?? []) {
      for (const doc of stage?.coreDocs ?? []) {
        if (doc && doc.docId && !doc.broken) ids.add(doc.docId);
      }
    }
  }
  return ids;
}

/**
 * Shared standalone (孤点) predicate — the single implementation used by the
 * App (`src/lib/kb/learning-model.ts` re-export) and `synova study brief`.
 *
 * A standalone candidate is an `inbox`/`digesting` Markdown document living in
 * `sources/` or `wiki/` (never `wiki/_maps/`), that is not a core doc of any
 * active plan and whose derived learning status is still not started or in
 * progress. Documents already learned/archived — including legacy review-state
 * docs with `reviewCount > 0` — never enter the queue.
 *
 * Ordered newest-first by `mtimeMs`, with a stable id-ascending tie-break.
 */
export function selectStandaloneDocs(input = {}) {
  const docs = Array.isArray(input.docs) ? input.docs : [];
  const learningState = input.learningState;
  const reviewState = input.reviewState;
  const activeCoreIds = activePlanCoreDocIds(input.plans, learningState);
  return docs
    .filter((doc) => {
      if (!doc || doc.kind !== 'md') return false;
      if (doc.layer !== 'sources' && doc.layer !== 'wiki') return false;
      const relPath =
        typeof doc.relPath === 'string' ? doc.relPath.replace(/\\/g, '/') : '';
      if (relPath.startsWith('wiki/_maps/')) return false;
      if (doc.status !== 'inbox' && doc.status !== 'digesting') return false;
      if (activeCoreIds.has(doc.id)) return false;
      const derived = deriveDocLearningStatus(doc.id, learningState, reviewState);
      return derived === 'not_started' || derived === 'in_progress';
    })
    .sort((a, b) => {
      const mtimeDelta = (Number(b.mtimeMs) || 0) - (Number(a.mtimeMs) || 0);
      if (mtimeDelta !== 0) return mtimeDelta;
      return String(a.id).localeCompare(String(b.id));
    });
}

function withDocs(state, docs, updatedAt) {
  return { ...state, docs, updatedAt };
}

export function setDocLearning(state, docId, patch = {}, now = new Date()) {
  const at = nowIso(now);
  const prev = state?.docs?.[docId] ?? null;
  const status = DOC_LEARNING_STATUSES.includes(patch.status)
    ? patch.status
    : prev?.status ?? 'not_started';
  const record = {
    status,
    reviewEnabled:
      patch.reviewEnabled === undefined
        ? prev?.reviewEnabled ?? true
        : patch.reviewEnabled !== false,
    lastPlanId:
      patch.lastPlanId === undefined ? prev?.lastPlanId ?? null : cleanString(patch.lastPlanId),
    updatedAt: at,
  };
  if (prev?.startedAt) record.startedAt = prev.startedAt;
  if (prev?.learnedAt) record.learnedAt = prev.learnedAt;

  if ((status === 'in_progress' || status === 'learned') && !record.startedAt) {
    record.startedAt = at;
  }
  if (status === 'learned' && !record.learnedAt) {
    record.learnedAt = at;
  }
  if (status === 'not_started') {
    delete record.startedAt;
    delete record.learnedAt;
  }

  const docs = { ...(state?.docs ?? {}), [docId]: record };
  return withDocs(state ?? emptyLearningState(now), docs, at);
}

function updatePlan(state, planId, updater, now = new Date()) {
  const prev = state?.plans?.[planId] ?? defaultPlanProgress();
  const next = { ...updater(prev), updatedAt: nowIso(now) };
  const plans = { ...(state?.plans ?? {}), [planId]: next };
  return { ...(state ?? emptyLearningState(now)), plans, updatedAt: next.updatedAt };
}

export function setPlanLastDoc(state, planId, docId, now = new Date()) {
  return updatePlan(state, planId, (prev) => ({ ...prev, lastDocId: cleanString(docId) }), now);
}

export function setPlanPinned(state, planId, pinned, now = new Date()) {
  return updatePlan(state, planId, (prev) => ({ ...prev, pinned: pinned === true }), now);
}

export function setPlanStatusOverride(state, planId, status, now = new Date()) {
  return updatePlan(
    state,
    planId,
    (prev) => ({
      ...prev,
      statusOverride: PLAN_STATUS_OVERRIDES.includes(status) ? status : null,
    }),
    now
  );
}

export function togglePlanCheckpoint(state, planId, key, done, now = new Date()) {
  const cleanKey = cleanString(key);
  if (!cleanKey) return state;
  return updatePlan(
    state,
    planId,
    (prev) => {
      const set = new Set(prev.completedCheckpoints);
      if (done) set.add(cleanKey);
      else set.delete(cleanKey);
      return { ...prev, completedCheckpoints: Array.from(set).sort() };
    },
    now
  );
}

export function resolvePlanStatus(plan, planProgress) {
  const override = planProgress?.statusOverride;
  if (PLAN_STATUS_OVERRIDES.includes(override)) return override;
  return plan?.status ?? 'active';
}

function todayYmd(now) {
  return nowIso(now).slice(0, 10);
}

function isReviewDisabled(docId, learningState, reviewDisabledDocIds) {
  if (learningState?.docs?.[docId]?.reviewEnabled === false) return true;
  if (!reviewDisabledDocIds) return false;
  if (typeof reviewDisabledDocIds.has === 'function') {
    return reviewDisabledDocIds.has(docId);
  }
  if (typeof reviewDisabledDocIds[Symbol.iterator] === 'function') {
    for (const candidate of reviewDisabledDocIds) {
      if (candidate === docId) return true;
    }
  }
  return false;
}

/**
 * Single due predicate shared by the App (`ReviewStore.getDueDocIds`) and the
 * CLI (`plan show` / `study brief`).
 *
 * - explicit `reviewEnabled === false` never counts as due;
 * - a placeholder (`reviewCount === 0 && mastery === 'untested'` without
 *   `enrolledAt`) never counts as due;
 * - otherwise keep the existing `gap || dueDate <= today` rule.
 */
export function isReviewRecordDue(docId, options = {}) {
  const reviewState = options.reviewState;
  const learningState = options.learningState;
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  if (isReviewDisabled(docId, learningState, options.reviewDisabledDocIds)) return false;
  const record = reviewState?.docs?.[docId];
  if (!record) return false;
  const reviewCount = Number(record.reviewCount ?? 0);
  const mastery = record.mastery ?? 'untested';
  if (reviewCount === 0 && mastery === 'untested' && !record.enrolledAt) return false;
  if (mastery === 'gap') return true;
  return typeof record.dueDate === 'string' && record.dueDate <= todayYmd(now);
}

function collectActiveWeakSpots(reviewState, docIdSet) {
  const spots = [];
  for (const record of Object.values(reviewState?.docs ?? {})) {
    if (!record || !docIdSet.has(record.docId)) continue;
    for (const spot of Object.values(record.weakSpots ?? {})) {
      if (spot && spot.status === 'active') spots.push({ docId: record.docId, key: spot.key });
    }
  }
  return spots;
}

/**
 * Double-progress aggregation for one study plan.
 *
 * Learning progress counts every non-archived core doc in the denominator.
 * Review solidity only counts docs already marked `learned`: `archived` and
 * not-yet-learned docs never dilute or inflate the review denominator.
 */
export function derivePlanProgress(plan, options = {}) {
  const learningState = options.learningState ?? emptyLearningState();
  const reviewState = options.reviewState ?? { docs: {} };
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const dueDocIds = options.dueDocIds ? new Set(options.dueDocIds) : null;
  const planProgress = getPlanProgress(learningState, plan.id);

  const coreDocs = [];
  const seen = new Set();
  for (const stage of plan.stages ?? []) {
    for (const doc of stage.coreDocs ?? []) {
      if (!doc || !doc.docId || doc.broken) continue;
      if (seen.has(doc.docId)) continue;
      seen.add(doc.docId);
      coreDocs.push({ ...doc, stageIndex: stage.index, stageTitle: stage.title });
    }
  }

  const activeWeakSpots = Array.isArray(options.activeWeakSpots)
    ? options.activeWeakSpots
    : collectActiveWeakSpots(reviewState, seen);
  const weakSpotCountByDoc = new Map();
  for (const spot of activeWeakSpots) {
    if (!spot || !spot.docId) continue;
    weakSpotCountByDoc.set(spot.docId, (weakSpotCountByDoc.get(spot.docId) ?? 0) + 1);
  }

  const docs = {};
  let learnedCount = 0;
  let denominator = 0;
  let strong = 0;
  let partial = 0;
  let gap = 0;
  let enrolledPending = 0;
  let dueCount = 0;

  for (const doc of coreDocs) {
    const status = deriveDocLearningStatus(doc.docId, learningState, reviewState);
    const record = reviewState?.docs?.[doc.docId] ?? null;
    const due = dueDocIds
      ? dueDocIds.has(doc.docId)
      : status === 'learned' &&
        isReviewRecordDue(doc.docId, { reviewState, learningState, now });
    const weakCount = weakSpotCountByDoc.get(doc.docId) ?? 0;

    if (status !== 'archived') denominator += 1;
    if (status === 'learned') {
      learnedCount += 1;
      const mastery = record?.mastery ?? 'untested';
      if (mastery === 'strong') strong += 1;
      else if (mastery === 'partial') partial += 1;
      else if (mastery === 'gap') gap += 1;
      else enrolledPending += 1;
      if (due) dueCount += 1;
    }

    docs[doc.docId] = {
      docId: doc.docId,
      title: doc.label,
      relPath: doc.relPath,
      stageIndex: doc.stageIndex,
      stageTitle: doc.stageTitle,
      orderNumber: doc.orderNumber,
      status,
      mastery: record?.mastery ?? 'untested',
      due,
      weakCount,
    };
  }

  const checkpoints = (plan.stages ?? []).flatMap((stage) =>
    (stage.checkpoints ?? []).map((checkpoint) => ({
      key: checkpoint.key,
      label: checkpoint.label,
      stageIndex: stage.index,
      stageTitle: stage.title,
      done: planProgress.completedCheckpoints.includes(checkpoint.key),
    }))
  );
  const checkpointsDone = checkpoints.filter((checkpoint) => checkpoint.done).length;

  let currentStage = null;
  for (const stage of plan.stages ?? []) {
    const stageCore = coreDocs.filter((doc) => doc.stageIndex === stage.index);
    const hasUnlearned = stageCore.some((doc) => {
      const status = docs[doc.docId]?.status;
      return status !== 'learned' && status !== 'archived';
    });
    const hasOpenCheckpoint = (stage.checkpoints ?? []).some(
      (checkpoint) => !planProgress.completedCheckpoints.includes(checkpoint.key)
    );
    if (hasUnlearned || hasOpenCheckpoint) {
      currentStage = { index: stage.index, title: stage.title };
      break;
    }
  }

  let nextDoc = null;
  const lastDocId = planProgress.lastDocId;
  if (lastDocId) {
    const lastStatus = docs[lastDocId]?.status;
    if (lastStatus && lastStatus !== 'learned' && lastStatus !== 'archived') {
      nextDoc = docs[lastDocId];
    }
  }
  if (!nextDoc) {
    const firstOpen = coreDocs.find((doc) => {
      const status = docs[doc.docId]?.status;
      return status !== 'learned' && status !== 'archived';
    });
    if (firstOpen) nextDoc = docs[firstOpen.docId];
  }

  return {
    planId: plan.id,
    status: resolvePlanStatus(plan, planProgress),
    pinned: planProgress.pinned,
    learning: {
      learned: learnedCount,
      total: denominator,
      ratio: denominator > 0 ? learnedCount / denominator : 0,
      checkpointsDone,
      checkpointsTotal: checkpoints.length,
      currentStage,
      nextDoc: nextDoc
        ? {
            docId: nextDoc.docId,
            title: nextDoc.title,
            relPath: nextDoc.relPath,
            stageIndex: nextDoc.stageIndex,
            stageTitle: nextDoc.stageTitle,
          }
        : null,
      allLearned: denominator > 0 && learnedCount >= denominator,
    },
    review: {
      learnedTotal: learnedCount,
      strong,
      partial,
      gap,
      enrolledPending,
      dueCount,
      weakCount: Array.from(weakSpotCountByDoc.entries())
        .filter(([docId]) => docs[docId]?.status === 'learned')
        .reduce((sum, [, count]) => sum + count, 0),
    },
    checkpoints,
    docs,
  };
}