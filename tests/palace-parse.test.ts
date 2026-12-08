import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMarkdownDoc } from '../src/lib/kb/parser';
import {
  buildStudyHref,
  normalizeStudyMode,
  parseStudyMode,
  supportsStudyMode,
} from '../src/lib/kb/study-mode';
import {
  defaultPalaceBlock,
  palaceEntrySummary,
  palaceLayoutLabel,
  parsePalaceView,
  validPalaceBlocks,
} from '../src/lib/kb/palace';
import {
  basePalace,
  fixturePalaceWeakSpot,
  nestedPalaceSample,
  palaceFence,
} from './helpers/palace-fixtures';

function parse(body: string, relPath = 'wiki/demo/palace-note.md') {
  return parseMarkdownDoc(`/tmp/kb/${relPath}`, '/tmp/kb', body, 1733000000000);
}

function noteWith(body: string, title = '宫殿示例'): string {
  return `---\ntitle: ${title}\ndomain: demo\n---\n\n# ${title}\n\n${body}\n`;
}

test('a valid palace fence is parsed into a palace block and unlocks the mode', () => {
  const doc = parse(
    noteWith(`## 总览\n\n正文。\n\n${palaceFence('stack')}\n\n## 结尾\n\n收尾。`)
  );

  assert.equal(doc.palaceBlocks.length, 1);
  assert.equal(doc.palaceBlocks[0].language, 'palace');
  assert.equal(doc.palaceBlocks[0].palace?.title, '示例索引流水线宫殿');
  assert.equal(doc.palaceBlocks[0].errors.length, 0);

  assert.equal(supportsStudyMode(doc, 'palace'), true);
  assert.equal(parseStudyMode('palace'), 'palace');
  assert.equal(normalizeStudyMode(doc, 'palace'), 'palace');
});

test('notes without a palace fence stay on read/outline/mermaid/oral', () => {
  const doc = parse(noteWith('## 只有正文\n\n普通内容。'));

  assert.deepEqual(doc.palaceBlocks, []);
  assert.equal(supportsStudyMode(doc, 'palace'), false);
  assert.equal(normalizeStudyMode(doc, 'palace'), 'read');
});

test('palace-json is accepted as an alias fence language', () => {
  const doc = parse(noteWith(palaceFence('wings', 'palace-json')));
  assert.equal(doc.palaceBlocks.length, 1);
  assert.equal(doc.palaceBlocks[0].language, 'palace-json');
  assert.ok(doc.palaceBlocks[0].palace);
});

test('a broken block becomes a diagnostic without dropping a sibling valid block', () => {
  const body = [
    '## 坏块',
    '',
    '```palace',
    '{ not valid json',
    '```',
    '',
    '## 好块',
    '',
    palaceFence('hub'),
  ].join('\n');
  const doc = parse(noteWith(body));

  assert.equal(doc.palaceBlocks.length, 2);
  assert.equal(doc.palaceBlocks[0].palace, null);
  assert.ok(doc.palaceBlocks[0].errors.length > 0);
  assert.ok(doc.palaceBlocks[1].palace);
  assert.equal(supportsStudyMode(doc, 'palace'), true);

  const valid = validPalaceBlocks(doc.palaceBlocks);
  assert.equal(valid.length, 1);
  assert.equal(defaultPalaceBlock(doc.palaceBlocks)?.palace?.layout, 'hub');
});

test('a palace fence inside a longer outer code sample is not a document palace', () => {
  const doc = parse(noteWith(nestedPalaceSample('wings')));
  assert.deepEqual(doc.palaceBlocks, []);
  assert.equal(supportsStudyMode(doc, 'palace'), false);
});

