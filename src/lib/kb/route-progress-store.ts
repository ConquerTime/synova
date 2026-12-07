/**
 * 路线断点进度 module：拥有「读最新存储 → 单文档合并 → 写回 → 通知」与
 * 跨标签刷新（storage/focus）的完整协议，调用者只认识几个方法，不需要知道
 * 合并顺序、null fallback 或 updater 纯净性。存储不可用时退化为内存状态。
 *
 * 框架无关：React 绑定是 components/doc/useRouteProgress.ts 里的薄 adapter；
 * 测试注入 fake storage 与事件发射器，走同一个 interface。
 * 存储键跟随当前 KB 命名空间（reading-route 的 getReadingRouteStorageKey）：
 * kbRoot 切换后由 KbProvider 调用 refresh() 从新键重载快照，旧 KB 进度不残留。
 * 遵循 ADR-0002 D3：只写 localStorage，跨标签尽力而为，极端并发仍是最后写入者胜。
 */

import {
  READING_ROUTE_STORAGE_KEY,
  getReadingRouteStorageKey,
  loadReadingRouteState,
  saveRouteDocCompleted,
  saveRouteLastDoc,
  setRouteDocCompleted,
  setRouteLastDoc,
} from './reading-route';
import type {
  ReadingRouteProgress,
  ReadingRouteState,
  RouteStorage,
} from './reading-route';

export interface RouteProgressStore {
  /** 稳定引用：内容不变时不更换快照，也不通知。 */
  getSnapshot(): ReadingRouteState;
  subscribe(listener: () => void): () => void;
  /** 从当前 KB 命名空间键重读存储；切换 kbRoot 后调用以丢弃旧快照。 */
  refresh(): void;
  setLastDoc(routeId: string, docId: string): void;
  markCompleted(routeId: string, docId: string, completed: boolean): void;
}

export interface RouteProgressDeps {
  /** null 表示存储不可用：仅内存态，不落盘。 */
  storage?: RouteStorage | null;
  /** 外部变更提示（其他标签页写入 / 窗口聚焦）。返回取消订阅函数。 */
  externalChanges?: (notify: () => void) => () => void;
  now?: () => Date;
}

const EMPTY_STATE: ReadingRouteState = {};

function browserStorage(): RouteStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function browserExternalChanges(notify: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    // 当前 KB 命名空间键、无命名空间的 legacy 键与 clear()（key === null）
    // 都要刷新；与 reading-route / review 页的既有过滤保持一致。
    if (
      event.key === null ||
      event.key === READING_ROUTE_STORAGE_KEY ||
      event.key === getReadingRouteStorageKey()
    ) {
      notify();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('focus', notify);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('focus', notify);
  };
}

// JSON 比较对键序敏感：本 module 的写入路径都保持 normalizeProgress 的固定
// 键序，因此可靠；若未来出现其他写入者导致键序漂移，最坏只是一次多余通知，
// 不会丢更新（P2-1/P2-2 审计备注，2026-12-06）。
function sameState(a: ReadingRouteState, b: ReadingRouteState): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export function createRouteProgressStore(
  deps: RouteProgressDeps = {}
): RouteProgressStore {
  const storage = deps.storage === undefined ? browserStorage() : deps.storage;
  const externalChanges = deps.externalChanges ?? browserExternalChanges;
  const now = deps.now ?? (() => new Date());

  let state: ReadingRouteState = storage
    ? loadReadingRouteState(storage)
    : EMPTY_STATE;
  const listeners = new Set<() => void>();
  let detachExternal: (() => void) | null = null;

  function commit(next: ReadingRouteState): void {
    if (sameState(state, next)) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function refresh(): void {
    // 存储不可用时保留内存态，不能用空加载结果清掉它。
    if (!storage) return;
    commit(loadReadingRouteState(storage));
  }

  function apply(
    routeId: string,
    saved: ReadingRouteProgress | null,
    fallback: (current: ReadingRouteState) => ReadingRouteState
  ): void {
    commit(saved ? { ...state, [routeId]: saved } : fallback(state));
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      if (!detachExternal) {
        detachExternal = externalChanges(refresh);
        refresh();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && detachExternal) {
          detachExternal();
          detachExternal = null;
        }
      };
    },
    refresh,
    setLastDoc(routeId, docId) {
      const at = now();
      const saved = saveRouteLastDoc(routeId, docId, storage, at);
      apply(routeId, saved, (current) =>
        setRouteLastDoc(current, routeId, docId, at)
      );
    },
    markCompleted(routeId, docId, completed) {
      const at = now();
      const saved = saveRouteDocCompleted(routeId, docId, completed, storage, at);
      apply(routeId, saved, (current) =>
        setRouteDocCompleted(current, routeId, docId, completed, at)
      );
    },
  };
}

let browserStore: RouteProgressStore | null = null;

/** 浏览器单例：同一标签页内所有消费者共享一份存储真相。 */
export function getRouteProgressStore(): RouteProgressStore {
  if (!browserStore) browserStore = createRouteProgressStore();
  return browserStore;
}

/** SSR / hydration 用的稳定空快照。 */
export function getServerRouteProgressSnapshot(): ReadingRouteState {
  return EMPTY_STATE;
}