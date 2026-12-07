import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRouteProgressStore,
  getServerRouteProgressSnapshot,
} from '../src/lib/kb/route-progress-store';
import {
  READING_ROUTE_STORAGE_KEY,
  loadReadingRouteState,
  saveReadingRouteState,
  setReadingRouteKbRoot,
} from '../src/lib/kb/reading-route';
import { readingRouteStorageKey } from '../src/lib/kb/kb-settings-types';
import type { RouteStorage } from '../src/lib/kb/reading-route';

const ROUTE_ID = 'wiki/_maps/demo';
const OTHER_ROUTE_ID = 'wiki/_maps/other';
const NOW = new Date('2026-12-06T00:00:00.000Z');

function fakeStorage(): RouteStorage & { memory: Map<string, string> } {
  const memory = new Map<string, string>();
  return {
    memory,
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  };
}

/** 测试 adapter：手动发射「其他标签页可能改了存储」的提示。 */
function fakeExternalChanges() {
  const listeners = new Set<() => void>();
  return {
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    emit() {
      for (const listener of listeners) listener();
    },
    listenerCount() {
      return listeners.size;
    },
  };
}

function makeStore(storage: RouteStorage | null) {
  const external = fakeExternalChanges();
  const store = createRouteProgressStore({
    storage,
    externalChanges: external.subscribe,
    now: () => NOW,
  });
  return { store, external };
}

/** 浏览器事件目标的替身：足够跑 storage/focus 过滤逻辑。 */
function fakeBrowserWindow() {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  const listenersFor = (type: string) => {
    let set = listeners.get(type);
    if (!set) {
      set = new Set();
      listeners.set(type, set);
    }
    return set;
  };
  return {
    addEventListener(type: string, listener: (event: Event) => void) {
      listenersFor(type).add(listener);
    },
    removeEventListener(type: string, listener: (event: Event) => void) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type: string, event: Event) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function installBrowserWindow(value: unknown): () => void {
  const holder = globalThis as unknown as { window?: unknown };
  const previous = holder.window;
  holder.window = value;
  return () => {
    if (previous === undefined) delete holder.window;
    else holder.window = previous;
  };
}

test('markCompleted writes through storage, updates the snapshot and notifies', () => {
  const storage = fakeStorage();
  const { store } = makeStore(storage);
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });

  store.markCompleted(ROUTE_ID, 'wiki/a', true);

  assert.equal(notified, 1);
  assert.deepEqual(store.getSnapshot()[ROUTE_ID].completedDocIds, ['wiki/a']);
  assert.equal(store.getSnapshot()[ROUTE_ID].updatedAt, NOW.toISOString());
  assert.deepEqual(
    loadReadingRouteState(storage)[ROUTE_ID].completedDocIds,
    ['wiki/a']
  );
});

test('updates merge with the latest stored state, not the cached snapshot', () => {
  const storage = fakeStorage();
  const { store, external } = makeStore(storage);
  store.subscribe(() => {});
  store.markCompleted(ROUTE_ID, 'wiki/a', true);

  // Another tab completes wiki/b and touches another route directly in storage.
  const behind = loadReadingRouteState(storage);
  behind[ROUTE_ID].completedDocIds.push('wiki/b');
  behind[OTHER_ROUTE_ID] = {
    lastDocId: 'wiki/z',
    completedDocIds: [],
    removedDocIds: [],
    updatedAt: NOW.toISOString(),
  };
  saveReadingRouteState(behind, storage);

  // A stale snapshot must not clobber the other tab's completion.
  store.setLastDoc(ROUTE_ID, 'wiki/a');
  assert.deepEqual(
    [...store.getSnapshot()[ROUTE_ID].completedDocIds].sort(),
    ['wiki/a', 'wiki/b']
  );

  // Other routes enter the snapshot on the next refresh hint.
  external.emit();
  assert.equal(store.getSnapshot()[OTHER_ROUTE_ID].lastDocId, 'wiki/z');
});

