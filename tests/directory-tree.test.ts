import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDirectoryTree,
  collectAllFolderPaths,
  computeDocNeighborsFromEdges,
  docNodeId,
  flattenVisibleTree,
  folderNodeId,
  getAncestorFolderPaths,
  getDefaultExpandedPaths,
  highlightMatchSegments,
  isMapsDoc,
  isMapsFolder,
  matchesTreeQuery,
} from '../src/lib/kb/directory-tree';
import type {
  KbDocSummary,
  KbEdge,
  KbLayer,
  MasteryLevel,
  ReviewStateFile,
} from '../src/lib/kb/types';

function makeDoc(
  relPath: string,
  layer: KbLayer,
  overrides?: Partial<KbDocSummary>
): KbDocSummary {
  const id = relPath.replace(/\.md$/i, '');
  return {
    id,
    relPath,
    fileUri: `file:///kb/${relPath}`,
    title: overrides?.title ?? id,
    kind: overrides?.kind ?? 'md',
    layer,
    domain: overrides?.domain ?? 'ai-agent',
    status: overrides?.status ?? 'evergreen',
    tags: overrides?.tags ?? [],
    excerpt: overrides?.excerpt ?? '',
    mtimeMs: overrides?.mtimeMs ?? 1000,
    mtimeIso: overrides?.mtimeIso ?? '2026-10-01T00:00:00.000Z',
    wordCount: 200,
    sectionCount: 3,
    mermaidCount: 0,
    oralSegmentCount: 0,
    outboundCount: 0,
    backlinkCount: 0,
    outboundIds: [],
  };
}

function makeReviewState(
  masteryById: Record<string, MasteryLevel>
): ReviewStateFile {
  const docs: ReviewStateFile['docs'] = {};
  for (const [docId, mastery] of Object.entries(masteryById)) {
    docs[docId] = {
      docId,
      mastery,
      dueDate: '2026-12-03',
      dueAt: '2026-12-03T00:00:00.000Z',
      reviewCount: 1,
      streak: 1,
      fsrsCard: {
        due: '2026-12-03T00:00:00.000Z',
        stability: 1,
        difficulty: 5,
        scheduled_days: 1,
        reps: 1,
        lapses: 0,
        learning_steps: 0,
        state: 2,
      },
      logs: [],
    };
  }
  return {
    version: 1,
    updatedAt: '2026-12-02T00:00:00.000Z',
    docs,
  };
}

test('getAncestorFolderPaths returns cumulative parent paths', () => {
  assert.deepEqual(getAncestorFolderPaths('wiki/demo/05-memory.md'), [
    'wiki',
    'wiki/demo',
  ]);
  assert.deepEqual(getAncestorFolderPaths('wiki/demo/nested/01-episodic.md'), [
    'wiki',
    'wiki/demo',
    'wiki/demo/nested',
  ]);
  assert.deepEqual(getAncestorFolderPaths('wiki'), []);
});

test('buildDirectoryTree supports multi-level nesting, canonical layer order, and natural sorting', () => {
  const docs = [
    makeDoc('spaces/study-plans/plan.md', 'spaces', { title: '学习计划' }),
    makeDoc('wiki/front/10-system-design.md', 'wiki', { title: '第 10 周' }),
    makeDoc('wiki/front/02-react.md', 'wiki', { title: '第 2 周' }),
    makeDoc('wiki/demo/nested/01-episodic.md', 'wiki', { title: '情景记忆' }),
    makeDoc('wiki/_maps/example-map.md', 'wiki', { title: '总图' }),
    makeDoc('wiki/root-overview.md', 'wiki', { title: 'Wiki 根目录说明' }),
    makeDoc('sources/articles/a1.md', 'sources', { title: '文章 A' }),
  ];

  const reviewState = makeReviewState({
    'wiki/front/02-react': 'strong',
    'wiki/front/10-system-design': 'gap',
    'wiki/demo/nested/01-episodic': 'partial',
  });

  const result = buildDirectoryTree(docs, reviewState, { sortMode: 'name' });

  // Canonical root order skips empty 'self' layer
  assert.deepEqual(
    result.roots.map((r) => r.path),
    ['sources', 'wiki', 'spaces']
  );

  const wikiRoot = result.folderByPath.get('wiki')!;
  assert.equal(wikiRoot.docCount, 5);
  assert.deepEqual(wikiRoot.masteryCounts, {
    strong: 1,
    gap: 1,
    partial: 1,
    untested: 2,
  });

  // Folders appear before direct files; subfolders sorted naturally (_maps < alpha < front)
  assert.deepEqual(
    wikiRoot.children.map((c) => c.path),
    [
      'wiki/_maps',
      'wiki/demo',
      'wiki/front',
      'wiki/root-overview.md',
    ]
  );

  // 3-level deep folder exists
  const memoryFolder = result.folderByPath.get('wiki/demo/nested')!;
  assert.equal(memoryFolder.depth, 2);
  assert.equal(memoryFolder.docCount, 1);

  // Natural numeric filename sort puts 02- before 10-
  const feFolder = result.folderByPath.get('wiki/front')!;
  assert.deepEqual(
    feFolder.children.map((c) => c.path),
    [
      'wiki/front/02-react.md',
      'wiki/front/10-system-design.md',
    ]
  );

  // Default expanded paths only include depth 0 roots
  assert.deepEqual(getDefaultExpandedPaths(result.roots), ['sources', 'wiki', 'spaces']);

  // All folder paths include 3-level nested directory
  assert.ok(collectAllFolderPaths(result.roots).includes('wiki/demo/nested'));
});

