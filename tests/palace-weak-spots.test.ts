import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseMarkdownDoc } from '../src/lib/kb/parser';
import { ReviewStore } from '../src/lib/kb/review-store';
import {
  buildWeakSpotSummary,
  reconcilePalaceWeakSpots,
  reconcileWeakSpots,
} from '../src/lib/kb/weak-spots';
import {
  findPalaceRoomByWeakSpotKey,
  palaceRoomWeakSpotInput,
  selectQuizRoomIds,
  suggestPalaceGrade,
} from '../src/lib/kb/palace';
import type { KbDocDetail, Palace, WeakSpotRecord } from '../src/lib/kb/types';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';
import {
  basePalace,
  fixturePalaceWeakSpot,
  palaceFence,
} from './helpers/palace-fixtures';

const MARKDOWN = [
  '---',
  'title: 宫殿示例',
  'domain: demo',
  '---',
  '',
  '# 宫殿示例',
  '',
  '## 总览',
  '',
  '正文。',
  '',
  palaceFence('stack'),
].join('\n');

function palaceDoc(): KbDocDetail {
  return parseMarkdownDoc(
    '/tmp/kb/wiki/demo/palace-note.md',
    '/tmp/kb',
    MARKDOWN,
    1733000000000
  );
}

function palace(): Palace {
  return basePalace('stack') as unknown as Palace;
}

test('reconcilePalaceWeakSpots matches active palace rooms and reports removed ones as drift', () => {
  const doc = palaceDoc();
  const weakSpots: Record<string, WeakSpotRecord> = {
    'palace:demo-stack-palace:overview': fixturePalaceWeakSpot('demo-stack-palace', 'overview'),
    'palace:demo-stack-palace:index': fixturePalaceWeakSpot('demo-stack-palace', 'index'),
    'palace:demo-stack-palace:ghost': fixturePalaceWeakSpot('demo-stack-palace', 'ghost'),
    'palace:other-palace:overview': fixturePalaceWeakSpot('other-palace', 'overview'),
    'h2:总览': {
      key: 'h2:总览',
      kind: 'h2',
      anchorId: '总览',
      titleSnapshot: '总览',
      status: 'active',
      stuckCount: 1,
      markedAt: '2026-12-01T00:00:00.000Z',
    },
  };

  const result = reconcilePalaceWeakSpots(doc.palaceBlocks, weakSpots);

  assert.deepEqual(
    result.matched.map((item) => item.key).sort(),
    ['palace:demo-stack-palace:index', 'palace:demo-stack-palace:overview']
  );
  assert.deepEqual(
    result.drifted.map((item) => item.key).sort(),
    ['palace:demo-stack-palace:ghost', 'palace:other-palace:overview']
  );

  // 宫殿弱点不会被写入 H2/Mermaid 的对账结果里，原有卡壳仍然独立。
  const heading = reconcileWeakSpots(doc.headingGroups, doc.mermaidBlocks, weakSpots);
  assert.equal(heading.matched.some((item) => item.kind === 'palace-room'), false);
  assert.equal(heading.drifted.some((item) => item.kind === 'palace-room'), false);
  assert.equal(heading.matched.some((item) => item.kind === 'h2'), true);
});

test('renaming a room keeps its weak spot; a changed point list is tolerated', () => {
  const doc = palaceDoc();
  const record = fixturePalaceWeakSpot('demo-stack-palace', 'overview', {
    titleSnapshot: '旧门厅 · 旧概念',
    fingerprint: 'deadbeef',
  });
  const palaceValue = basePalace('stack') as Record<string, unknown>;
  const rooms = palaceValue.rooms as Array<Record<string, unknown>>;
  rooms[0].locusName = '新门厅';
  rooms[0].techTitle = '新概念';
  rooms[0].points = ['**改过的要点**：新内容'];
  const changed = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/palace-note.md',
    '/tmp/kb',
    [`# 宫殿示例`, '', '## 总览', '', palaceFenceWith(palaceValue)].join('\n'),
    1733000000000
  );

  const result = reconcilePalaceWeakSpots(changed.palaceBlocks, { [record.key]: record });
  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].key, record.key);
  assert.equal(result.drifted.length, 0);
  assert.equal(doc.palaceBlocks.length, 1);
});

function palaceFenceWith(value: Record<string, unknown>): string {
  return ['```palace', JSON.stringify(value, null, 2), '```'].join('\n');
}

test('old review records without weakSpots render zero fuzzy rooms without errors', () => {
  const doc = palaceDoc();
  assert.deepEqual(reconcilePalaceWeakSpots(doc.palaceBlocks, undefined), {
    matched: [],
    drifted: [],
  });
  assert.deepEqual(reconcilePalaceWeakSpots(doc.palaceBlocks, {}), {
    matched: [],
    drifted: [],
  });
  assert.equal(selectQuizRoomIds(palace(), undefined, true).length, 0);

  const root = makeTempKb('palace-old-review-', {
    'wiki/demo/note.md': MARKDOWN,
  });
  try {
    const kbDir = path.join(root, '.kb');
    fs.mkdirSync(kbDir, { recursive: true });
    fs.writeFileSync(
      path.join(kbDir, 'review-state.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-12-01T00:00:00.000Z',
        docs: {
          'wiki/demo/note': {
            docId: 'wiki/demo/note',
            mastery: 'untested',
            dueDate: '2026-12-01',
            dueAt: '2026-12-01T00:00:00.000Z',
            reviewCount: 0,
            streak: 0,
            fsrsCard: {},
            logs: [],
          },
        },
      }),
      'utf8'
    );
    const store = new ReviewStore(root);
    const record = store.loadState().docs['wiki/demo/note'];
    assert.equal(record.weakSpots, undefined);
    assert.equal(selectQuizRoomIds(palace(), record.weakSpots, true).length, 0);
  } finally {
    removeTempKb(root);
  }
});

