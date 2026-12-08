import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildPalaceHall,
  buildPalaceTargetStates,
  palaceRoomBadge,
} from '../src/lib/kb/palace-domain';
import type { DocPalaceEntry, WeakSpotRecord } from '../src/lib/kb/types';
import { fixturePalaceWeakSpot } from './helpers/palace-fixtures';

/**
 * 大厅夹具：一个示例领域总图 + 三篇单篇宫殿，全部使用通用占位内容。
 * 领域总图：2 个解析成功目标（1 篇已学、1 篇到期）/ 1 个断链。
 */
function mapEntry(): DocPalaceEntry {
  return {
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
          { id: 'overview', docRef: '../demo/child-a.md', docRefTargetId: 'wiki/demo/child-a' },
          { id: 'ingest', docRef: '../demo/child-b.md', docRefTargetId: 'wiki/demo/child-b' },
          { id: 'index', docRef: '../demo/ghost.md', docRefTargetId: null },
        ],
      },
    ],
  };
}

function singleEntry(
  docId: string,
  title: string,
  domain: string,
  palaceId: string,
  extraPalaces: DocPalaceEntry['palaces'] = []
): DocPalaceEntry {
  return {
    docId,
    relPath: `${docId}.md`,
    title,
    domain,
    status: 'evergreen',
    palaces: [
      {
        id: palaceId,
        title: `${title}的记忆宫殿`,
        rooms: [
          { id: 'overview', docRef: null, docRefTargetId: null },
          { id: 'index', docRef: null, docRefTargetId: null },
          { id: 'eval', docRef: null, docRefTargetId: null },
        ],
      },
      ...extraPalaces,
    ],
  };
}

function fixtureEntries(): DocPalaceEntry[] {
  return [
    mapEntry(),
    singleEntry('wiki/demo/note-fuzzy', '有模糊房间的笔记', 'demo', 'fuzzy-palace'),
    singleEntry('wiki/demo/note-due', '待到期笔记', 'demo', 'due-palace'),
    singleEntry('wiki/other/note-clean', '干净笔记', 'other', 'clean-palace'),
  ];
}

function fixtureStates(entries: DocPalaceEntry[]) {
  const fuzzySpot = fixturePalaceWeakSpot('fuzzy-palace', 'overview');
  const weakSpots: Record<string, WeakSpotRecord> = { [fuzzySpot.key]: fuzzySpot };
  return buildPalaceTargetStates({
    docs: [
      { id: 'wiki/_maps/demo-map' },
      { id: 'wiki/demo/child-a' },
      { id: 'wiki/demo/child-b' },
      ...entries.map((entry) => ({ id: entry.docId })),
    ],
    entries,
    dueIds: ['wiki/demo/child-b', 'wiki/demo/note-due'],
    learningState: {
      docs: { 'wiki/demo/child-a': { status: 'learned' } },
    },
    reviewState: {
      docs: {
        'wiki/demo/note-fuzzy': { weakSpots },
      },
    },
  });
}

function noteIds(view: ReturnType<typeof buildPalaceHall>): string[] {
  return view.singleGroups
    .flatMap((group) => group.notes.map((note) => note.docId))
    .sort();
}

function hall(filter: 'all' | 'fuzzy' | 'due' = 'all') {
  const entries = fixtureEntries();
  return buildPalaceHall({
    entries,
    states: fixtureStates(entries),
    reviewDocs: {
      'wiki/demo/note-fuzzy': {
        weakSpots: {
          [fixturePalaceWeakSpot('fuzzy-palace', 'overview').key]:
            fixturePalaceWeakSpot('fuzzy-palace', 'overview'),
        },
      },
    },
    filter,
  });
}

test('the hall splits domain palaces from single-note palaces and links each kind to its mode', () => {
  const view = hall();
  assert.equal(view.empty, false);
  assert.deepEqual(
    view.domains.map((card) => card.docId),
    ['wiki/_maps/demo-map']
  );
  assert.deepEqual(
    view.singleGroups.map((group) => group.domain),
    ['demo', 'other']
  );
  assert.deepEqual(noteIds(view), [
    'wiki/demo/note-due',
    'wiki/demo/note-fuzzy',
    'wiki/other/note-clean',
  ]);

  const domain = view.domains[0];
  assert.equal(domain.href, '/doc/wiki/_maps/demo-map?mode=palace&view=explore');
  assert.deepEqual(domain.totals, {
    resolved: 2,
    learned: 1,
    skipped: 0,
    due: 1,
    weakCount: 0,
    broken: 1,
  });

  const fuzzyNote = view.singleGroups
    .flatMap((group) => group.notes)
    .find((note) => note.docId === 'wiki/demo/note-fuzzy');
  assert.ok(fuzzyNote);
  assert.equal(fuzzyNote.href, '/doc/wiki/demo/note-fuzzy?mode=palace&view=quiz');
});

test('fuzzy and due filters follow the single-note definitions', () => {
  assert.deepEqual(noteIds(hall('fuzzy')), ['wiki/demo/note-fuzzy']);
  assert.deepEqual(noteIds(hall('due')), [
    'wiki/demo/note-due',
    'wiki/demo/note-fuzzy',
  ]);
  const all = hall('all');
  assert.deepEqual(all.counts, {
    domains: 1,
    singles: 3,
    allSingles: 3,
    fuzzySingles: 1,
    dueSingles: 2,
  });
});

