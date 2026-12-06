import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { extractRouteLinks } from '../src/lib/kb/parser';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import {
  buildRouteHref,
  buildRouteQueue,
  computeRouteProgress,
  getRoutesForDoc,
  loadReadingRouteState,
  parseReadingRouteState,
  parseRouteId,
  READING_ROUTE_STORAGE_KEY,
  resolveQueueCursor,
  resolveRouteResumeDocId,
  saveReadingRouteState,
  saveRouteDocCompleted,
  saveRouteLastDoc,
  setRouteDocCompleted,
  setRouteLastDoc,
  shouldAdvanceQueue,
} from '../src/lib/kb/reading-route';
import type { ReadingRouteProgress } from '../src/lib/kb/reading-route';
import type { KbRoute } from '../src/lib/kb/types';

const ROUTE_MAP = `# 演示地图

## 阅读路线

按顺序阅读：

1. [第一篇](../a.md) —— 说明文字忽略
2. [第二篇](../b.md)
3. [重复第一篇](../a.md)
4. 没有链接的条目
5. ![图片](../img.png)
6. [外链](https://example.com/x.md)
7. [非 Markdown](../c.txt)
8. [下一节](../d.md)
9. [自己](../_maps/demo.md)
10. [越界](../../../outside.md)

- [无序列表](../w.md)

| 序号 | 文档 |
|---|---|
| 1 | [表格](../t.md) |

\`\`\`md
1. [代码块](../code.md)
\`\`\`

## 学习顺序

1. [不应出现](../should-not-appear.md)
`;

test('extractRouteLinks only reads top-level ordered items under ## 阅读路线', () => {
  const links = extractRouteLinks(ROUTE_MAP, 'wiki/_maps/demo.md');
  assert.deepEqual(
    links.map((link) => link.resolvedId),
    ['wiki/a', 'wiki/b', 'wiki/d', null]
  );
  assert.deepEqual(
    links.map((link) => link.label),
    ['第一篇', '第二篇', '下一节', '越界']
  );
  assert.equal(
    links.some((link) => link.label === '自己'),
    false,
    'the map must not include itself'
  );
  assert.equal(
    links.some((link) => link.label === '重复第一篇'),
    false,
    'duplicates keep the first occurrence'
  );
});

test('extractRouteLinks returns no members when the section is missing or empty', () => {
  assert.deepEqual(
    extractRouteLinks('# 地图\n\n## 学习顺序\n\n1. [A](../a.md)\n', 'wiki/_maps/demo.md'),
    []
  );
  assert.deepEqual(
    extractRouteLinks('## 阅读路线\n\n没有列表\n\n## 下一节\n', 'wiki/_maps/demo.md'),
    []
  );
});

const ROUTE: KbRoute = {
  id: 'wiki/_maps/demo',
  mapDocId: 'wiki/_maps/demo',
  title: '演示路线',
  members: [
    {
      docId: 'wiki/a',
      title: 'A',
      rawTarget: '../a.md',
      layer: 'wiki',
      broken: false,
    },
    {
      docId: null,
      title: '缺失',
      rawTarget: '../missing.md',
      layer: null,
      broken: true,
    },
    {
      docId: 'wiki/b',
      title: 'B',
      rawTarget: '../b.md',
      layer: 'wiki',
      broken: false,
    },
  ],
};