test('headings inside the palace JSON are not document headings', () => {
  const palace = basePalace('stack') as Record<string, unknown>;
  const rooms = palace.rooms as Array<Record<string, unknown>>;
  rooms[0].points = ['**要点**：常规占位', '## 假标题'];
  const body = ['```palace', JSON.stringify(palace, null, 2), '```'].join('\n');

  const doc = parse(noteWith(body));

  assert.equal(doc.palaceBlocks.length, 1);
  assert.equal(doc.headingGroups.some((group) => group.heading.includes('假标题')), false);
  assert.equal(doc.sections.some((section) => section.heading.includes('假标题')), false);
});

test('several valid blocks keep the first as default and expose all of them', () => {
  const first = basePalace('stack') as Record<string, unknown>;
  first.id = 'demo-first';
  first.title = '第一座宫殿';
  const second = basePalace('wings') as Record<string, unknown>;
  second.id = 'demo-second';
  second.title = '第二座宫殿';
  const body = [
    '```palace',
    JSON.stringify(first, null, 2),
    '```',
    '',
    '```palace',
    JSON.stringify(second, null, 2),
    '```',
  ].join('\n');

  const doc = parse(noteWith(body));
  const valid = validPalaceBlocks(doc.palaceBlocks);

  assert.equal(valid.length, 2);
  assert.equal(defaultPalaceBlock(doc.palaceBlocks)?.palace?.title, '第一座宫殿');
});

test('unknown palace views fall back to explore, and palace hrefs carry the view', () => {
  assert.equal(parsePalaceView('explore'), 'explore');
  assert.equal(parsePalaceView('journey'), 'journey');
  assert.equal(parsePalaceView('quiz'), 'quiz');
  assert.equal(parsePalaceView('bogus'), 'explore');
  assert.equal(parsePalaceView(null), 'explore');

  assert.equal(
    buildStudyHref('wiki/demo/palace-note', 'palace', { view: 'quiz' }),
    '/doc/wiki/demo/palace-note?mode=palace&view=quiz'
  );
  assert.equal(
    buildStudyHref('wiki/demo/palace-note', 'palace'),
    '/doc/wiki/demo/palace-note?mode=palace'
  );
});

test('entry-card summary counts rooms and only active fuzzy palace rooms', () => {
  const palace = basePalace('wings') as Record<string, unknown>;
  const weakSpots = {
    'palace:demo-wings-palace:overview': fixturePalaceWeakSpot(
      'demo-wings-palace',
      'overview'
    ),
    'palace:demo-wings-palace:index': fixturePalaceWeakSpot(
      'demo-wings-palace',
      'index',
      { stuckCount: 2 }
    ),
    'palace:demo-wings-palace:retrieve': fixturePalaceWeakSpot(
      'demo-wings-palace',
      'retrieve',
      { status: 'resolved', resolvedAt: '2026-12-02T00:00:00.000Z' }
    ),
    'palace:other-palace:overview': fixturePalaceWeakSpot('other-palace', 'overview'),
    'h2:示例章节': {
      key: 'h2:示例章节',
      kind: 'h2' as const,
      anchorId: '示例章节',
      titleSnapshot: '示例章节',
      status: 'active' as const,
      stuckCount: 1,
      markedAt: '2026-12-01T00:00:00.000Z',
    },
  };

  const summary = palaceEntrySummary(palace as never, weakSpots);

  assert.equal(summary.title, '示例索引流水线宫殿');
  assert.equal(summary.layout, 'wings');
  assert.equal(summary.layoutLabel, '双翼');
  assert.equal(summary.roomCount, 6);
  assert.equal(summary.activeFuzzyCount, 2);
  assert.equal(palaceLayoutLabel('stack'), '多层剖面');
  assert.equal(palaceLayoutLabel('hub'), '围合庭院');
  assert.equal(palaceLayoutLabel('pipeline'), '流水线');
});

test('entry-card summary is zero without a review record or weakSpots field', () => {
  const palace = basePalace('stack') as Record<string, unknown>;
  assert.equal(palaceEntrySummary(palace as never, undefined).activeFuzzyCount, 0);
  assert.equal(palaceEntrySummary(palace as never, {}).activeFuzzyCount, 0);
});