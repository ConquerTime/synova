import * as learningModelModule from '../../../cli/src/lib/learning-state/model.js';
import type {
  DocLearningStatus,
  KbDocSummary,
  LearningStateFile,
  PlanProgressRecord,
  PlanProgressSummary,
  PlanStatus,
  ReviewStateFile,
  StudyPlan,
} from './types';

/**
 * `cli/src/lib/learning-state/model.js` 是 App 客户端与 CLI 共用的纯推导核心
 * （零 Node 依赖）。这里提供严格类型门面，供 `/plans`、`DocPlanBar` 与
 * 服务端复用同一套双进度口径。
 */

export interface LearningStateModel {
  emptyLearningState(now?: Date): LearningStateFile;
  defaultPlanProgress(): PlanProgressRecord;
  normalizeLearningState(raw: unknown, now?: Date): LearningStateFile;
  getPlanProgress(state: LearningStateFile | null | undefined, planId: string): PlanProgressRecord;
  deriveDocLearningStatus(
    docId: string,
    learningState: LearningStateFile | null | undefined,
    reviewState: { docs?: Record<string, { reviewCount?: number }> } | null | undefined
  ): DocLearningStatus;
  isDocReviewEnabled(docId: string, learningState: LearningStateFile | null | undefined): boolean;
  setDocLearning(
    state: LearningStateFile,
    docId: string,
    patch: {
      status?: DocLearningStatus;
      reviewEnabled?: boolean;
      lastPlanId?: string | null;
    },
    now?: Date
  ): LearningStateFile;
  setPlanLastDoc(state: LearningStateFile, planId: string, docId: string | null, now?: Date): LearningStateFile;
  setPlanPinned(state: LearningStateFile, planId: string, pinned: boolean, now?: Date): LearningStateFile;
  setPlanStatusOverride(
    state: LearningStateFile,
    planId: string,
    status: PlanStatus | null,
    now?: Date
  ): LearningStateFile;
  togglePlanCheckpoint(
    state: LearningStateFile,
    planId: string,
    key: string,
    done: boolean,
    now?: Date
  ): LearningStateFile;
  resolvePlanStatus(plan: StudyPlan, progress: PlanProgressRecord | null | undefined): PlanStatus;
  isReviewRecordDue(
    docId: string,
    options?: {
      reviewState?:
        | {
            docs?: Record<
              string,
              {
                docId?: string;
                mastery?: string;
                reviewCount?: number;
                dueDate?: string;
                enrolledAt?: string;
              }
            >;
          }
        | null;
      learningState?: LearningStateFile | null;
      reviewDisabledDocIds?: ReadonlySet<string> | Iterable<string>;
      now?: Date;
    }
  ): boolean;
  derivePlanProgress(
    plan: StudyPlan,
    options: {
      learningState?: LearningStateFile;
      reviewState?: {
        docs?: Record<
          string,
          {
            docId?: string;
            mastery?: string;
            dueDate?: string;
            weakSpots?: Record<string, { status?: string; key?: string }>;
          }
        >;
      };
      dueDocIds?: Iterable<string>;
      activeWeakSpots?: Array<{ docId: string; key: string }>;
      now?: Date;
    }
  ): PlanProgressSummary;
  selectStandaloneDocs(input: {
    docs?: KbDocSummary[] | null;
    plans?: StudyPlan[] | null;
    learningState?: LearningStateFile | null;
    reviewState?: ReviewStateFile | null;
  }): KbDocSummary[];
}

export const learningModel = learningModelModule as unknown as LearningStateModel;

/**
 * App-side typed forwarding of the single shared standalone predicate.
 * Both the App homepage and `synova study brief` must return the same set for
 * the same fixture table — no second copy of the filtering rules exists here.
 */
export function selectStandaloneDocs(input: {
  docs?: KbDocSummary[] | null;
  plans?: StudyPlan[] | null;
  learningState?: LearningStateFile | null;
  reviewState?: ReviewStateFile | null;
}): KbDocSummary[] {
  return learningModel.selectStandaloneDocs(input);
}

/** Review-disabled doc ids for `getDueDocIds` (learning-state is the source). */
export function reviewDisabledDocIds(learningState: LearningStateFile | null | undefined): Set<string> {
  const disabled = new Set<string>();
  for (const [docId, record] of Object.entries(learningState?.docs ?? {})) {
    if (record.reviewEnabled === false) disabled.add(docId);
  }
  return disabled;
}