test('external change hints refresh the snapshot; identical content keeps it stable', () => {
  const storage = fakeStorage();
  const { store, external } = makeStore(storage);
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });

  // Another tab writes; the hint carries no payload, the store re-reads.
  saveReadingRouteState(
    {
      [ROUTE_ID]: {
        lastDocId: 'wiki/b',
        completedDocIds: ['wiki/b'],
        removedDocIds: [],
        updatedAt: NOW.toISOString(),
      },
    },
    storage
  );
  external.emit();
  assert.equal(notified, 1);
  assert.deepEqual(store.getSnapshot()[ROUTE_ID].completedDocIds, ['wiki/b']);

  // Same content again: no notification, same snapshot reference.
  const before = store.getSnapshot();
  external.emit();
  assert.equal(notified, 1);
  assert.equal(store.getSnapshot(), before);
});

test('tombstones survive unrelated updates through the store', () => {
  const storage = fakeStorage();
  const { store } = makeStore(storage);
  store.markCompleted(ROUTE_ID, 'wiki/a', true);
  store.markCompleted(ROUTE_ID, 'wiki/b', true);
  store.markCompleted(ROUTE_ID, 'wiki/b', false);

  store.setLastDoc(ROUTE_ID, 'wiki/a');
  const progress = store.getSnapshot()[ROUTE_ID];
  assert.deepEqual(progress.completedDocIds, ['wiki/a']);
  assert.deepEqual(progress.removedDocIds, ['wiki/b']);

  // Explicit re-completion clears the tombstone.
  store.markCompleted(ROUTE_ID, 'wiki/b', true);
  assert.deepEqual(
    [...store.getSnapshot()[ROUTE_ID].completedDocIds].sort(),
    ['wiki/a', 'wiki/b']
  );
  assert.deepEqual(store.getSnapshot()[ROUTE_ID].removedDocIds, []);
});

test('without storage the store degrades to in-memory state and keeps it on refresh', () => {
  const { store, external } = makeStore(null);
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });

  store.markCompleted(ROUTE_ID, 'wiki/a', true);
  store.setLastDoc(ROUTE_ID, 'wiki/a');
  assert.equal(notified, 2);
  assert.deepEqual(store.getSnapshot()[ROUTE_ID].completedDocIds, ['wiki/a']);
  assert.equal(store.getSnapshot()[ROUTE_ID].lastDocId, 'wiki/a');

  // A refresh hint must not wipe the in-memory fallback state.
  external.emit();
  assert.deepEqual(store.getSnapshot()[ROUTE_ID].completedDocIds, ['wiki/a']);
});

test('quota write failure degrades to memory; a later refresh replays the stale stored value', () => {
  // 存储里已有旧值（此前写入成功），随后 setItem 开始抛错（quota）。
  const memory = new Map<string, string>();
  memory.set(
    READING_ROUTE_STORAGE_KEY,
    JSON.stringify({
      [ROUTE_ID]: {
        lastDocId: null,
        completedDocIds: ['wiki/a'],
        removedDocIds: [],
        updatedAt: NOW.toISOString(),
      },
    })
  );
  const storage: RouteStorage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  const { store, external } = makeStore(storage);
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });

  // save* 捕获写入异常返回 null → 纯函数 fallback 更新内存快照。
  store.markCompleted(ROUTE_ID, 'wiki/b', true);
  assert.equal(notified, 1);
  assert.deepEqual(
    [...store.getSnapshot()[ROUTE_ID].completedDocIds].sort(),
    ['wiki/a', 'wiki/b']
  );
  // 落盘失败：存储仍是旧值。
  assert.deepEqual(
    loadReadingRouteState(storage)[ROUTE_ID].completedDocIds,
    ['wiki/a']
  );

  // 既有语义（ADR-0002 D3 尽力而为）：focus/storage 刷新重读存储，
  // 用存储旧值覆盖内存增量——未落盘的 wiki/b 丢失。此测试固化该降级行为。
  external.emit();
  assert.equal(notified, 2);
  assert.deepEqual(store.getSnapshot()[ROUTE_ID].completedDocIds, ['wiki/a']);
});

