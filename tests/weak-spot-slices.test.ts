import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWeakSpotBatches,
  buildWeakSpotSlices,
  clusterWithinBatch,
  sortWeakSpotCandidates,
  weakSpotIdentityKey,
  WEAK_SPOT_BATCH_SIZE,
  type WeakSpotCandidate,
} from '../src/lib/kb/weak-spot-slices';
import type {
  DocReviewRecord,
  KbDocSummary,
  WeakSpotSummary,
  WeakSpotSummaryItem,
} from '../src/lib/kb/types';

function doc(id: string, overrides: Partial<KbDocSummary> = {}): KbDocSummary {
  return {
    id,
    relPath: `${id}.md`,
    fileUri: `file:///kb/${id}.md`,
    title: id,
    kind: 'md',
    layer: id.startsWith('sources/') ? 'sources' : 'wiki',
    domain: 'demo',
    status: 'evergreen',
    tags: [],
    excerpt: '',
    mtimeMs: 0,
    mtimeIso: '2026-01-01T00:00:00.000Z',
    wordCount: 10,
    sectionCount: 1,
    mermaidCount: 0,
    oralSegmentCount: 0,
    outboundCount: 0,
    backlinkCount: 0,
    outboundIds: [],
    ...overrides,
  };
}

function spot(
  docId: string,
  key: string,
  overrides: Partial<WeakSpotSummaryItem> = {}
): WeakSpotSummaryItem {
  return {
    docId,
    key,
    currentKey: key,
    kind: 'h2',
    anchorId: key.replace(/^h2:/, ''),
    title: key,
    titleSnapshot: key,
    stuckCount: 1,
    markedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function summary(spots: WeakSpotSummaryItem[]): WeakSpotSummary {
  return {
    activeCount: spots.length,
    docCount: new Set(spots.map((item) => item.docId)).size,
    driftedCount: 0,
    spots,
    drifted: [],
  };
}

function review(
  dueDate: string,
  reviewCount = 1
): Pick<DocReviewRecord, 'dueDate' | 'reviewCount' | 'mastery'> {
  return { dueDate, reviewCount, mastery: 'strong' };
}

function candidate(docId: string, key: string): WeakSpotCandidate {
  return {
    docId,
    docTitle: docId,
    docLayer: 'wiki',
    key,
    currentKey: key,
    kind: 'h2',
    anchorId: key,
    title: key,
    titleSnapshot: key,
    stuckCount: 1,
    markedAt: '2026-12-01T00:00:00.000Z',
    dueDate: null,
    scheduled: false,
  };
}

test('weak-spot slices sort by stuckCount, untested/lastTestedAt, scheduled dueDate, then markedAt', () => {
  const docs = [
    doc('wiki/a'),
    doc('wiki/b'),
    doc('wiki/c'),
    doc('wiki/d'),
  ];
  const spots = [
    spot('wiki/a', 'h2:a', { stuckCount: 3, markedAt: '2026-12-01T00:00:00.000Z' }),
    spot('wiki/b', 'h2:b', { stuckCount: 3, markedAt: '2026-12-02T00:00:00.000Z' }),
    spot('wiki/c', 'h2:c', { stuckCount: 3, markedAt: '2026-12-03T00:00:00.000Z' }),
    spot('wiki/d', 'h2:d', { stuckCount: 2, markedAt: '2026-12-04T00:00:00.000Z' }),
  ];
  const reviewDocs = {
    'wiki/a': review('2026-12-10'),
    'wiki/b': review('2026-12-05'),
    'wiki/c': { dueDate: '2026-12-01', reviewCount: 0, mastery: 'untested' as const },
    'wiki/d': review('2026-12-01'),
  };

  const slices = buildWeakSpotSlices(summary(spots), docs, reviewDocs);
  assert.deepEqual(
    slices.map((item) => item.key),
    ['h2:b', 'h2:a', 'h2:c', 'h2:d']
  );
});

test('weak-spot slices put never-tested and older lastTestedAt first at equal stuckCount', () => {
  const docs = [doc('wiki/a'), doc('wiki/b'), doc('wiki/c')];
  const spots = [
    spot('wiki/a', 'h2:a', {
      stuckCount: 2,
      lastTestedAt: '2026-11-20T00:00:00.000Z',
      markedAt: '2026-12-01T00:00:00.000Z',
    }),
    spot('wiki/b', 'h2:b', {
      stuckCount: 2,
      lastTestedAt: '2026-11-10T00:00:00.000Z',
      markedAt: '2026-12-02T00:00:00.000Z',
    }),
    spot('wiki/c', 'h2:c', {
      stuckCount: 2,
      markedAt: '2026-12-03T00:00:00.000Z',
    }),
  ];

  const slices = buildWeakSpotSlices(summary(spots), docs, {});
  assert.deepEqual(
    slices.map((item) => item.key),
    ['h2:c', 'h2:b', 'h2:a']
  );
});

test('weak-spot slices take at most 5 items per round and cluster same-doc items inside the batch', () => {
  const docs = [doc('wiki/a'), doc('wiki/b')];
  const spots = [
    spot('wiki/a', 'h2:a1', { stuckCount: 9 }),
    spot('wiki/b', 'h2:b1', { stuckCount: 8 }),
    spot('wiki/a', 'h2:a2', { stuckCount: 7 }),
    spot('wiki/b', 'h2:b2', { stuckCount: 6 }),
    spot('wiki/a', 'h2:a3', { stuckCount: 5 }),
    spot('wiki/b', 'h2:b3', { stuckCount: 4 }),
  ];

  const batches = buildWeakSpotBatches(summary(spots), docs, {});
  assert.equal(batches.length, 2);
  assert.equal(batches[0].length, WEAK_SPOT_BATCH_SIZE);
  assert.deepEqual(
    batches[0].map((item) => item.key),
    ['h2:a1', 'h2:a2', 'h2:a3', 'h2:b1', 'h2:b2']
  );
  assert.deepEqual(
    batches.flat().map((item) => item.key).sort(),
    spots.map((item) => item.key).sort()
  );
});

test('clusterWithinBatch preserves relative order and the exact set', () => {
  const items = [
    candidate('doc-x', 'x1'),
    candidate('doc-y', 'y1'),
    candidate('doc-x', 'x2'),
    candidate('doc-y', 'y2'),
    candidate('doc-x', 'x3'),
  ];
  const clustered = clusterWithinBatch(items);
  assert.deepEqual(
    clustered.map((item) => item.key),
    ['x1', 'x2', 'x3', 'y1', 'y2']
  );
  assert.deepEqual(
    clustered.map((item) => item.key).sort(),
    items.map((item) => item.key).sort()
  );
});

test('sortWeakSpotCandidates is stable for full ties', () => {
  const items = [candidate('doc-a', 'a1'), candidate('doc-b', 'b1')];
  assert.deepEqual(
    sortWeakSpotCandidates(items).map((item) => item.key),
    ['a1', 'b1']
  );
});

test('document-scoped identity keys isolate identical spot keys across documents', () => {
  const docs = [doc('wiki/a'), doc('wiki/b')];
  const spots = [
    spot('wiki/a', 'h2:核心原理'),
    spot('wiki/b', 'h2:核心原理'),
    spot('wiki/a', 'mermaid:__root__:0', { kind: 'mermaid' }),
    spot('wiki/b', 'mermaid:__root__:0', { kind: 'mermaid' }),
  ];

  assert.equal(
    weakSpotIdentityKey('wiki/a', 'h2:核心原理'),
    'wiki/a::h2:核心原理'
  );

  const batches = buildWeakSpotBatches(summary(spots), docs, {}, {
    excludeKeys: new Set([
      weakSpotIdentityKey('wiki/a', 'h2:核心原理'),
      weakSpotIdentityKey('wiki/a', 'mermaid:__root__:0'),
    ]),
  });

  assert.deepEqual(
    batches.flat().map((item) => [item.docId, item.key]),
    [
      ['wiki/b', 'h2:核心原理'],
      ['wiki/b', 'mermaid:__root__:0'],
    ]
  );
});

test('weak-spot slices exclude drifted entries, HTML docs, studio docs, and excluded keys', () => {
  const docs = [
    doc('wiki/a'),
    doc('sources/raw/index', {
      kind: 'html',
      relPath: 'sources/raw/index.html',
      layer: 'sources',
    }),
  ];
  const items = [
    spot('wiki/a', 'h2:a'),
    spot('sources/raw/index', 'h2:html'),
    spot('studio/packet', 'h2:studio'),
  ];
  const withDrift: WeakSpotSummary = {
    ...summary(items),
    drifted: [
      {
        docId: 'wiki/a',
        key: 'h2:gone',
        kind: 'h2',
        titleSnapshot: '已删除',
        stuckCount: 4,
        markedAt: '2026-12-01T00:00:00.000Z',
      },
    ],
  };

  const slices = buildWeakSpotSlices(withDrift, docs, {}, 20);
  assert.deepEqual(
    slices.map((item) => item.key),
    ['h2:a']
  );

  const excluded = buildWeakSpotBatches(withDrift, docs, {}, {
    excludeKeys: new Set([weakSpotIdentityKey('wiki/a', 'h2:a')]),
  });
  assert.equal(excluded.length, 0);
});