test('ReviewStore persists palace-room marks, increments stuck counts, and resolves them', () => {
  const root = makeTempKb('palace-review-', {});
  try {
    const store = new ReviewStore(root);

    // 打开宫殿本身不创建复习记录。
    assert.equal(store.loadState().docs['wiki/demo/note'], undefined);

    const input = palaceRoomWeakSpotInput(palace(), palace().rooms[0], true);
    store.markWeakSpot('wiki/demo/note', input, new Date('2026-12-01T08:00:00.000Z'));

    let record = store.loadState().docs['wiki/demo/note'];
    let spot = record.weakSpots?.[input.key];
    assert.ok(spot);
    assert.equal(spot.kind, 'palace-room');
    assert.equal(spot.status, 'active');
    assert.equal(spot.stuckCount, 1);
    assert.equal(record.reviewCount, 0);
    assert.deepEqual(store.getDueDocIds(['wiki/demo/note'], store.loadState()), []);

    store.markWeakSpot('wiki/demo/note', input, new Date('2026-12-01T09:00:00.000Z'));
    record = store.loadState().docs['wiki/demo/note'];
    spot = record.weakSpots?.[input.key];
    assert.equal(spot?.stuckCount, 2);

    store.resolveWeakSpot('wiki/demo/note', input.key, 'manual');
    record = store.loadState().docs['wiki/demo/note'];
    assert.equal(record.weakSpots?.[input.key].status, 'resolved');
    assert.equal(selectQuizRoomIds(palace(), record.weakSpots, true).length, 0);
  } finally {
    removeTempKb(root);
  }
});

test('weak-spot summary counts palace rooms without reporting them as drift', () => {
  const doc = palaceDoc();
  const palaceSpot = fixturePalaceWeakSpot('demo-stack-palace', 'overview');
  const summary = buildWeakSpotSummary(
    [doc],
    {
      [doc.id]: {
        weakSpots: {
          [palaceSpot.key]: palaceSpot,
          'h2:总览': {
            key: 'h2:总览',
            kind: 'h2',
            anchorId: '总览',
            titleSnapshot: '总览',
            status: 'active',
            stuckCount: 1,
            markedAt: '2026-12-01T00:00:00.000Z',
          },
        },
      },
    }
  );

  assert.equal(summary.spots.length, 2);
  assert.ok(summary.spots.some((spot) => spot.kind === 'palace-room'));
  assert.equal(summary.driftedCount, 0);
  assert.equal(summary.docCount, 1);

  const empty = buildWeakSpotSummary([doc], { [doc.id]: {} });
  assert.equal(empty.activeCount, 0);
  assert.equal(empty.driftedCount, 0);
});

test('selectQuizRoomIds only drills active palace rooms, in palace order', () => {
  const palaceValue = palace();
  const weakSpots: Record<string, WeakSpotRecord> = {
    'palace:demo-stack-palace:index': fixturePalaceWeakSpot('demo-stack-palace', 'index'),
    'palace:demo-stack-palace:overview': fixturePalaceWeakSpot('demo-stack-palace', 'overview'),
    'palace:demo-stack-palace:retrieve': fixturePalaceWeakSpot('demo-stack-palace', 'retrieve', {
      status: 'resolved',
    }),
    'palace:other:index': fixturePalaceWeakSpot('other', 'index'),
  };

  assert.deepEqual(selectQuizRoomIds(palaceValue, weakSpots, true), ['overview', 'index']);
  assert.equal(selectQuizRoomIds(palaceValue, weakSpots, false).length, palaceValue.rooms.length);
});

test('suggested palace grade follows the clean / fuzzy ratio', () => {
  assert.equal(suggestPalaceGrade(0, 0), 'good');
  assert.equal(suggestPalaceGrade(4, 0), 'easy');
  assert.equal(suggestPalaceGrade(3, 1), 'good');
  assert.equal(suggestPalaceGrade(1, 1), 'hard');
  assert.equal(suggestPalaceGrade(1, 3), 'again');
  assert.equal(suggestPalaceGrade(0, 3), 'again');
});

test('palace room weak-spot input and lookup share one key implementation', () => {
  const palaceValue = palace();
  const room = palaceValue.rooms[0];
  const input = palaceRoomWeakSpotInput(palaceValue, room, true);

  assert.equal(input.key, 'palace:demo-stack-palace:overview');
  assert.equal(input.anchorId, input.key);
  assert.equal(input.kind, 'palace-room');
  assert.equal(input.titleSnapshot, '门厅总览台 · 核心架构权衡');
  assert.match(input.fingerprint ?? '', /^[0-9a-f]{8}$/);
  assert.equal(input.incrementActive, true);

  const found = findPalaceRoomByWeakSpotKey(palaceDoc().palaceBlocks, input.key);
  assert.equal(found?.room.id, 'overview');
  assert.equal(found?.palace.id, 'demo-stack-palace');
});