test('idempotent updates do not notify or replace the snapshot', () => {
  const storage = fakeStorage();
  const { store } = makeStore(storage);
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });

  store.setLastDoc(ROUTE_ID, 'wiki/a');
  const afterFirst = store.getSnapshot();
  store.setLastDoc(ROUTE_ID, 'wiki/a');
  assert.equal(notified, 1);
  assert.equal(store.getSnapshot(), afterFirst);

  store.markCompleted(ROUTE_ID, 'wiki/a', true);
  store.markCompleted(ROUTE_ID, 'wiki/a', true);
  assert.equal(notified, 2);
});

test('external listeners attach on first subscriber and detach on last', () => {
  const storage = fakeStorage();
  const { store, external } = makeStore(storage);
  assert.equal(external.listenerCount(), 0);

  const unsubscribeA = store.subscribe(() => {});
  const unsubscribeB = store.subscribe(() => {});
  assert.equal(external.listenerCount(), 1);

  unsubscribeA();
  assert.equal(external.listenerCount(), 1);
  unsubscribeB();
  assert.equal(external.listenerCount(), 0);

  // Re-subscribing re-attaches and refreshes from storage.
  saveReadingRouteState(
    {
      [ROUTE_ID]: {
        lastDocId: 'wiki/b',
        completedDocIds: [],
        removedDocIds: [],
        updatedAt: NOW.toISOString(),
      },
    },
    storage
  );
  const unsubscribeC = store.subscribe(() => {});
  assert.equal(external.listenerCount(), 1);
  assert.equal(store.getSnapshot()[ROUTE_ID].lastDocId, 'wiki/b');
  unsubscribeC();
});

test('server snapshot is a stable empty state', () => {
  assert.equal(
    getServerRouteProgressSnapshot(),
    getServerRouteProgressSnapshot()
  );
  assert.deepEqual(getServerRouteProgressSnapshot(), {});
});

test('setReadingRouteKbRoot reports whether the root changed', () => {
  try {
    // 初始为 null；KbProvider 的 refresh 分支依赖“变化才刷新”的返回值。
    assert.equal(setReadingRouteKbRoot(null), false);
    assert.equal(setReadingRouteKbRoot('/tmp/example-kb-a'), true);
    assert.equal(setReadingRouteKbRoot('/tmp/example-kb-a'), false);
    assert.equal(setReadingRouteKbRoot('/tmp/example-kb-b'), true);
    assert.equal(setReadingRouteKbRoot(null), true);
  } finally {
    setReadingRouteKbRoot(null);
  }
});

test('writes go to the current KB namespace and refresh drops the previous KB snapshot', () => {
  const storage = fakeStorage();
  const rootA = '/tmp/example-kb-a';
  const rootB = '/tmp/example-kb-b';
  const keyA = readingRouteStorageKey(rootA);
  const keyB = readingRouteStorageKey(rootB);
  try {
    setReadingRouteKbRoot(rootA);
    const { store } = makeStore(storage);
    store.subscribe(() => {});
    store.markCompleted(ROUTE_ID, 'wiki/a', true);
    store.setLastDoc(ROUTE_ID, 'wiki/a');

    assert.ok(storage.memory.has(keyA));
    assert.equal(storage.memory.has(READING_ROUTE_STORAGE_KEY), false);
    assert.deepEqual(
      loadReadingRouteState(storage)[ROUTE_ID].completedDocIds,
      ['wiki/a']
    );

    // KbProvider 切换 kbRoot 后调用 refresh：新命名空间为空，旧 KB 进度不残留。
    setReadingRouteKbRoot(rootB);
    store.refresh();
    assert.deepEqual(store.getSnapshot(), {});

    // 切换后的写入只落在新命名空间。
    store.markCompleted(ROUTE_ID, 'wiki/b', true);
    assert.ok(storage.memory.has(keyB));
    assert.deepEqual(
      JSON.parse(storage.memory.get(keyB) ?? '{}')[ROUTE_ID].completedDocIds,
      ['wiki/b']
    );
    assert.deepEqual(
      JSON.parse(storage.memory.get(keyA) ?? '{}')[ROUTE_ID].completedDocIds,
      ['wiki/a']
    );

    // 切回旧 KB 时还能读到它自己的进度。
    setReadingRouteKbRoot(rootA);
    store.refresh();
    assert.deepEqual(store.getSnapshot()[ROUTE_ID].completedDocIds, ['wiki/a']);
  } finally {
    setReadingRouteKbRoot(null);
  }
});

