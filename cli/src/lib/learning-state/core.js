import fs from 'node:fs';
import path from 'node:path';

import {
  LEARNING_STATE_VERSION,
  emptyLearningState,
  normalizeLearningState,
} from './model.js';

/**
 * `.kb/learning-state.json` 存储层。
 *
 * App 与 CLI 共用同一份侧车文件；写入统一走“临时文件 + rename”原子替换，
 * 损坏文件先保留内容哈希备份再重建为空状态。JSON 只允许经本模块或
 * `synova` CLI 修改，外部 Agent 不得手改。
 */

export const LEARNING_STATE_FILE_REL = '.kb/learning-state.json';
export const LEARNING_STATE_DIR_REL = '.kb';

export function learningStateFilePath(kbRoot) {
  return path.join(kbRoot, ...LEARNING_STATE_FILE_REL.split('/'));
}

function writeLearningStateAtomic(filePath, state) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.learning-state.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, filePath);
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // best-effort cleanup
    }
  }
}

function backupCorruptFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return undefined;
    const raw = fs.readFileSync(filePath);
    const backup = `${filePath}.corrupt-${Date.now()}`;
    fs.copyFileSync(filePath, backup);
    return backup;
  } catch {
    return undefined;
  }
}

/**
 * Reads `.kb/learning-state.json`. A missing file is initialized and persisted
 * (so both sides agree on the versioned empty shape). Corrupt files are backed
 * up first and then replaced with a clean empty state.
 */
export function loadLearningStateFile(kbRoot, now = new Date()) {
  const filePath = learningStateFilePath(kbRoot);
  if (!fs.existsSync(filePath)) {
    const initial = emptyLearningState(now);
    writeLearningStateAtomic(filePath, initial);
    return { state: initial, recovered: 'missing', filePath };
  }
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    return {
      state: emptyLearningState(now),
      recovered: 'unreadable',
      filePath,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  try {
    const parsed = JSON.parse(raw);
    return { state: normalizeLearningState(parsed, now), recovered: null, filePath };
  } catch {
    const backup = backupCorruptFile(filePath);
    const recovered = emptyLearningState(now);
    writeLearningStateAtomic(filePath, recovered);
    return { state: recovered, recovered: 'corrupt', filePath, backup };
  }
}

export function saveLearningStateFile(kbRoot, state, now = new Date()) {
  const next = normalizeLearningState(
    { ...state, version: LEARNING_STATE_VERSION, updatedAt: now.toISOString() },
    now
  );
  writeLearningStateAtomic(learningStateFilePath(kbRoot), next);
  return { state: next };
}

/** Read-modify-write helper: mutator receives the normalized current state. */
export function updateLearningStateFile(kbRoot, mutator, now = new Date()) {
  const loaded = loadLearningStateFile(kbRoot, now);
  const next = mutator(loaded.state);
  if (next === loaded.state) {
    return { state: loaded.state, recovered: loaded.recovered, changed: false };
  }
  const saved = saveLearningStateFile(kbRoot, next, now);
  return { state: saved.state, recovered: loaded.recovered, changed: true };
}

export * from './model.js';