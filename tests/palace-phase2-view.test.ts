import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PALACE_ROOM_STATUS_LABELS,
  buildPalaceDrillHref,
  buildPalaceReturnHref,
  buildPalaceTargetStates,
  palaceDomainTotals,
  palaceRoomBadge,
  parsePalaceBreadcrumb,
  parsePalaceId,
} from '../src/lib/kb/palace-domain';
import type {
  DocPalaceEntry,
  PalaceRoom,
  WeakSpotRecord,
} from '../src/lib/kb/types';
import { fixturePalaceWeakSpot } from './helpers/palace-fixtures';

/** 通用占位：示例领域总图 + 一篇子笔记。 */
const ENTRY: DocPalaceEntry = {
  docId: 'wiki/_maps/demo-map',
  relPath: 'wiki/_maps/demo-map.md',
  title: '示例领域总图',
  domain: 'demo',
  status: 'evergreen',
  palaces: [
    {
      id: 'demo-map-palace',
      title: '示例领域宫殿',
      rooms: [
        {
          id: 'overview',
          docRef: '../demo/child.md',
          docRefTargetId: 'wiki/demo/child',
        },
        { id: 'ingest', docRef: '../demo/ghost.md', docRefTargetId: null },
        { id: 'index', docRef: null, docRefTargetId: null },
      ],
    },
  ],
};

function room(id: string, docRef?: string): Pick<PalaceRoom, 'id' | 'docRef'> {
  return { id, docRef };
}

type StatesInput = Parameters<typeof buildPalaceTargetStates>[0];

function statesFor(overrides: Partial<StatesInput> = {}) {
  return buildPalaceTargetStates({
    docs: [{ id: 'wiki/_maps/demo-map' }, { id: 'wiki/demo/child' }],
    entries: [ENTRY],
    dueIds: [],
    learningState: null,
    reviewState: null,
    ...overrides,
  });
}

test('a room without docRef has no badge, so Phase 1 rooms stay unchanged', () => {
  const states = statesFor({});
  assert.equal(palaceRoomBadge('demo-map-palace', room('index'), ENTRY, states), null);
  assert.equal(palaceRoomBadge('demo-map-palace', { id: 'index' }, ENTRY, states), null);
});

test('a broken docRef shows a broken badge and offers neither reading nor drill-in', () => {
  const badge = palaceRoomBadge('demo-map-palace', room('ingest', '../demo/ghost.md'), ENTRY, statesFor({}));
  assert.ok(badge);
  assert.equal(badge.kind, 'broken');
  assert.equal(badge.targetId, null);
  assert.equal(badge.rawTarget, '../demo/ghost.md');
  assert.equal(badge.canRead, false);
  assert.equal(badge.canDrill, false);
  assert.equal(badge.weakCount, 0);
});

test('resolved room badges follow learning status, archived is skipped, and missing records stay calm', () => {
  const labels: Array<[string, string]> = [
    ['not_started', '未学'],
    ['in_progress', '在学'],
    ['learned', '已学'],
    ['archived', '跳过'],
  ];
  for (const [learning, label] of labels) {
    const states = statesFor({
      learningState: {
        docs: { 'wiki/demo/child': { status: learning as never } },
      },
    });
    const badge = palaceRoomBadge('demo-map-palace', room('overview', '../demo/child.md'), ENTRY, states);
    assert.ok(badge);
    assert.equal(badge.kind, 'resolved');
    assert.equal(badge.learning, learning);
    assert.equal(badge.learningLabel, label);
    assert.equal(badge.canRead, true);
    assert.equal(badge.due, false);
    assert.equal(badge.weakCount, 0);
  }

  assert.deepEqual(PALACE_ROOM_STATUS_LABELS, {
    not_started: '未学',
    in_progress: '在学',
    learned: '已学',
    archived: '跳过',
  });

  // 没有任何学习记录的旧数据：按未学，不报错。
  const missing = palaceRoomBadge(
    'demo-map-palace',
    room('overview', '../demo/child.md'),
    ENTRY,
    statesFor({})
  );
  assert.ok(missing);
  assert.equal(missing.learningLabel, '未学');
  assert.equal(missing.due, false);
  assert.equal(missing.weakCount, 0);
});

