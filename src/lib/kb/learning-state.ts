import * as learningCoreModule from '../../../cli/src/lib/learning-state/core.js';
import type { LearningStateFile } from './types';

/**
 * `.kb/learning-state.json` 的 App 服务端存储门面（含 Node 文件系统）。
 * 客户端只应导入 `learning-model.ts`，避免把 `node:fs` 打进浏览器包。
 */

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

export const learningCore = learningCoreModule as unknown as LearningStateCore;

export { learningModel, reviewDisabledDocIds } from './learning-model';