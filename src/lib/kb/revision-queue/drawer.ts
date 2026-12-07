import type { RevisionItem, RevisionStatus } from './types';

export type QueueGroupKey = 'applied' | 'needs-info' | 'open' | 'closed';

export const QUEUE_GROUP_META: Array<{ key: QueueGroupKey; label: string; hint: string }> = [
  { key: 'applied', label: '待验收', hint: 'Agent 已改完，等待对照成稿验收' },
  { key: 'needs-info', label: '待补充', hint: 'Agent 追问中，需要补充真实事实' },
  { key: 'open', label: '待处理', hint: '尚未开始或被打回' },
  { key: 'closed', label: '已关闭', hint: '已验收或已忽略，可短期撤销' },
];

export const ACTIVE_REVISION_STATUSES: RevisionStatus[] = ['open', 'needs-info', 'applied'];

export interface RevisionGroupResult<T extends RevisionItem = RevisionItem> {
  applied: T[];
  'needs-info': T[];
  open: T[];
  closed: T[];
}

export function isActiveRevisionStatus(status: RevisionStatus): boolean {
  return ACTIVE_REVISION_STATUSES.includes(status);
}

function sortByUpdatedDesc<T extends RevisionItem>(items: T[]): T[] {
  return [...items].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

/** Badge count = every not-yet-closed revision (待处理 + 待补充 + 待验收). */
export function queueBadgeCount(items: RevisionItem[]): number {
  return items.filter((item) => isActiveRevisionStatus(item.status)).length;
}

export function countActiveItemsForDoc(items: RevisionItem[], relPath: string): number {
  return items.filter(
    (item) => item.relPath === relPath && isActiveRevisionStatus(item.status)
  ).length;
}

export function filterItemsForDoc<T extends RevisionItem>(
  items: T[],
  relPath: string | null | undefined
): T[] {
  if (!relPath) return items;
  return items.filter((item) => item.relPath === relPath);
}

/** Groups and sorts each group newest-first; closed items live in one folded group. */
export function groupRevisionItems<T extends RevisionItem>(
  items: T[]
): RevisionGroupResult<T> {
  return {
    applied: sortByUpdatedDesc(items.filter((item) => item.status === 'applied')),
    'needs-info': sortByUpdatedDesc(items.filter((item) => item.status === 'needs-info')),
    open: sortByUpdatedDesc(items.filter((item) => item.status === 'open')),
    closed: sortByUpdatedDesc(
      items.filter((item) => item.status === 'resolved' || item.status === 'dismissed')
    ),
  };
}

/** An active health-ledger item with the same dedupe key suppresses re-enqueueing. */
export function findActiveRevisionByDedupe<T extends RevisionItem>(
  items: T[],
  relPath: string,
  dedupeKey: string
): T | null {
  return (
    items.find(
      (item) =>
        item.relPath === relPath &&
        item.dedupeKey === dedupeKey &&
        isActiveRevisionStatus(item.status)
    ) ?? null
  );
}

/** Default batch handoff: selected items, otherwise every active item. */
export function batchPromptIds<T extends RevisionItem>(
  items: T[],
  selectedIds: Iterable<string>
): string[] {
  const selected = new Set(selectedIds);
  const chosen = items.filter((item) => selected.has(item.id));
  if (chosen.length > 0) return chosen.map((item) => item.id);
  const groups = groupRevisionItems(items);
  return groups.applied
    .concat(groups['needs-info'], groups.open)
    .map((item) => item.id);
}

export function latestAgentQuestion(item: RevisionItem): string | null {
  for (let i = item.history.length - 1; i >= 0; i -= 1) {
    const entry = item.history[i];
    if (entry.type === 'agent-question' && entry.text) return entry.text;
  }
  return null;
}