test('domain node ID and maps folder helpers work consistently', () => {
  assert.equal(folderNodeId('wiki/demo'), 'folder:wiki/demo');
  assert.equal(docNodeId('wiki/demo/01-basics'), 'doc:wiki/demo/01-basics');
  assert.equal(isMapsFolder('wiki/_maps'), true);
  assert.equal(isMapsFolder('wiki/demo'), false);
  assert.equal(isMapsDoc('wiki/_maps/example-map.md'), true);
  assert.equal(isMapsDoc('wiki/demo/01-basics.md'), false);
});

test('buildDirectoryTree supports mtime and all four mastery sorting tiers', () => {
  const docs = [
    makeDoc('wiki/a/01-strong.md', 'wiki', { mtimeMs: 100 }),
    makeDoc('wiki/a/02-gap.md', 'wiki', { mtimeMs: 300 }),
    makeDoc('wiki/a/03-partial.md', 'wiki', { mtimeMs: 200 }),
    makeDoc('wiki/a/04-untested.md', 'wiki', { mtimeMs: 150 }),
    makeDoc('wiki/b/01-all-strong.md', 'wiki', { mtimeMs: 50 }),
    makeDoc('wiki/c/01-all-gap.md', 'wiki', { mtimeMs: 400 }),
    makeDoc('wiki/d/01-all-untested.md', 'wiki', { mtimeMs: 120 }),
  ];

  const reviewState = makeReviewState({
    'wiki/a/01-strong': 'strong',
    'wiki/a/02-gap': 'gap',
    'wiki/a/03-partial': 'partial',
    'wiki/b/01-all-strong': 'strong',
    'wiki/c/01-all-gap': 'gap',
  });

  const byMtime = buildDirectoryTree(docs, reviewState, { sortMode: 'mtime' });
  const wikiMtime = byMtime.folderByPath.get('wiki')!;
  assert.deepEqual(
    wikiMtime.children.map((c) => c.path),
    ['wiki/c', 'wiki/a', 'wiki/d', 'wiki/b']
  );
  assert.deepEqual(
    byMtime.folderByPath.get('wiki/a')!.children.map((c) => c.path),
    [
      'wiki/a/02-gap.md',
      'wiki/a/03-partial.md',
      'wiki/a/04-untested.md',
      'wiki/a/01-strong.md',
    ]
  );

  const byMastery = buildDirectoryTree(docs, reviewState, { sortMode: 'mastery' });
  assert.deepEqual(
    byMastery.folderByPath.get('wiki')!.children.map((c) => c.path),
    ['wiki/c', 'wiki/a', 'wiki/d', 'wiki/b']
  );
  assert.deepEqual(
    byMastery.folderByPath.get('wiki/a')!.children.map((c) => c.path),
    [
      'wiki/a/02-gap.md',
      'wiki/a/03-partial.md',
      'wiki/a/04-untested.md',
      'wiki/a/01-strong.md',
    ]
  );
});

