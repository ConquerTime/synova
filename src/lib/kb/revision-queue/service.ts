import * as queueCoreModule from '../../../../cli/src/lib/revision-queue/core.js';
import type { StudyPlan } from '../types';
import type {
  RevisionAnchor,
  RevisionCreateInput,
  RevisionGuardrails,
  RevisionItem,
  RevisionItemView,
  RevisionQueueCounts,
  RevisionQueueFile,
  RevisionStatus,
  RevisionTransitionInput,
} from './types';

/**
 * The queue contract is shared with the published `synova` CLI package, so the
 * server reads/writes exactly the same file, state machine, and prompt renderer.
 * The CLI module is plain ESM JavaScript; this typed facade keeps the rest of
 * the App strongly typed.
 */
export interface RevisionQueueCore {
  emptyQueue(now?: Date): RevisionQueueFile;
  loadQueueFile(
    kbRoot: string,
    now?: Date
  ): {
    queue: RevisionQueueFile;
    recovered: 'missing' | 'corrupt' | null;
    filePath: string;
    backup?: string;
  };
  saveQueueFile(kbRoot: string, queue: RevisionQueueFile, now?: Date): { queue: RevisionQueueFile };
  addRevisionItem(
    queue: RevisionQueueFile,
    input: RevisionCreateInput,
    now?: Date
  ): { queue: RevisionQueueFile; item: RevisionItem; deduped: boolean };
  transitionRevisionItem(
    queue: RevisionQueueFile,
    id: string,
    action: string,
    payload: Record<string, unknown>,
    now?: Date
  ): { queue: RevisionQueueFile; item: RevisionItem };
  clearClosedItems(queue: RevisionQueueFile, now?: Date): { queue: RevisionQueueFile; removed: number };
  queueCounts(items: RevisionItem[]): RevisionQueueCounts;
  filterRevisionItems(
    items: RevisionItem[],
    filters?: { status?: string; relPath?: string; includeClosed?: boolean; kind?: string; planId?: string }
  ): RevisionItem[];
  guardrailsForItem(item: Pick<RevisionItem, 'layer' | 'docKind'>): RevisionGuardrails;
  anchorSummary(anchor: RevisionAnchor): string;
  docIdFromRelPath(relPath: string): string;
  withQueueFileLock<T>(kbRoot: string, fn: () => T, options?: { timeoutMs?: number }): T;
  withQueueFileLockAsync<T>(
    kbRoot: string,
    fn: () => T | Promise<T>,
    options?: { timeoutMs?: number }
  ): Promise<T>;
  renderBatchHandoffPrompt(items: RevisionItem[]): string;
  renderStudyBatchContext(
    entries: Array<{
      item: RevisionItem;
      meta?: {
        planId?: string | null;
        planTitle?: string;
        stageTitle?: string;
        journal?: string;
        labRef?: string;
        docTitle?: string;
      };
    }>
  ): string;
  STATUS_LABELS: Record<string, string>;
  CHANNEL_LABELS: Record<string, string>;
  KIND_LABELS: Record<string, string>;
  INTENT_LABELS: Record<string, string>;
  RevisionQueueError: new (code: string, message: string) => Error & { code: string };
}

export const queueCore = queueCoreModule as unknown as RevisionQueueCore;

export function toItemView(item: RevisionItem): RevisionItemView {
  return {
    ...item,
    docId: queueCore.docIdFromRelPath(item.relPath),
    statusLabel: queueCore.STATUS_LABELS[item.status] ?? item.status,
    channelLabel: queueCore.CHANNEL_LABELS[item.channel] ?? item.channel,
    kindLabel: queueCore.KIND_LABELS[item.kind ?? 'revision'] ?? item.kind ?? 'revision',
    intentLabel: item.intent ? queueCore.INTENT_LABELS[item.intent] ?? item.intent : null,
    anchorLabel: queueCore.anchorSummary(item.anchor),
    guardrails: queueCore.guardrailsForItem(item),
  };
}

export function readQueue(kbRoot: string) {
  return queueCore.loadQueueFile(kbRoot);
}

export function listQueue(
  kbRoot: string,
  filters: { status?: string; relPath?: string; includeClosed?: boolean; kind?: string; planId?: string } = {}
) {
  const loaded = queueCore.loadQueueFile(kbRoot);
  const items = queueCore.filterRevisionItems(loaded.queue.items, filters);
  return {
    queue: loaded.queue,
    recovered: loaded.recovered,
    items: items.map(toItemView),
    counts: queueCore.queueCounts(loaded.queue.items),
  };
}

