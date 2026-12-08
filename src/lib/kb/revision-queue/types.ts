import type { KbLayer } from '../types';

export type RevisionStatus = 'open' | 'needs-info' | 'applied' | 'resolved' | 'dismissed';

export type RevisionChannel =
  | 'doc-reader'
  | 'ai-recall'
  | 'health-ledger'
  | 'interview-debrief'
  | 'cli'
  | 'manual';

export type RevisionKind = 'revision' | 'question' | 'note';

export type RevisionIntent =
  | 'deepen'
  | 'verify'
  | 'distill-wiki'
  | 'fix-link'
  | 'explain'
  | 'analogy'
  | 'practice'
  | 'check-understanding'
  | 'pitfall-note';

export type RevisionAnchorKind = 'document' | 'section' | 'selection';

export interface RevisionAnchor {
  kind: RevisionAnchorKind;
  heading?: string;
  headingId?: string;
  quote?: string;
  contextBefore?: string;
  contextAfter?: string;
}

export interface RevisionAiSnapshot {
  question?: string;
  answer?: string;
  critique?: string;
}

export interface RevisionHistoryEntry {
  type: string;
  at: string;
  text?: string;
  summary?: string;
  files?: string[];
  channel?: string;
}

export interface RevisionItem {
  id: string;
  channel: RevisionChannel;
  /** 旧条目缺省归一为 `revision`；运行时核心总会补齐。 */
  kind?: RevisionKind;
  planId?: string | null;
  relPath: string;
  layer: KbLayer;
  docKind: 'md' | 'html';
  anchor: RevisionAnchor;
  targetPath: string | null;
  intent: RevisionIntent | null;
  note: string;
  aiSnapshot: RevisionAiSnapshot | null;
  dedupeKey: string | null;
  status: RevisionStatus;
  changeSummary: string | null;
  changedFiles: string[];
  history: RevisionHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface RevisionGuardrails {
  readOnlySource: boolean;
  digestIntoWiki: boolean;
  htmlDocumentOnly: boolean;
  noFabrication: boolean;
}

/** API/CLI presentation shape: stored fields plus derived labels and guardrails. */
export interface RevisionItemView extends RevisionItem {
  docId: string;
  statusLabel: string;
  channelLabel: string;
  kindLabel: string;
  intentLabel: string | null;
  anchorLabel: string;
  guardrails: RevisionGuardrails;
}

export interface RevisionQueueCounts {
  total: number;
  open: number;
  'needs-info': number;
  applied: number;
  resolved: number;
  dismissed: number;
  active: number;
  closed: number;
}

export interface RevisionQueueFile {
  version: number;
  updatedAt: string;
  items: RevisionItem[];
}

export interface RevisionCreateInput {
  channel?: RevisionChannel;
  kind?: RevisionKind;
  planId?: string | null;
  relPath: string;
  note: string;
  anchor?: RevisionAnchor;
  targetPath?: string | null;
  intent?: RevisionIntent | null;
  aiSnapshot?: RevisionAiSnapshot | null;
  dedupeKey?: string | null;
}

export type RevisionAction =
  | 'ask'
  | 'reply'
  | 'apply'
  | 'accept'
  | 'reject'
  | 'dismiss'
  | 'restore'
  | 'manual-close';

export interface RevisionTransitionInput {
  action: RevisionAction;
  question?: string;
  reply?: string;
  summary?: string;
  files?: string[];
  comment?: string;
  reason?: string;
  text?: string;
}

export interface RevisionQueueResponse {
  ok: true;
  items: RevisionItemView[];
  counts: RevisionQueueCounts;
  updatedAt: string;
}