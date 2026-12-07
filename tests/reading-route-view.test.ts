import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRouteView } from '../src/lib/kb/reading-route';
import type { ReadingRouteProgress } from '../src/lib/kb/reading-route';
import type { KbRoute } from '../src/lib/kb/types';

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
    {
      docId: 'wiki/c',
      title: 'C',
      rawTarget: '../c.md',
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

test('buildRouteView numbers openable members and leaves broken placeholders unnumbered', () => {
  const view = buildRouteView(ROUTE, progress());

  assert.deepEqual(
    view.members.map((member) => member.number),
    [1, null, 2, 3]
  );
  assert.equal(view.total, 3);
  assert.equal(view.completed, 0);
  assert.equal(view.ratio, 0);
  assert.equal(view.index, -1);
  assert.equal(view.position, 0);
  assert.equal(view.prev, null);
  assert.equal(view.next, null);
  assert.deepEqual(
    view.members.map((member) => member.done),
    [false, false, false, false]
  );
  assert.deepEqual(
    view.members.map((member) => member.current),
    [false, false, false, false]
  );
});

test('buildRouteView resolves position, neighbours and completion flags from the view', () => {
  const view = buildRouteView(
    ROUTE,
    progress({ completedDocIds: ['wiki/a', 'wiki/c'] }),
    'wiki/b'
  );

  assert.equal(view.index, 1);
  assert.equal(view.position, 2);
  assert.equal(view.completed, 2);
  assert.equal(view.ratio, 2 / 3);
  assert.deepEqual(view.prev, { docId: 'wiki/a', title: 'A' });
  assert.deepEqual(view.next, { docId: 'wiki/c', title: 'C' });
  assert.deepEqual(
    view.members.map((member) => member.done),
    [true, false, false, true]
  );
  assert.deepEqual(
    view.members.map((member) => member.current),
    [false, false, true, false]
  );
  assert.equal(view.routeId, ROUTE.id);
  assert.equal(view.mapDocId, ROUTE.mapDocId);
  assert.equal(view.title, ROUTE.title);
});

test('buildRouteView handles the first and last member without crossing the ends', () => {
  const first = buildRouteView(ROUTE, progress(), 'wiki/a');
  assert.equal(first.position, 1);
  assert.equal(first.prev, null);
  assert.deepEqual(first.next, { docId: 'wiki/b', title: 'B' });

  const last = buildRouteView(ROUTE, progress(), 'wiki/c');
  assert.equal(last.position, 3);
  assert.deepEqual(last.prev, { docId: 'wiki/b', title: 'B' });
  assert.equal(last.next, null);
});

test('buildRouteView treats an unknown or absent current doc as off-route', () => {
  for (const current of ['wiki/missing', undefined, null]) {
    const view = buildRouteView(ROUTE, progress(), current);
    assert.equal(view.index, -1);
    assert.equal(view.position, 0);
    assert.equal(view.prev, null);
    assert.equal(view.next, null);
  }
});

test('buildRouteView ignores completed ids that are not openable members', () => {
  const view = buildRouteView(
    ROUTE,
    progress({ completedDocIds: ['wiki/a', 'wiki/missing', 'wiki/elsewhere'] }),
    'wiki/a'
  );

  assert.equal(view.completed, 1);
  assert.deepEqual(
    view.members.map((member) => member.done),
    [true, false, false, false]
  );
});

test('buildRouteView preserves member metadata and handles an empty route', () => {
  const view = buildRouteView(ROUTE, progress());
  assert.equal(view.members[0].rawTarget, '../a.md');
  assert.equal(view.members[0].layer, 'wiki');
  assert.equal(view.members[1].broken, true);
  assert.equal(view.members[1].number, null);

  const empty = buildRouteView(
    { id: 'wiki/_maps/empty', mapDocId: 'wiki/_maps/empty', title: '空路线', members: [] },
    progress(),
    'wiki/a'
  );
  assert.deepEqual(empty.members, []);
  assert.equal(empty.total, 0);
  assert.equal(empty.completed, 0);
  assert.equal(empty.ratio, 0);
  assert.equal(empty.index, -1);
  assert.equal(empty.position, 0);
  assert.equal(empty.prev, null);
  assert.equal(empty.next, null);
});
