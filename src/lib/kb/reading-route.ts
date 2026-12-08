/**
 * 阅读路线的断点与进度。
 *
 * 路线定义来自主题地图（`## 阅读路线`），这里只保存设备本地的阅读状态：
 * 最后停留的文档、已完成文档集合与更新时间。纯函数与 DOM 无关，便于单测。
 * 调用者协议（读最新→合并→写回→通知、跨标签 storage/focus 刷新、存储不可用
 * 的内存 fallback）由 route-progress-store 统一拥有；save* 是它的存储 adapter，
 * 内部委托 set* 纯函数，墓碑逻辑只有一份实现。
 * localStorage 无事务，极端并发仍是最后写入者胜。
 */

import { docHref } from './ui-meta';
import { readingRouteStorageKey } from './kb-settings-types';
import type { KbRoute, KbRouteMember } from './types';

export const READING_ROUTE_STORAGE_KEY = 'second-brain-reading-route-v1';

let activeKbRoot: string | null = null;

/** Returns whether the root actually changed, so callers can reload the store. */
export function setReadingRouteKbRoot(kbRoot: string | null): boolean {
  if (activeKbRoot === kbRoot) return false;
  activeKbRoot = kbRoot;
  return true;
}

export function getReadingRouteStorageKey(): string {
  return readingRouteStorageKey(activeKbRoot);
}

export interface ReadingRouteProgress {
  lastDocId: string | null;
  completedDocIds: string[];
  /** Manual un-completion tombstones; removals win over stale additions. */
  removedDocIds: string[];
  updatedAt: string;
}

export type ReadingRouteState = Record<string, ReadingRouteProgress>;

export interface RouteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function emptyReadingRouteProgress(): ReadingRouteProgress {
  return {
    lastDocId: null,
    completedDocIds: [],
    removedDocIds: [],
    updatedAt: new Date(0).toISOString(),
  };
}

function uniqueStringIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0
      )
    )
  );
}

function normalizeProgress(value: unknown): ReadingRouteProgress | null {
  if (!isRecord(value)) return null;
  const lastDocId =
    typeof value.lastDocId === 'string' && value.lastDocId.trim()
      ? value.lastDocId
      : null;
  const removedDocIds = uniqueStringIds(value.removedDocIds);
  const removedSet = new Set(removedDocIds);
  const completedDocIds = uniqueStringIds(value.completedDocIds).filter(
    (id) => !removedSet.has(id)
  );
  const updatedAt =
    typeof value.updatedAt === 'string'
      ? value.updatedAt
      : new Date(0).toISOString();
  return { lastDocId, completedDocIds, removedDocIds, updatedAt };
}

/** Accepts only the shape this module writes; malformed entries are dropped. */
export function parseReadingRouteState(raw: unknown): ReadingRouteState {
  if (!isRecord(raw)) return {};
  const state: ReadingRouteState = {};
  for (const [routeId, value] of Object.entries(raw)) {
    if (!routeId.trim()) continue;
    const progress = normalizeProgress(value);
    if (progress) state[routeId] = progress;
  }
  return state;
}

