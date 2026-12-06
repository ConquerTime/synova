import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  NAV_COLLAPSED_STORAGE_KEY,
  NAV_COLLAPSED_STORED_VALUE,
  NAV_EXPANDED_STORED_VALUE,
  NAV_RAIL_DESKTOP_MIN_WIDTH,
  buildNavCollapsedBootstrapScript,
  parseNavCollapsed,
  persistNavCollapsed,
  readNavCollapsed,
  shouldToggleNavRail,
} from '../src/lib/kb/nav-rail';
import type {
  NavCollapsedReadStorage,
  NavCollapsedWriteStorage,
  NavRailShortcutInput,
} from '../src/lib/kb/nav-rail';

function makeReadStorage(
  value: string | null,
  options?: { throws?: boolean }
): NavCollapsedReadStorage {
  return {
    getItem() {
      if (options?.throws) {
        throw new Error('storage unavailable');
      }
      return value;
    },
  };
}

function makeWriteStorage(options?: { throws?: boolean }): {
  storage: NavCollapsedWriteStorage;
  writes: Array<{ key: string; value: string }>;
} {
  const writes: Array<{ key: string; value: string }> = [];
  return {
    writes,
    storage: {
      setItem(key, value) {
        if (options?.throws) {
          throw new Error('storage unavailable');
        }
        writes.push({ key, value });
      },
    },
  };
}

function makeShortcut(
  overrides: Partial<NavRailShortcutInput> = {}
): NavRailShortcutInput {
  return {
    key: 'b',
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    targetTagName: 'BODY',
    targetIsContentEditable: false,
    viewportWidth: 1440,
    ...overrides,
  };
}

function runBootstrapScript(
  raw: string | null,
  options?: { throws?: boolean }
): { marker: string | undefined; keys: string[] } {
  const dataset: { navCollapsed?: string } = {};
  const keys: string[] = [];
  runInNewContext(buildNavCollapsedBootstrapScript(), {
    window: {
      localStorage: {
        getItem(key: string) {
          keys.push(key);
          if (options?.throws) {
            throw new Error('storage unavailable');
          }
          return raw;
        },
      },
    },
    document: { documentElement: { dataset } },
  });
  return { marker: dataset.navCollapsed, keys };
}

test('nav collapsed storage key follows the second-brain v1 convention', () => {
  assert.equal(NAV_COLLAPSED_STORAGE_KEY, 'second-brain-nav-collapsed-v1');
  assert.equal(NAV_COLLAPSED_STORED_VALUE, '1');
  assert.equal(NAV_EXPANDED_STORED_VALUE, '0');
  assert.equal(NAV_RAIL_DESKTOP_MIN_WIDTH, 768);
});

test('parseNavCollapsed only treats "1" as collapsed', () => {
  assert.equal(parseNavCollapsed('1'), true);
  assert.equal(parseNavCollapsed('0'), false);
  assert.equal(parseNavCollapsed(''), false);
  assert.equal(parseNavCollapsed(null), false);
  assert.equal(parseNavCollapsed(undefined), false);
  assert.equal(parseNavCollapsed('true'), false);
  assert.equal(parseNavCollapsed('collapsed'), false);
});

test('readNavCollapsed reads the shared key', () => {
  const values: string[] = [];
  const storage: NavCollapsedReadStorage = {
    getItem(key) {
      values.push(key);
      return '1';
    },
  };
  assert.equal(readNavCollapsed(storage), true);
  assert.deepEqual(values, [NAV_COLLAPSED_STORAGE_KEY]);
});

test('readNavCollapsed returns expanded when the key is missing', () => {
  assert.equal(readNavCollapsed(makeReadStorage(null)), false);
});

test('readNavCollapsed returns expanded when getItem throws', () => {
  assert.equal(readNavCollapsed(makeReadStorage(null, { throws: true })), false);
});

test('persistNavCollapsed writes "1" when collapsed and "0" when expanded', () => {
  const { storage, writes } = makeWriteStorage();
  persistNavCollapsed(storage, true);
  persistNavCollapsed(storage, false);
  assert.deepEqual(writes, [
    { key: NAV_COLLAPSED_STORAGE_KEY, value: '1' },
    { key: NAV_COLLAPSED_STORAGE_KEY, value: '0' },
  ]);
});

test('persistNavCollapsed swallows setItem failures', () => {
  const { storage } = makeWriteStorage({ throws: true });
  assert.doesNotThrow(() => persistNavCollapsed(storage, true));
});

test('shouldToggleNavRail accepts Cmd+B and Ctrl+B', () => {
  assert.equal(shouldToggleNavRail(makeShortcut({ metaKey: true })), true);
  assert.equal(
    shouldToggleNavRail(makeShortcut({ metaKey: false, ctrlKey: true })),
    true
  );
});

test('shouldToggleNavRail requires a modifier and rejects Alt or Shift', () => {
  assert.equal(
    shouldToggleNavRail(makeShortcut({ metaKey: false, ctrlKey: false })),
    false
  );
  assert.equal(shouldToggleNavRail(makeShortcut({ altKey: true })), false);
  assert.equal(shouldToggleNavRail(makeShortcut({ shiftKey: true })), false);
});

test('shouldToggleNavRail recognizes both key casings', () => {
  assert.equal(shouldToggleNavRail(makeShortcut({ key: 'b' })), true);
  assert.equal(shouldToggleNavRail(makeShortcut({ key: 'B' })), true);
  assert.equal(shouldToggleNavRail(makeShortcut({ key: 'k' })), false);
});

test('shouldToggleNavRail ignores auto-repeat keydowns', () => {
  assert.equal(shouldToggleNavRail(makeShortcut({ repeat: true })), false);
  assert.equal(shouldToggleNavRail(makeShortcut({ repeat: false })), true);
  assert.equal(shouldToggleNavRail(makeShortcut()), true);
});

test('shouldToggleNavRail ignores text-entry targets', () => {
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'input', 'TextArea']) {
    assert.equal(
      shouldToggleNavRail(makeShortcut({ targetTagName: tagName })),
      false,
      `expected ${tagName} to be filtered`
    );
  }
  assert.equal(
    shouldToggleNavRail(makeShortcut({ targetIsContentEditable: true })),
    false
  );
  assert.equal(
    shouldToggleNavRail(
      makeShortcut({ targetTagName: 'DIV', targetIsContentEditable: false })
    ),
    true
  );
});

test('shouldToggleNavRail only fires at the desktop breakpoint', () => {
  assert.equal(
    shouldToggleNavRail(makeShortcut({ viewportWidth: 767 })),
    false
  );
  assert.equal(
    shouldToggleNavRail(makeShortcut({ viewportWidth: 768 })),
    true
  );
});

test('bootstrap script uses the shared key and matches parseNavCollapsed', () => {
  const raws: Array<string | null> = ['1', '0', '', 'true', 'garbage', null];
  for (const raw of raws) {
    const { marker, keys } = runBootstrapScript(raw);
    assert.deepEqual(keys, [NAV_COLLAPSED_STORAGE_KEY]);
    assert.equal(
      marker === NAV_COLLAPSED_STORED_VALUE,
      parseNavCollapsed(raw),
      `bootstrap marker diverged from parseNavCollapsed for ${String(raw)}`
    );
  }
});

test('bootstrap script falls back to expanded when storage throws', () => {
  const { marker } = runBootstrapScript(null, { throws: true });
  assert.equal(marker, NAV_EXPANDED_STORED_VALUE);
  assert.equal(parseNavCollapsed(null), false);
});