test('a note with several valid palaces appears once and uses the selected palace', () => {
  const secondPalace: DocPalaceEntry['palaces'][number] = {
    id: 'second-palace',
    title: '第二座单体宫殿',
    rooms: [{ id: 'only', docRef: '../demo/child-a.md', docRefTargetId: 'wiki/demo/child-a' }],
  };
  const entries = [
    singleEntry('wiki/demo/note-multi', '多宫殿笔记', 'demo', 'first-palace', [secondPalace]),
  ];
  const view = buildPalaceHall({
    entries,
    states: buildPalaceTargetStates({ entries, dueIds: [] }),
    filter: 'all',
  });
  assert.equal(view.domains.length, 0);
  assert.equal(view.singleGroups.length, 1);
  assert.equal(view.singleGroups[0].notes.length, 1);
  assert.equal(view.singleGroups[0].notes[0].palaceId, 'first-palace');
});

test('an empty hall explains itself instead of erroring', () => {
  const view = buildPalaceHall({ entries: [], states: {}, filter: 'all' });
  assert.equal(view.empty, true);
  assert.deepEqual(view.domains, []);
  assert.deepEqual(view.singleGroups, []);
});

test('old review records without palace-room weak spots render zero fuzzy rooms', () => {
  const entries = [singleEntry('wiki/demo/note-old', '旧记录笔记', 'demo', 'old-palace')];
  const view = buildPalaceHall({
    entries,
    states: buildPalaceTargetStates({
      entries,
      docs: [{ id: 'wiki/demo/note-old' }],
      dueIds: [],
      reviewState: { docs: { 'wiki/demo/note-old': {} } },
    }),
    reviewDocs: { 'wiki/demo/note-old': {} },
    filter: 'fuzzy',
  });
  assert.equal(view.singleGroups.length, 0);
  assert.equal(view.counts.fuzzySingles, 0);
});

test('the glossary names palace rooms as a kind of 卡壳弱点', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const glossary = fs.readFileSync(path.join(repoRoot, 'GLOSSARY.md'), 'utf8');
  const start = glossary.indexOf('**卡壳弱点**');
  assert.ok(start >= 0, 'GLOSSARY.md 缺少卡壳弱点条目');
  const entry = glossary.slice(start, start + 300);
  assert.match(entry, /H2/);
  assert.match(entry, /Mermaid/);
  assert.match(entry, /宫殿房间/);
});
test('archived targets are skipped and stay out of the learned denominator', () => {
  const entry: DocPalaceEntry = {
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
            id: 'learned-room',
            docRef: '../demo/learned.md',
            docRefTargetId: 'wiki/demo/learned',
          },
          {
            id: 'archived-room',
            docRef: '../demo/archived.md',
            docRefTargetId: 'wiki/demo/archived',
          },
        ],
      },
    ],
  };
  const states = buildPalaceTargetStates({
    entries: [entry],
    docs: [{ id: 'wiki/demo/learned' }, { id: 'wiki/demo/archived' }],
    dueIds: [],
    learningState: {
      docs: {
        'wiki/demo/learned': { status: 'learned' },
        'wiki/demo/archived': { status: 'archived' },
      },
    },
    reviewState: null,
  });

  const view = buildPalaceHall({ entries: [entry], states, filter: 'all' });
  assert.deepEqual(view.domains[0].totals, {
    resolved: 1,
    learned: 1,
    skipped: 1,
    due: 0,
    weakCount: 0,
    broken: 0,
  });
  // 房间徽标仍显示「跳过」，只是不再进已学分母。
  const badge = palaceRoomBadge(
    'demo-map-palace',
    { id: 'archived-room', docRef: '../demo/archived.md' },
    entry,
    states
  );
  assert.ok(badge);
  assert.equal(badge.learningLabel, '跳过');
});

test('fuzzy filter counts active palace rooms across every palace on the note', () => {
  const secondPalace: DocPalaceEntry['palaces'][number] = {
    id: 'second-palace',
    title: '第二座单体宫殿',
    rooms: [{ id: 'only', docRef: null, docRefTargetId: null }],
  };
  const entries = [
    singleEntry('wiki/demo/note-multi', '多宫殿笔记', 'demo', 'first-palace', [secondPalace]),
  ];
  const spot = fixturePalaceWeakSpot('second-palace', 'only');
  const reviewDocs = {
    'wiki/demo/note-multi': { weakSpots: { [spot.key]: spot } },
  };
  const states = buildPalaceTargetStates({
    entries,
    docs: [{ id: 'wiki/demo/note-multi' }],
    dueIds: [],
    reviewState: { docs: reviewDocs },
  });

  const view = buildPalaceHall({ entries, states, reviewDocs, filter: 'fuzzy' });
  assert.equal(view.counts.fuzzySingles, 1);
  assert.equal(view.singleGroups.length, 1);
  assert.equal(view.singleGroups[0].notes.length, 1);
  assert.equal(view.singleGroups[0].notes[0].fuzzyRoomCount, 1);
});