function progress(
  overrides: Partial<ReadingRouteProgress> = {}
): ReadingRouteProgress {
  return {
    lastDocId: null,
    completedDocIds: [],
    removedDocIds: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('route progress excludes broken members and resolves resume positions', () => {
  const current = progress({
    lastDocId: null,
    completedDocIds: ['wiki/a'],
  });
  assert.deepEqual(computeRouteProgress(ROUTE, current), {
    completed: 1,
    total: 2,
    ratio: 0.5,
  });
  assert.equal(resolveRouteResumeDocId(ROUTE, current), 'wiki/a');
  assert.equal(
    resolveRouteResumeDocId(ROUTE, progress({ lastDocId: 'wiki/b' })),
    'wiki/b'
  );
  assert.equal(
    resolveRouteResumeDocId(ROUTE, progress({ lastDocId: 'wiki/removed' })),
    'wiki/a'
  );
});

test('buildRouteQueue keeps valid members in map order', () => {
  assert.deepEqual(buildRouteQueue(ROUTE), ['wiki/a', 'wiki/b']);
});

test('resolveQueueCursor anchors by docId and falls back to the first incomplete', () => {
  const queue = ['wiki/a', 'wiki/b', 'wiki/c'];
  assert.equal(resolveQueueCursor(queue, 'wiki/b'), 1);
  assert.equal(resolveQueueCursor(queue, null), 0);
  assert.equal(resolveQueueCursor(queue, 'wiki/missing'), 0);
  assert.equal(
    resolveQueueCursor(queue, 'wiki/missing', (id) => id === 'wiki/a'),
    1
  );
  assert.equal(resolveQueueCursor(queue, 'wiki/missing', () => true), 0);
  assert.equal(resolveQueueCursor([], 'wiki/a'), 0);
});

test('shouldAdvanceQueue only advances when token, tab and next item are valid', () => {
  const rated = { token: 1, tab: 'map', index: 0 };
  assert.equal(
    shouldAdvanceQueue(rated, { token: 1, tab: 'map', queueLength: 2 }),
    true
  );
  assert.equal(
    shouldAdvanceQueue(rated, { token: 2, tab: 'map', queueLength: 2 }),
    false
  );
  assert.equal(
    shouldAdvanceQueue(rated, { token: 1, tab: 'sprint', queueLength: 2 }),
    false
  );
  assert.equal(
    shouldAdvanceQueue(
      { ...rated, index: 1 },
      { token: 1, tab: 'map', queueLength: 2 }
    ),
    false
  );
});

test('route progress updates are pure and idempotent', () => {
  const initial = {};
  const withDoc = setRouteLastDoc(initial, ROUTE.id, 'wiki/a');
  assert.equal(withDoc[ROUTE.id].lastDocId, 'wiki/a');
  assert.equal(setRouteLastDoc(withDoc, ROUTE.id, 'wiki/a'), withDoc);

  const completed = setRouteDocCompleted(withDoc, ROUTE.id, 'wiki/a', true);
  assert.deepEqual(completed[ROUTE.id].completedDocIds, ['wiki/a']);
  assert.equal(
    setRouteDocCompleted(completed, ROUTE.id, 'wiki/a', true),
    completed
  );

  const uncompleted = setRouteDocCompleted(
    completed,
    ROUTE.id,
    'wiki/a',
    false
  );
  assert.deepEqual(uncompleted[ROUTE.id].completedDocIds, []);
  assert.deepEqual(uncompleted[ROUTE.id].removedDocIds, ['wiki/a']);

  const recompleted = setRouteDocCompleted(
    uncompleted,
    ROUTE.id,
    'wiki/a',
    true
  );
  assert.deepEqual(recompleted[ROUTE.id].completedDocIds, ['wiki/a']);
  assert.deepEqual(recompleted[ROUTE.id].removedDocIds, []);
});

test('parseReadingRouteState drops malformed values and dedupes completed ids', () => {
  const state = parseReadingRouteState({
    'wiki/_maps/demo': {
      lastDocId: 'wiki/a',
      completedDocIds: ['wiki/a', 'wiki/a', 42, 'wiki/c'],
      removedDocIds: ['wiki/c', 42],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    broken: 'not-an-object',
    empty: { lastDocId: 42, completedDocIds: 'nope' },
  });

  assert.deepEqual(state['wiki/_maps/demo'].completedDocIds, ['wiki/a']);
  assert.deepEqual(state['wiki/_maps/demo'].removedDocIds, ['wiki/c']);
  assert.equal(state.broken, undefined);
  assert.equal(state.empty.lastDocId, null);
  assert.deepEqual(state.empty.completedDocIds, []);
  assert.deepEqual(state.empty.removedDocIds, []);
});

test('route state round-trips through storage and degrades on malformed JSON', () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  };

  const state = setRouteDocCompleted(
    setRouteLastDoc({}, ROUTE.id, 'wiki/a'),
    ROUTE.id,
    'wiki/a',
    true
  );
  saveReadingRouteState(state, storage);
  assert.equal(memory.has(READING_ROUTE_STORAGE_KEY), true);
  assert.deepEqual(loadReadingRouteState(storage), state);

  memory.set(READING_ROUTE_STORAGE_KEY, '{not json');
  assert.deepEqual(loadReadingRouteState(storage), {});
  assert.deepEqual(loadReadingRouteState(null), {});
});

test('saveRouteDocCompleted merges across tabs and preserves other routes', () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  };
  const other = progress({
    lastDocId: 'wiki/b',
    completedDocIds: ['wiki/b'],
    updatedAt: '2026-01-02T00:00:00.000Z',
  });
  saveReadingRouteState({ 'wiki/_maps/other': other }, storage);

  // Tab A completes wiki/b.
  const tabA = saveRouteDocCompleted(ROUTE.id, 'wiki/b', true, storage);
  assert.ok(tabA);
  assert.deepEqual(tabA.completedDocIds, ['wiki/b']);

  // A stale Tab B completes wiki/a; wiki/b must remain.
  const tabB = saveRouteDocCompleted(ROUTE.id, 'wiki/a', true, storage);
  assert.ok(tabB);
  assert.deepEqual([...tabB.completedDocIds].sort(), ['wiki/a', 'wiki/b']);

  // Other routes are untouched.
  assert.deepEqual(loadReadingRouteState(storage)['wiki/_maps/other'], other);

  // A lastDoc update does not rewrite the completion sets.
  const last = saveRouteLastDoc(ROUTE.id, 'wiki/b', storage);
  assert.ok(last);
  assert.deepEqual([...last.completedDocIds].sort(), ['wiki/a', 'wiki/b']);
  assert.deepEqual(last.removedDocIds, []);
});

