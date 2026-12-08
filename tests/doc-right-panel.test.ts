import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DOC_RIGHT_PANEL_STORAGE_KEY,
  loadRightPanelOpen,
  normalizeRightPanelOpen,
  persistRightPanelOpen,
  resolveInitialRightPanelOpen,
  resolveRightPanelModeChange,
  resolveRightPanelToggle,
} from '../src/lib/kb/doc-right-panel';

type FakeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function withFakeWindow<T>(localStorage: FakeStorage, run: () => T): T {
  const globalRecord = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in globalRecord;
  const original = globalRecord.window;
  globalRecord.window = { localStorage };
  try {
    return run();
  } finally {
    if (hadWindow) globalRecord.window = original;
    else delete globalRecord.window;
  }
}

function memoryStorage(store = new Map<string, string>()): FakeStorage {
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

test('right panel storage key is independent from the outline switch', () => {
  assert.equal(DOC_RIGHT_PANEL_STORAGE_KEY, 'second-brain-doc-right-open-v1');
});

test('normalizeRightPanelOpen defaults to expanded and ignores invalid values', () => {
  assert.equal(normalizeRightPanelOpen(null), true);
  assert.equal(normalizeRightPanelOpen(undefined), true);
  assert.equal(normalizeRightPanelOpen(''), true);
  assert.equal(normalizeRightPanelOpen('true'), true);
  assert.equal(normalizeRightPanelOpen('1'), true);
  assert.equal(normalizeRightPanelOpen('{"open":false}'), true);
  assert.equal(normalizeRightPanelOpen('false'), false);
});

test('loadRightPanelOpen defaults expanded and persistRightPanelOpen round-trips', () => {
  const store = new Map<string, string>();
  const storage = memoryStorage(store);
  withFakeWindow(storage, () => {
    assert.equal(loadRightPanelOpen(), true);
    persistRightPanelOpen(false);
    assert.equal(store.get(DOC_RIGHT_PANEL_STORAGE_KEY), 'false');
    assert.equal(loadRightPanelOpen(), false);
    persistRightPanelOpen(true);
    assert.equal(loadRightPanelOpen(), true);
  });
});

test('loadRightPanelOpen treats a corrupted stored value as expanded', () => {
  const store = new Map<string, string>([[DOC_RIGHT_PANEL_STORAGE_KEY, 'nope']]);
  withFakeWindow(memoryStorage(store), () => {
    assert.equal(loadRightPanelOpen(), true);
  });
});

test('storage access failures degrade silently to expanded', () => {
  const throwing: FakeStorage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  withFakeWindow(throwing, () => {
    assert.equal(loadRightPanelOpen(), true);
    assert.doesNotThrow(() => persistRightPanelOpen(false));
  });
});

test('resolveInitialRightPanelOpen collapses palace deep links and honors the persisted value otherwise', () => {
  assert.equal(
    resolveInitialRightPanelOpen({ mode: 'palace', persistedOpen: true }),
    false
  );
  assert.equal(
    resolveInitialRightPanelOpen({ mode: 'palace', persistedOpen: false }),
    false
  );
  assert.equal(
    resolveInitialRightPanelOpen({ mode: 'read', persistedOpen: true }),
    true
  );
  assert.equal(
    resolveInitialRightPanelOpen({ mode: 'read', persistedOpen: false }),
    false
  );
});

test('resolveRightPanelModeChange collapses on entering the palace', () => {
  assert.deepEqual(
    resolveRightPanelModeChange({
      prevMode: 'read',
      nextMode: 'palace',
      persistedOpen: true,
    }),
    { open: false }
  );
  assert.deepEqual(
    resolveRightPanelModeChange({
      prevMode: 'outline',
      nextMode: 'palace',
      persistedOpen: true,
    }),
    { open: false }
  );
});

test('resolveRightPanelModeChange restores the pre-entry persisted state on leaving the palace', () => {
  assert.deepEqual(
    resolveRightPanelModeChange({
      prevMode: 'palace',
      nextMode: 'read',
      persistedOpen: false,
    }),
    { open: false }
  );
  assert.deepEqual(
    resolveRightPanelModeChange({
      prevMode: 'palace',
      nextMode: 'read',
      persistedOpen: true,
    }),
    { open: true }
  );
});

test('resolveRightPanelModeChange leaves visibility untouched for non-palace transitions', () => {
  assert.equal(
    resolveRightPanelModeChange({
      prevMode: 'read',
      nextMode: 'outline',
      persistedOpen: true,
    }),
    null
  );
  assert.equal(
    resolveRightPanelModeChange({
      prevMode: 'outline',
      nextMode: 'mermaid',
      persistedOpen: false,
    }),
    null
  );
  assert.equal(
    resolveRightPanelModeChange({
      prevMode: 'palace',
      nextMode: 'palace',
      persistedOpen: true,
    }),
    null
  );
});

test('resolveRightPanelToggle persists outside the palace only', () => {
  assert.deepEqual(resolveRightPanelToggle({ mode: 'read', nextOpen: false }), {
    open: false,
    persist: true,
  });
  assert.deepEqual(resolveRightPanelToggle({ mode: 'read', nextOpen: true }), {
    open: true,
    persist: true,
  });
  assert.deepEqual(resolveRightPanelToggle({ mode: 'palace', nextOpen: false }), {
    open: false,
    persist: false,
  });
  assert.deepEqual(resolveRightPanelToggle({ mode: 'palace', nextOpen: true }), {
    open: true,
    persist: false,
  });
});