test('legacy progress is read as a fallback and rewritten under the KB namespace', () => {
  const storage = fakeStorage();
  const root = '/tmp/example-kb-legacy';
  const legacy = {
    [ROUTE_ID]: {
      lastDocId: 'wiki/old',
      completedDocIds: ['wiki/old'],
      removedDocIds: [],
      updatedAt: NOW.toISOString(),
    },
  };
  storage.memory.set(READING_ROUTE_STORAGE_KEY, JSON.stringify(legacy));
  try {
    setReadingRouteKbRoot(root);
    const { store } = makeStore(storage);
    store.subscribe(() => {});
    assert.deepEqual(store.getSnapshot()[ROUTE_ID].completedDocIds, ['wiki/old']);

    store.markCompleted(ROUTE_ID, 'wiki/new', true);
    const key = readingRouteStorageKey(root);
    assert.ok(storage.memory.has(key));
    assert.deepEqual(
      [...loadReadingRouteState(storage)[ROUTE_ID].completedDocIds].sort(),
      ['wiki/new', 'wiki/old']
    );
    // Legacy key 只做兼容读取，永远不会被重写。
    assert.deepEqual(
      JSON.parse(storage.memory.get(READING_ROUTE_STORAGE_KEY) ?? '{}'),
      legacy
    );
  } finally {
    setReadingRouteKbRoot(null);
  }
});

test('storage events for the current namespaced key, the legacy key and null refresh; unrelated keys are ignored', () => {
  const storage = fakeStorage();
  const browserWindow = fakeBrowserWindow();
  const restoreWindow = installBrowserWindow(browserWindow);
  const root = '/tmp/example-kb-events';
  const key = readingRouteStorageKey(root);
  try {
    setReadingRouteKbRoot(root);
    const store = createRouteProgressStore({ storage, now: () => NOW });
    let notified = 0;
    store.subscribe(() => {
      notified += 1;
    });
    assert.equal(browserWindow.listenerCount('storage'), 1);
    assert.equal(browserWindow.listenerCount('focus'), 1);

    const write = (lastDocId: string) =>
      saveReadingRouteState(
        {
          [ROUTE_ID]: {
            lastDocId,
            completedDocIds: [],
            removedDocIds: [],
            updatedAt: NOW.toISOString(),
          },
        },
        storage
      );

    write('wiki/a');
    browserWindow.dispatch('storage', { key: 'unrelated-key' } as StorageEvent);
    assert.equal(store.getSnapshot()[ROUTE_ID], undefined);
    assert.equal(notified, 0);

    browserWindow.dispatch('storage', { key } as StorageEvent);
    assert.equal(store.getSnapshot()[ROUTE_ID].lastDocId, 'wiki/a');
    assert.equal(notified, 1);

    write('wiki/b');
    browserWindow.dispatch('storage', {
      key: READING_ROUTE_STORAGE_KEY,
    } as StorageEvent);
    assert.equal(store.getSnapshot()[ROUTE_ID].lastDocId, 'wiki/b');
    assert.equal(notified, 2);

    write('wiki/c');
    browserWindow.dispatch('storage', { key: null } as StorageEvent);
    assert.equal(store.getSnapshot()[ROUTE_ID].lastDocId, 'wiki/c');
    assert.equal(notified, 3);

    write('wiki/d');
    browserWindow.dispatch('focus', {} as Event);
    assert.equal(store.getSnapshot()[ROUTE_ID].lastDocId, 'wiki/d');
    assert.equal(notified, 4);
  } finally {
    setReadingRouteKbRoot(null);
    restoreWindow();
  }
});