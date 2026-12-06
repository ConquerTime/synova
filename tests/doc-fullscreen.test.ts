import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DOC_FULLSCREEN_STORAGE_KEY,
  isDocFullscreenActive,
  loadDocFullscreen,
  persistDocFullscreen,
} from '../src/lib/kb/doc-fullscreen';

interface StubStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 打桩 window.sessionStorage，用例结束后恢复现场。 */
function withWindow(sessionStorage: StubStorage, run: () => void): void {
  const globalRef = globalThis as { window?: unknown };
  const previous = globalRef.window;
  globalRef.window = { sessionStorage };
  try {
    run();
  } finally {
    if (previous === undefined) delete globalRef.window;
    else globalRef.window = previous;
  }
}

function memoryStorage(initial?: string): {
  keys: string[];
  storage: StubStorage;
} {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(DOC_FULLSCREEN_STORAGE_KEY, initial);
  const keys: string[] = [];
  return {
    keys,
    storage: {
      getItem(key) {
        keys.push(key);
        return values.get(key) ?? null;
      },
      setItem(key, value) {
        keys.push(key);
        values.set(key, value);
      },
    },
  };
}

test('fullscreen storage key follows the second-brain v1 convention', () => {
  assert.equal(DOC_FULLSCREEN_STORAGE_KEY, 'second-brain-doc-fullscreen-v1');
});

test('fullscreen is active only in read mode', () => {
  assert.equal(isDocFullscreenActive(true, 'read'), true);
  assert.equal(isDocFullscreenActive(true, 'outline'), false);
  assert.equal(isDocFullscreenActive(true, 'mermaid'), false);
  assert.equal(isDocFullscreenActive(true, 'oral'), false);
  assert.equal(isDocFullscreenActive(false, 'read'), false);
});

test('loadDocFullscreen only treats "true" as fullscreen', () => {
  for (const raw of ['true', '1', 'false', '', null]) {
    const { storage } = memoryStorage(raw ?? undefined);
    withWindow(storage, () => {
      assert.equal(loadDocFullscreen(), raw === 'true');
    });
  }
});

test('persist then load round-trips through the shared session key', () => {
  const { keys, storage } = memoryStorage();
  withWindow(storage, () => {
    persistDocFullscreen(true);
    assert.equal(loadDocFullscreen(), true);
    persistDocFullscreen(false);
    assert.equal(loadDocFullscreen(), false);
  });
  assert.ok(keys.every((key) => key === DOC_FULLSCREEN_STORAGE_KEY));
});

test('storage failures degrade silently', () => {
  const throwing: StubStorage = {
    getItem() {
      throw new Error('storage unavailable');
    },
    setItem() {
      throw new Error('storage unavailable');
    },
  };
  withWindow(throwing, () => {
    assert.equal(loadDocFullscreen(), false);
    assert.doesNotThrow(() => persistDocFullscreen(true));
  });
});

test('without window (SSR) load is false and persist is a no-op', () => {
  assert.equal(typeof window, 'undefined');
  assert.equal(loadDocFullscreen(), false);
  assert.doesNotThrow(() => persistDocFullscreen(true));
});