function defaultStorage(): RouteStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadReadingRouteState(
  storage: RouteStorage | null | undefined = defaultStorage()
): ReadingRouteState {
  if (!storage) return {};
  try {
    const key = getReadingRouteStorageKey();
    // Read-only compatibility fallback: the pre-namespace key has no KB
    // identity, so it is only consulted when the current key is empty. With a
    // root set, the first save uses that fallback content as the base and
    // writes the merged state to the namespaced key (the legacy key itself is
    // never rewritten). With no root, the API still writes the legacy key.
    let raw = storage.getItem(key);
    if (!raw && key !== READING_ROUTE_STORAGE_KEY) {
      raw = storage.getItem(READING_ROUTE_STORAGE_KEY);
    }
    if (!raw) return {};
    return parseReadingRouteState(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveReadingRouteState(
  state: ReadingRouteState,
  storage: RouteStorage | null | undefined = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(getReadingRouteStorageKey(), JSON.stringify(state));
  } catch {
    // Storage unavailable: keep the UI responsive and drop the write.
  }
}

export function saveRouteLastDoc(
  routeId: string,
  docId: string,
  storage: RouteStorage | null | undefined = defaultStorage(),
  now: Date = new Date()
): ReadingRouteProgress | null {
  if (!storage) return null;
  try {
    const stored = loadReadingRouteState(storage);
    const next = setRouteLastDoc(stored, routeId, docId, now);
    if (next !== stored) {
      storage.setItem(getReadingRouteStorageKey(), JSON.stringify(next));
    }
    return next[routeId] ?? emptyReadingRouteProgress();
  } catch {
    return null;
  }
}

/**
 * Applies one completion toggle to the latest stored route. Only the target
 * doc is touched, so a stale tab cannot resurrect a cleared tombstone or
 * clobber another tab's completions during an unrelated save. Delegates to
 * the pure setter so the tombstone rules have a single implementation.
 */
export function saveRouteDocCompleted(
  routeId: string,
  docId: string,
  completed: boolean,
  storage: RouteStorage | null | undefined = defaultStorage(),
  now: Date = new Date()
): ReadingRouteProgress | null {
  if (!storage) return null;
  try {
    const stored = loadReadingRouteState(storage);
    const next = setRouteDocCompleted(stored, routeId, docId, completed, now);
    if (next !== stored) {
      storage.setItem(getReadingRouteStorageKey(), JSON.stringify(next));
    }
    return next[routeId] ?? emptyReadingRouteProgress();
  } catch {
    return null;
  }
}

export function getRouteProgress(
  state: ReadingRouteState,
  routeId: string
): ReadingRouteProgress {
  return state[routeId] ?? emptyReadingRouteProgress();
}

function updateProgress(
  state: ReadingRouteState,
  routeId: string,
  updater: (current: ReadingRouteProgress) => ReadingRouteProgress
): ReadingRouteState {
  const current = getRouteProgress(state, routeId);
  const next = updater(current);
  if (next === current) return state;
  return { ...state, [routeId]: next };
}

export function setRouteLastDoc(
  state: ReadingRouteState,
  routeId: string,
  docId: string,
  now: Date = new Date()
): ReadingRouteState {
  return updateProgress(state, routeId, (current) => {
    if (current.lastDocId === docId) return current;
    return { ...current, lastDocId: docId, updatedAt: now.toISOString() };
  });
}

export function setRouteDocCompleted(
  state: ReadingRouteState,
  routeId: string,
  docId: string,
  completed: boolean,
  now: Date = new Date()
): ReadingRouteState {
  return updateProgress(state, routeId, (current) => {
    const completedSet = new Set(current.completedDocIds);
    const removedSet = new Set(current.removedDocIds);
    const isCompleted = completedSet.has(docId) && !removedSet.has(docId);
    if (isCompleted === completed) return current;

    if (completed) {
      completedSet.add(docId);
      removedSet.delete(docId);
    } else {
      completedSet.delete(docId);
      removedSet.add(docId);
    }

    return {
      ...current,
      completedDocIds: Array.from(completedSet),
      removedDocIds: Array.from(removedSet),
      updatedAt: now.toISOString(),
    };
  });
}

export function isRouteDocCompleted(
  progress: ReadingRouteProgress,
  docId: string
): boolean {
  return progress.completedDocIds.includes(docId);
}

/** Members that can actually be opened; broken placeholders are excluded. */
export function validRouteMembers(
  route: KbRoute
): Array<KbRouteMember & { docId: string }> {
  return route.members.filter(
    (member): member is KbRouteMember & { docId: string } =>
      typeof member.docId === 'string' && !member.broken
  );
}

/**
 * Resolves the queue cursor from a document anchor. A present id wins; a
 * missing id falls back to the first incomplete document (when a completion
 * predicate is given), then to index 0.
 */
export function resolveQueueCursor(
  queueIds: readonly string[],
  selectedDocId: string | null,
  isCompleted?: (docId: string) => boolean
): number {
  if (queueIds.length === 0) return 0;
  if (selectedDocId) {
    const index = queueIds.indexOf(selectedDocId);
    if (index >= 0) return index;
    if (isCompleted) {
      const firstIncomplete = queueIds.findIndex((id) => !isCompleted(id));
      if (firstIncomplete >= 0) return firstIncomplete;
    }
  }
  return 0;
}

/** Review queue for a route: every valid member, in map order. */
export function buildRouteQueue(route: KbRoute): string[] {
  return validRouteMembers(route).map((member) => member.docId);
}

/**
 * Whether an in-flight rating should advance the queue cursor. A different
 * token or tab means the user changed the queue while the request was pending;
 * the last item never advances.
 */
export function shouldAdvanceQueue(
  rated: { token: number; tab: string; index: number },
  current: { token: number; tab: string; queueLength: number }
): boolean {
  return (
    current.token === rated.token &&
    current.tab === rated.tab &&
    rated.index + 1 < current.queueLength
  );
}

export function computeRouteProgress(
  route: KbRoute,
  progress: ReadingRouteProgress
): { completed: number; total: number; ratio: number } {
  const valid = validRouteMembers(route);
  const completed = valid.filter((member) =>
    progress.completedDocIds.includes(member.docId)
  ).length;
  return {
    completed,
    total: valid.length,
    ratio: valid.length > 0 ? completed / valid.length : 0,
  };
}

export interface RouteViewMember extends KbRouteMember {
  /** 断链成员不编号；其余按可打开成员顺序从 1 起。 */
  number: number | null;
  done: boolean;
  current: boolean;
}

export interface RouteNeighbor {
  docId: string;
  title: string;
}

/**
 * 一次推导阅读路线的全部呈现状态：成员编号、完成态、当前位置、
 * 上一篇/下一篇与完成比。调用者（路线栏、页脚、快捷键）只消费该视图，
 * 不再各自过滤断链成员或重算下标。
 */
export interface RouteView {
  routeId: string;
  mapDocId: string;
  title: string;
  /** 地图顺序的全部成员，包含断链占位。 */
  members: RouteViewMember[];
  /** 可打开成员数（不含断链）。 */
  total: number;
  completed: number;
  ratio: number;
  /** 当前文档在可打开成员中的 0-based 下标；不在路线内为 -1。 */
  index: number;
  /** 当前文档的 1-based 位置；不在路线内为 0。 */
  position: number;
  prev: RouteNeighbor | null;
  next: RouteNeighbor | null;
}

export function buildRouteView(
  route: KbRoute,
  progress: ReadingRouteProgress,
  currentDocId: string | null | undefined = null
): RouteView {
  const valid = validRouteMembers(route);
  const completedIds = new Set(progress.completedDocIds);
  const index = currentDocId
    ? valid.findIndex((member) => member.docId === currentDocId)
    : -1;

  let number = 0;
  const members: RouteViewMember[] = route.members.map((member) => {
    const docId =
      typeof member.docId === 'string' && !member.broken ? member.docId : null;
    return {
      ...member,
      number: docId ? (number += 1) : null,
      done: docId !== null && completedIds.has(docId),
      current: docId !== null && docId === currentDocId,
    };
  });

  const completed = valid.filter((member) =>
    completedIds.has(member.docId)
  ).length;
  const toNeighbor = (
    member: (typeof valid)[number] | undefined
  ): RouteNeighbor | null =>
    member ? { docId: member.docId, title: member.title } : null;

  return {
    routeId: route.id,
    mapDocId: route.mapDocId,
    title: route.title,
    members,
    total: valid.length,
    completed,
    ratio: valid.length > 0 ? completed / valid.length : 0,
    index,
    position: index >= 0 ? index + 1 : 0,
    prev: toNeighbor(index > 0 ? valid[index - 1] : undefined),
    next: toNeighbor(
      index >= 0 && index < valid.length - 1 ? valid[index + 1] : undefined
    ),
  };
}

/** Resume at the last visited doc when it is still a member; otherwise the first. */
export function resolveRouteResumeDocId(
  route: KbRoute,
  progress: ReadingRouteProgress
): string | null {
  const valid = validRouteMembers(route);
  if (valid.length === 0) return null;
  if (progress.lastDocId && valid.some((m) => m.docId === progress.lastDocId)) {
    return progress.lastDocId;
  }
  return valid[0].docId;
}

export function getRoutesForDoc(
  routes: readonly KbRoute[],
  docId: string
): KbRoute[] {
  return routes.filter((route) =>
    route.members.some((member) => member.docId === docId && !member.broken)
  );
}

export function buildRouteHref(docId: string, routeId: string): string {
  return `${docHref(docId)}?route=${encodeURIComponent(routeId)}`;
}

export function parseRouteId(
  raw: string | null | undefined,
  knownRouteIds?: Iterable<string>
): string | null {
  if (!raw) return null;
  const known = knownRouteIds ? new Set(knownRouteIds) : null;

  // Prefer the literal value: route ids may legitimately contain % or +.
  if (known?.has(raw)) return raw;

  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Keep the raw value if it is not valid URI encoding.
  }
  if (!known) return decoded;
  return known.has(decoded) ? decoded : raw;
}