test('query matching, tree pruning, auto-expansion, and highlight segments work together', () => {
  const docs = [
    makeDoc('wiki/demo/01-first.md', 'wiki', {
      title: '示例记忆专题',
      domain: 'unrelated-domain-token',
      tags: ['memory', 'context-compression'],
    }),
    makeDoc('self/projects/orion-memory.md', 'self', {
      title: '示例记忆项目压缩实战',
      tags: ['orion'],
    }),
    makeDoc('wiki/demo/03-third.md', 'wiki', {
      title: '示例专题二',
      tags: ['rag'],
    }),
  ];
  const reviewState = makeReviewState({});

  assert.equal(matchesTreeQuery(docs[0], 'memory context'), true);
  assert.equal(matchesTreeQuery(docs[0], '01-first.md'), true);
  assert.equal(matchesTreeQuery(docs[0], 'wiki/demo'), true);
  assert.equal(matchesTreeQuery(docs[0], '示例 compression'), true);
  assert.equal(matchesTreeQuery(docs[1], '示例 压缩'), true);
  assert.equal(matchesTreeQuery(docs[0], 'unrelated-domain-token'), false);
  assert.equal(matchesTreeQuery(docs[0], 'rag'), false);

  const tree = buildDirectoryTree(docs, reviewState, {
    sortMode: 'name',
    query: '记忆',
  });

  assert.equal(tree.totalVisibleDocs, 2);
  assert.deepEqual(
    tree.roots.map((r) => r.path),
    ['wiki', 'self']
  );
  assert.equal(tree.folderByPath.get('wiki/demo')?.docCount, 1);
  assert.deepEqual(
    Array.from(tree.autoExpandedPaths).sort(),
    ['self', 'self/projects', 'wiki', 'wiki/demo']
  );

  const segments = highlightMatchSegments('05 示例专题（Memory & Context）', '示例 memory');
  assert.equal(
    segments.map((s) => s.text).join(''),
    '05 示例专题（Memory & Context）'
  );
  assert.deepEqual(
    segments.filter((s) => s.matched).map((s) => s.text),
    ['示例', 'Memory']
  );
});

test('flattenVisibleTree respects expandedPaths', () => {
  const docs = [
    makeDoc('wiki/demo/01-basics.md', 'wiki'),
    makeDoc('wiki/demo/02-core.md', 'wiki'),
    makeDoc('self/projects/orion.md', 'self'),
  ];
  const tree = buildDirectoryTree(docs, makeReviewState({}), { sortMode: 'name' });

  const defaultExpanded = new Set(getDefaultExpandedPaths(tree.roots));
  const defaultRows = flattenVisibleTree(tree.roots, defaultExpanded);
  assert.deepEqual(
    defaultRows.map((r) => `${r.depth}:${r.node.path}`),
    ['0:wiki', '1:wiki/demo', '0:self', '1:self/projects']
  );

  const expandedWithAi = new Set([...defaultExpanded, 'wiki/demo']);
  const expandedRows = flattenVisibleTree(tree.roots, expandedWithAi);
  assert.deepEqual(
    expandedRows.map((r) => `${r.depth}:${r.node.path}`),
    [
      '0:wiki',
      '1:wiki/demo',
      '2:wiki/demo/01-basics.md',
      '2:wiki/demo/02-core.md',
      '0:self',
      '1:self/projects',
    ]
  );
});

test('computeDocNeighborsFromEdges correctly classifies all four edge kinds and directions', () => {
  const docs = [
    makeDoc('sources/articles/src.md', 'sources'),
    makeDoc('wiki/demo/prereq.md', 'wiki'),
    makeDoc('wiki/demo/core.md', 'wiki'),
    makeDoc('self/projects/proj.md', 'self'),
    makeDoc('spaces/study-plans/plan.md', 'spaces'),
    makeDoc('wiki/demo/downstream.md', 'wiki'),
  ];
  const docsById = new Map(docs.map((d) => [d.id, d]));

  // Matches KbIndexManager.rebuild orientation:
  // source/prereq: upstream -> referencing doc
  // related/mention: referencing doc -> target
  const edges: KbEdge[] = [
    { id: '1', source: 'sources/articles/src', target: 'wiki/demo/core', kind: 'source' },
    { id: '2', source: 'wiki/demo/prereq', target: 'wiki/demo/core', kind: 'prereq' },
    { id: '3', source: 'wiki/demo/core', target: 'self/projects/proj', kind: 'related' },
    { id: '4', source: 'wiki/demo/core', target: 'spaces/study-plans/plan', kind: 'mention' },
    { id: '5', source: 'wiki/demo/downstream', target: 'wiki/demo/core', kind: 'related' },
    { id: '6', source: 'wiki/demo/core', target: 'wiki/demo/downstream', kind: 'prereq' },
  ];

  const neighbors = computeDocNeighborsFromEdges('wiki/demo/core', edges, docsById);

  assert.deepEqual(
    neighbors.sources.map((d) => d.id),
    ['sources/articles/src']
  );
  assert.deepEqual(
    neighbors.prereqs.map((d) => d.id),
    ['wiki/demo/prereq']
  );
  assert.deepEqual(
    neighbors.related.map((d) => d.id),
    ['self/projects/proj', 'spaces/study-plans/plan']
  );
  assert.deepEqual(
    neighbors.backlinks.map((d) => d.id),
    ['wiki/demo/downstream']
  );
});