test('due and every-kind active weak spots come from the target review record', () => {
  const weakSpots: Record<string, WeakSpotRecord> = {
    'h2:总览': {
      key: 'h2:总览',
      kind: 'h2',
      anchorId: '总览',
      titleSnapshot: '总览',
      status: 'active',
      stuckCount: 1,
      markedAt: '2026-12-01T00:00:00.000Z',
    },
    'mermaid:总览:0': {
      key: 'mermaid:总览:0',
      kind: 'mermaid',
      anchorId: '总览',
      titleSnapshot: '总览',
      status: 'active',
      stuckCount: 2,
      markedAt: '2026-12-01T00:00:00.000Z',
    },
    'palace:child-palace:overview': fixturePalaceWeakSpot('child-palace', 'overview'),
    'palace:child-palace:index': fixturePalaceWeakSpot('child-palace', 'index', {
      status: 'resolved',
    }),
  };
  const states = statesFor({
    dueIds: ['wiki/demo/child'],
    reviewState: { docs: { 'wiki/demo/child': { weakSpots } } },
  });

  const badge = palaceRoomBadge('demo-map-palace', room('overview', '../demo/child.md'), ENTRY, states);
  assert.ok(badge);
  assert.equal(badge.due, true);
  // 章节、图块、宫殿房间都算；已消红的不算。
  assert.equal(badge.weakCount, 3);
});

test('drill-in is offered only when the target itself has a valid palace', () => {
  const withoutPalace = palaceRoomBadge(
    'demo-map-palace',
    room('overview', '../demo/child.md'),
    ENTRY,
    statesFor({})
  );
  assert.ok(withoutPalace);
  assert.equal(withoutPalace.canRead, true);
  assert.equal(withoutPalace.canDrill, false);

  const targetEntry: DocPalaceEntry = {
    ...ENTRY,
    docId: 'wiki/demo/child',
    relPath: 'wiki/demo/child.md',
    title: '示例子笔记',
    palaces: [{ id: 'child-palace', title: '子文档宫殿', rooms: [] }],
  };
  const stateWithTarget = buildPalaceTargetStates({
    docs: [{ id: 'wiki/_maps/demo-map' }, { id: 'wiki/demo/child' }],
    entries: [ENTRY, targetEntry],
    dueIds: [],
    learningState: null,
    reviewState: null,
  });
  const drillable = palaceRoomBadge(
    'demo-map-palace',
    room('overview', '../demo/child.md'),
    ENTRY,
    stateWithTarget
  );
  assert.ok(drillable);
  assert.equal(drillable.canDrill, true);
});

test('domain totals count resolved targets only and exclude broken refs from the denominator', () => {
  const states = statesFor({
    dueIds: ['wiki/demo/child'],
    learningState: {
      docs: { 'wiki/demo/child': { status: 'learned' } },
    },
    reviewState: {
      docs: {
        'wiki/demo/child': {
          weakSpots: {
            'h2:总览': {
              key: 'h2:总览',
              kind: 'h2',
              anchorId: '总览',
              titleSnapshot: '总览',
              status: 'active',
              stuckCount: 1,
              markedAt: '2026-12-01T00:00:00.000Z',
            },
          } as Record<string, WeakSpotRecord>,
        },
      },
    },
  });

  const totals = palaceDomainTotals(ENTRY.palaces[0], states);
  assert.deepEqual(totals, {
    resolved: 1,
    learned: 1,
    skipped: 0,
    due: 1,
    weakCount: 1,
    broken: 1,
  });
});

test('drill href and return href round-trip the domain palace and its view', () => {
  const breadcrumb = parsePalaceBreadcrumb(
    new URLSearchParams(
      buildPalaceDrillHref('wiki/demo/child', {
        docId: 'wiki/_maps/demo-map',
        view: 'journey',
        palaceId: 'demo-map-palace',
      }).split('?')[1]
    )
  );
  assert.deepEqual(breadcrumb, {
    fromDocId: 'wiki/_maps/demo-map',
    fromView: 'journey',
    fromPalaceId: 'demo-map-palace',
  });

  const href = buildPalaceReturnHref(breadcrumb!);
  assert.equal(href, '/doc/wiki/_maps/demo-map?mode=palace&view=journey&palace=demo-map-palace');

  const returnParams = new URLSearchParams(href.split('?')[1]);
  assert.equal(returnParams.get('mode'), 'palace');
  assert.equal(returnParams.get('view'), 'journey');
  assert.equal(parsePalaceId(returnParams.get('palace')), 'demo-map-palace');
  assert.equal(parsePalaceId('  '), null);
});

test('a drill href opens the target palace and carries a browser-readable breadcrumb', () => {
  const href = buildPalaceDrillHref('wiki/demo/child', {
    docId: 'wiki/_maps/demo-map',
    view: 'explore',
    palaceId: 'demo-map-palace',
  });
  const params = new URLSearchParams(href.split('?')[1]);
  assert.equal(params.get('mode'), 'palace');
  assert.equal(params.get('view'), 'explore');
  assert.equal(params.get('from'), 'wiki/_maps/demo-map');
  assert.equal(params.get('fromView'), 'explore');
  assert.equal(params.get('fromPalace'), 'demo-map-palace');
});