export function getQueueItem(kbRoot: string, id: string): RevisionItemView | null {
  const loaded = queueCore.loadQueueFile(kbRoot);
  const item = loaded.queue.items.find((candidate) => candidate.id === id);
  return item ? toItemView(item) : null;
}

export async function createQueueItem(kbRoot: string, input: RevisionCreateInput) {
  return queueCore.withQueueFileLockAsync(kbRoot, () => {
    const loaded = queueCore.loadQueueFile(kbRoot);
    const result = queueCore.addRevisionItem(loaded.queue, input);
    if (!result.deduped) {
      queueCore.saveQueueFile(kbRoot, result.queue);
    }
    return {
      item: toItemView(result.item),
      deduped: result.deduped,
      counts: queueCore.queueCounts(result.queue.items),
      updatedAt: result.queue.updatedAt,
    };
  });
}

export async function transitionQueueItem(
  kbRoot: string,
  id: string,
  transition: RevisionTransitionInput
) {
  return queueCore.withQueueFileLockAsync(kbRoot, () => {
    const loaded = queueCore.loadQueueFile(kbRoot);
    const { queue, item } = queueCore.transitionRevisionItem(
      loaded.queue,
      id,
      transition.action,
      {
        question: transition.question,
        reply: transition.reply,
        summary: transition.summary,
        files: transition.files,
        comment: transition.comment,
        reason: transition.reason,
        text: transition.text,
      }
    );
    queueCore.saveQueueFile(kbRoot, queue);
    return {
      item: toItemView(item),
      counts: queueCore.queueCounts(queue.items),
      updatedAt: queue.updatedAt,
    };
  });
}

export async function clearClosedQueueItems(kbRoot: string) {
  return queueCore.withQueueFileLockAsync(kbRoot, () => {
    const loaded = queueCore.loadQueueFile(kbRoot);
    const { queue, removed } = queueCore.clearClosedItems(loaded.queue);
    queueCore.saveQueueFile(kbRoot, queue);
    return {
      removed,
      counts: queueCore.queueCounts(queue.items),
      updatedAt: queue.updatedAt,
    };
  });
}

/**
 * Structured companion-tutoring context for one or more queue items.
 * Plan/stage/journal metadata is resolved by the caller (API handler), keeping
 * the formatter pure and shared with the CLI.
 */
export function buildStudyContextForItems(
  items: RevisionItem[],
  plans: StudyPlan[],
  docTitles: Map<string, string>
) {
  const entries = items.map((item) => {
    const docId = queueCore.docIdFromRelPath(item.relPath);
    const plan = item.planId ? plans.find((candidate) => candidate.id === item.planId) : undefined;
    const stage = plan?.stages.find((candidate) =>
      candidate.coreDocs.some((doc) => doc.docId === docId)
    );
    return {
      item,
      meta: {
        planId: item.planId,
        planTitle: plan?.title,
        stageTitle: stage?.title,
        journal: plan?.journal ?? undefined,
        labRef: plan?.labRef ?? undefined,
        docTitle: docTitles.get(docId),
      },
    };
  });
  return {
    prompt: queueCore.renderStudyBatchContext(entries),
    ids: items.map((item) => item.id),
    count: items.length,
  };
}

export function buildHandoffPrompt(
  kbRoot: string,
  options: { ids?: string[]; status?: RevisionStatus | 'active' } = {}
) {
  const loaded = queueCore.loadQueueFile(kbRoot);
  const ids = Array.isArray(options.ids)
    ? options.ids.map((id) => String(id).trim()).filter(Boolean)
    : [];
  let items: RevisionItem[];
  if (ids.length > 0) {
    const byId = new Map(loaded.queue.items.map((item) => [item.id, item]));
    items = ids.map((id) => {
      const item = byId.get(id);
      if (!item) {
        throw new queueCore.RevisionQueueError('not-found', `未找到修订项：${id}`);
      }
      return item;
    });
  } else if (options.status === 'active') {
    items = queueCore.filterRevisionItems(loaded.queue.items, {
      status: 'open,needs-info,applied',
    });
  } else {
    items = queueCore.filterRevisionItems(loaded.queue.items, {
      status: options.status ?? 'open',
    });
  }
  return {
    prompt: queueCore.renderBatchHandoffPrompt(items),
    ids: items.map((item) => item.id),
    count: items.length,
  };
}