test('saveRouteDocCompleted tombstones survive unrelated tab saves', () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  };
  saveRouteDocCompleted(ROUTE.id, 'wiki/a', true, storage);
  saveRouteDocCompleted(ROUTE.id, 'wiki/b', true, storage);

  // Tab A unmarks wiki/b.
  const unmarked = saveRouteDocCompleted(ROUTE.id, 'wiki/b', false, storage);
  assert.ok(unmarked);
  assert.deepEqual(unmarked.completedDocIds, ['wiki/a']);
  assert.deepEqual(unmarked.removedDocIds, ['wiki/b']);

  // A stale tab's lastDoc save must not resurrect wiki/b.
  const last = saveRouteLastDoc(ROUTE.id, 'wiki/a', storage);
  assert.ok(last);
  assert.deepEqual(last.completedDocIds, ['wiki/a']);
  assert.deepEqual(last.removedDocIds, ['wiki/b']);

  // An explicit re-completion clears the tombstone.
  const reread = saveRouteDocCompleted(ROUTE.id, 'wiki/b', true, storage);
  assert.ok(reread);
  assert.deepEqual([...reread.completedDocIds].sort(), ['wiki/a', 'wiki/b']);
  assert.deepEqual(reread.removedDocIds, []);
});

test('parseRouteId prefers literal known ids and only then decodes', () => {
  assert.equal(parseRouteId(null), null);
  assert.equal(parseRouteId('wiki%2F_maps%2Fdemo'), 'wiki/_maps/demo');
  assert.equal(parseRouteId('wiki/_maps/demo'), 'wiki/_maps/demo');

  const known = ['wiki/_maps/demo', 'wiki/_maps/100%', 'wiki/_maps/a+b'];
  assert.equal(parseRouteId('wiki/_maps/demo', known), 'wiki/_maps/demo');
  assert.equal(parseRouteId('wiki%2F_maps%2Fdemo', known), 'wiki/_maps/demo');
  assert.equal(parseRouteId('wiki/_maps/100%', known), 'wiki/_maps/100%');
  assert.equal(parseRouteId('wiki/_maps/a+b', known), 'wiki/_maps/a+b');
  assert.equal(parseRouteId('wiki/_maps/unknown', known), 'wiki/_maps/unknown');
});

test('getRoutesForDoc and buildRouteHref use the map document id', () => {
  assert.deepEqual(
    getRoutesForDoc([ROUTE], 'wiki/b').map((route) => route.id),
    [ROUTE.id]
  );
  assert.deepEqual(getRoutesForDoc([ROUTE], 'wiki/outside'), []);
  assert.equal(
    buildRouteHref('wiki/a', ROUTE.id),
    '/doc/wiki/a?route=wiki%2F_maps%2Fdemo'
  );
});

test('KbIndexManager derives an ordered route from a map document', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-route-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'wiki', '_maps'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'wiki', 'a.md'),
      '# A\n\n正文\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'wiki', 'b.md'),
      '# B\n\n正文\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'wiki', '_maps', 'demo.md'),
      `# 演示地图

## 阅读路线

1. [A](../a.md)
2. [缺失](../missing.md)
3. [B](../b.md)
`,
      'utf8'
    );

    const manager = new KbIndexManager(tmpDir, { watchEnabled: false });
    const corpus = manager.getCorpus();
    const route = corpus.routes.find((item) => item.id === 'wiki/_maps/demo');

    assert.ok(route, 'route should be derived from the map');
    assert.equal(route.title, '演示地图');
    assert.deepEqual(
      route.members.map((member) => member.docId),
      ['wiki/a', null, 'wiki/b']
    );
    assert.equal(route.members[1].broken, true);
    assert.equal(route.members[1].title, '缺失');
    manager.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('route derivation ignores ## 阅读路线 outside wiki/_maps', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-route-nonmap-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'wiki'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'spaces'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'wiki', 'a.md'), '# A\n\n正文\n', 'utf8');

    const plan = `# 学习计划

## 阅读路线

1. [A](../wiki/a.md)
`;
    fs.writeFileSync(path.join(tmpDir, 'spaces', 'plan.md'), plan, 'utf8');

    // The parser stays generic; only route derivation is map-scoped.
    assert.equal(extractRouteLinks(plan, 'spaces/plan.md').length, 1);

    const manager = new KbIndexManager(tmpDir, { watchEnabled: false });
    const corpus = manager.getCorpus();
    assert.deepEqual(corpus.routes, []);
    manager.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});