import * as learningModelModule from '../../../cli/src/lib/learning-state/model.js';
import * as learningCoreModule from '../../../cli/src/lib/learning-state/core.js';
import type {
  DocLearningStatus,
  LearningStateFile,
  PlanProgressRecord,
  PlanProgressSummary,
  PlanStatus,
  StudyPlan,
} from './types';

/**
 * `cli/src/lib/learning-state/*.js` 是 App 与 CLI 共用的学习状态契约。
 * 这个类型化门面让服务端与浏览器用同一套推导函数，同时保持严格类型。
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
  derivePlanProgress(
    plan: StudyPlan,
    options: {
      learningState?: LearningStateFile;
      reviewState?: {
        docs?: Record<
          string,
          { docId?: string; mastery?: string; dueDate?: string; weakSpots?: Record<string, { status?: string; key?: string }> }
        >;
      };
      dueDocIds?: Iterable<string>;
      activeWeakSpots?: Array<{ docId: string; key: string }>;
      now?: Date;
    }
  ): PlanProgressSummary;
}

export interface LearningStateCore {
  LEARNING_STATE_FILE_REL: string;
  learningStateFilePath(kbRoot: string): string;
  loadLearningStateFile(
    kbRoot: string,
    now?: Date
  ): {
    state: LearningStateFile;
    recovered: 'missing' | 'corrupt' | 'unreadable' | null;
    filePath: string;
    backup?: string;
    error?: string;
  };
  saveLearningStateFile(
    kbRoot: string,
    state: LearningStateFile,
    now?: Date
  ): { state: LearningStateFile };
  updateLearningStateFile(
    kbRoot: string,
    mutator: (state: LearningStateFile) => LearningStateFile,
    now?: Date
  ): { state: LearningStateFile; recovered: string | null; changed: boolean };
}

export const learningModel = learningModelModule as unknown as LearningStateModel;
export const learningCore = learningCoreModule as unknown as LearningStateCore;

/** Review-disabled doc ids for `getDueDocIds` (learning-state is the source). */
export function reviewDisabledDocIds(learningState: LearningStateFile | null | undefined): Set<string> {
  const disabled = new Set<string>();
  for (const [docId, record] of Object.entries(learningState?.docs ?? {})) {
    if (record.reviewEnabled === false) disabled.add(docId);
  }
  return disabled;
}