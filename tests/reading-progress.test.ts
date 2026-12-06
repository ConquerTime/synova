import assert from 'node:assert/strict';
import test from 'node:test';
import type { Root } from 'hast';
import { headingId, rehypeHeadingIds, slugifyHeading } from '../src/lib/kb/heading-anchors';
import {
  buildReadingProgress,
  computeRestoreScrollTop,
} from '../src/lib/kb/reading-progress';
import type {
  ReadingProgress,
  ScrollSnapshot,
} from '../src/lib/kb/reading-progress';

const SNAPSHOT: ScrollSnapshot = {
  headings: [
    { index: 0, text: '甲', occurrence: 0, slug: '甲', top: 0 },
    { index: 1, text: '乙', occurrence: 0, slug: '乙', top: 500 },
    { index: 2, text: '丙', occurrence: 0, slug: '丙', top: 1200 },
  ],
  scrollTop: 600,
  viewportHeight: 500,
  scrollHeight: 2000,
};

function progress(overrides: Partial<ReadingProgress>): ReadingProgress {
  return {
    headingSlug: null,
    headingText: null,
    headingOccurrence: null,
    headingIndex: null,
    offsetRatio: 0,
    docRatio: 0,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('slugifyHeading keeps CJK letters and drops punctuation', () => {
  assert.equal(slugifyHeading('一、为什么需要记忆系统？'), '一为什么需要记忆系统');
  assert.equal(slugifyHeading('A B  C'), 'a-b-c');
  assert.equal(slugifyHeading('？？'), 'section');
});

test('headingId appends an occurrence suffix for duplicate headings', () => {
  assert.equal(headingId('总结', 0), '总结');
  assert.equal(headingId('总结', 1), '总结-1');
});

test('rehypeHeadingIds assigns deterministic ids and dedupes duplicates', () => {
  const tree = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'h2',
        properties: {},
        children: [{ type: 'text', value: '总结' }],
      },
      {
        type: 'element',
        tagName: 'h3',
        properties: {},
        children: [{ type: 'text', value: '总结' }],
      },
      {
        type: 'element',
        tagName: 'h2',
        properties: {},
        children: [{ type: 'text', value: '背景' }],
      },
    ],
  } as unknown as Root;

  rehypeHeadingIds()(tree);

  const ids = (tree.children as Array<{ properties?: { id?: string } }>).map(
    (child) => child.properties?.id
  );
  assert.deepEqual(ids, ['总结', '总结-1', '背景']);
});

test('buildReadingProgress captures the current heading and intra-section offset', () => {
  const result = buildReadingProgress(
    SNAPSHOT,
    new Date('2026-01-01T00:00:00.000Z')
  );

  assert.ok(result);
  assert.equal(result.headingSlug, '乙');
  assert.equal(result.headingText, '乙');
  assert.equal(result.headingIndex, 1);
  assert.equal(result.docRatio, 0.4);
  assert.ok(Math.abs(result.offsetRatio - 100 / 700) < 1e-9);
});

test('buildReadingProgress returns null for a document that cannot scroll', () => {
  const result = buildReadingProgress({
    ...SNAPSHOT,
    scrollHeight: 500,
  });
  assert.equal(result, null);
});

test('buildReadingProgress falls back to docRatio before the first heading', () => {
  const result = buildReadingProgress({
    headings: [{ index: 0, text: '甲', occurrence: 0, slug: '甲', top: 100 }],
    scrollTop: 20,
    viewportHeight: 500,
    scrollHeight: 700,
  });

  assert.ok(result);
  assert.equal(result.headingSlug, null);
  assert.equal(result.offsetRatio, 0);
  assert.equal(result.docRatio, 0.1);
});

test('computeRestoreScrollTop matches by heading slug', () => {
  const scrollTop = computeRestoreScrollTop(
    progress({ headingSlug: '乙', offsetRatio: 0.5 }),
    SNAPSHOT
  );
  assert.equal(scrollTop, 850);
});

test('computeRestoreScrollTop falls back to heading text and occurrence', () => {
  const scrollTop = computeRestoreScrollTop(
    progress({
      headingSlug: 'renamed',
      headingText: '乙',
      headingOccurrence: 0,
      offsetRatio: 0.5,
    }),
    SNAPSHOT
  );
  assert.equal(scrollTop, 850);
});

test('computeRestoreScrollTop falls back to heading index', () => {
  const scrollTop = computeRestoreScrollTop(
    progress({ headingSlug: 'x', headingText: '旧标题', headingIndex: 2 }),
    SNAPSHOT
  );
  assert.equal(scrollTop, 1200);
});

test('computeRestoreScrollTop falls back to docRatio when headings do not match', () => {
  const scrollTop = computeRestoreScrollTop(
    progress({ headingText: '旧标题', headingIndex: 9, docRatio: 0.5 }),
    SNAPSHOT
  );
  assert.equal(scrollTop, 750);
});

test('computeRestoreScrollTop clamps to the scrollable range', () => {
  const scrollTop = computeRestoreScrollTop(
    progress({ headingSlug: '丙', offsetRatio: 1 }),
    SNAPSHOT
  );
  assert.equal(scrollTop, 1500);
});

test('computeRestoreScrollTop returns null when the document cannot scroll', () => {
  const scrollTop = computeRestoreScrollTop(
    progress({ docRatio: 0.5 }),
    { ...SNAPSHOT, scrollHeight: 500 }
  );
  assert.equal(scrollTop, null);
});