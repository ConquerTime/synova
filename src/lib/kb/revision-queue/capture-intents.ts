import type { RevisionIntent } from './types';

export type CaptureMode = 'study' | 'revision';

export interface CaptureIntentOption {
  value: RevisionIntent;
  label: string;
}

export const STUDY_INTENT_OPTIONS: CaptureIntentOption[] = [
  { value: 'explain', label: '求通俗解释' },
  { value: 'analogy', label: '求类比对比' },
  { value: 'practice', label: '求实践题 / 带练' },
  { value: 'check-understanding', label: '核对我的理解' },
  { value: 'pitfall-note', label: '记录笔记 / 踩坑' },
];

export const REVISION_INTENT_OPTIONS: CaptureIntentOption[] = [
  { value: 'deepen', label: '补充深化' },
  { value: 'verify', label: '修正核实' },
  { value: 'distill-wiki', label: '提炼进 wiki' },
  { value: 'fix-link', label: '修复链接' },
];

/**
 * A `?plan=` capture defaults to companion mode; AI-recall snapshots keep the
 * document-revision flow so their distill/verify intent remains available.
 */
export function initialCaptureMode(
  planId: string | null | undefined,
  hasAiSnapshot: boolean
): CaptureMode {
  return planId && !hasAiSnapshot ? 'study' : 'revision';
}

/**
 * Initial intent is mode-scoped. A `sources/` document in companion mode must
 * not preload `distill-wiki`, which is a revision-only intent.
 */
export function initialCaptureIntent(
  mode: CaptureMode,
  docLayer: string
): RevisionIntent | null {
  return mode === 'revision' && docLayer === 'sources' ? 'distill-wiki' : null;
}

/** Drops an intent that does not belong to the mode the user just switched to. */
export function sanitizeIntentForMode(
  intent: RevisionIntent | null,
  mode: CaptureMode
): RevisionIntent | null {
  if (!intent) return intent;
  const options = mode === 'study' ? STUDY_INTENT_OPTIONS : REVISION_INTENT_OPTIONS;
  return options.some((option) => option.value === intent) ? intent : null;
}