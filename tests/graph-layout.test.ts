import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeGraphLayout,
  DEFAULT_GRAPH_CONFIG,
  getNodeDimensions,
  sanitizeGraphConfig,
} from '../src/lib/kb/graph-layout';
import type { KbDocSummary, KbEdge, KbLayer } from '../src/lib/kb/types';

function makeDoc(
  id: string,
  layer: KbLayer,
  domain = 'ai-agent',
  title = id
): KbDocSummary {
  return {
    id,
    relPath: `${id}.md`,
    fileUri: `file:///kb/${id}.md`,
    title,
    kind: 'md',
    layer,
    domain,
    status: 'evergreen',
    tags: [],
    excerpt: '',
    mtimeMs: 0,
    mtimeIso: '2026-01-01T00:00:00.000Z',
    wordCount: 100,
    sectionCount: 1,
    mermaidCount: 0,
    oralSegmentCount: 0,
    outboundCount: 0,
    backlinkCount: 0,
    outboundIds: [],
  };
}

test('sanitizeGraphConfig falls back on invalid input, clamps numbers, and keeps valid overrides', () => {
  assert.deepEqual(sanitizeGraphConfig(null), DEFAULT_GRAPH_CONFIG);
  assert.deepEqual(sanitizeGraphConfig('bad'), DEFAULT_GRAPH_CONFIG);
  assert.deepEqual(sanitizeGraphConfig([]), DEFAULT_GRAPH_CONFIG);

  const sanitized = sanitizeGraphConfig({
    layoutMode: 'dagre',
    direction: 'INVALID',
    nodesep: 999,
    ranksep: 2,
    edgesep: NaN,
    ranker: 'tight-tree',
    align: 'UL',
    maxNodesPerRow: 2.7,
    rowGap: 200,
    layerSort: 'degree',
    compactNodes: true,
    edgeType: 'step',
    edgeOpacity: 0.01,
    edgeLabelMode: 'always',
    animatePrereq: false,
    backgroundVariant: 'cross',
    showMiniMap: false,
    nodesDraggable: 'nope',
    autoFitOnChange: false,
  });

  assert.equal(sanitized.layoutMode, 'dagre');
  assert.equal(sanitized.direction, DEFAULT_GRAPH_CONFIG.direction);
  assert.equal(sanitized.nodesep, 140);
  assert.equal(sanitized.ranksep, 24);
  assert.equal(sanitized.edgesep, DEFAULT_GRAPH_CONFIG.edgesep);
  assert.equal(sanitized.ranker, 'tight-tree');
  assert.equal(sanitized.align, 'UL');
  assert.equal(sanitized.maxNodesPerRow, 3);
  assert.equal(sanitized.rowGap, 80);
  assert.equal(sanitized.layerSort, 'degree');
  assert.equal(sanitized.compactNodes, true);
  assert.equal(sanitized.edgeType, 'step');
  assert.equal(sanitized.edgeOpacity, 0.15);
  assert.equal(sanitized.edgeLabelMode, 'always');
  assert.equal(sanitized.animatePrereq, false);
  assert.equal(sanitized.backgroundVariant, 'cross');
  assert.equal(sanitized.showMiniMap, false);
  assert.equal(sanitized.nodesDraggable, DEFAULT_GRAPH_CONFIG.nodesDraggable);
  assert.equal(sanitized.autoFitOnChange, false);
});

test('computeGraphLayout layered mode stacks bands cleanly across TB, BT, LR, RL and wraps rows', () => {
  const docs = [
    makeDoc('s1', 'sources', 'ai-agent', 'Source 1'),
    makeDoc('w1', 'wiki', 'ai-agent', 'Wiki 1'),
    makeDoc('w2', 'wiki', 'ai-agent', 'Wiki 2'),
    makeDoc('w3', 'wiki', 'frontend', 'Wiki 3'),
    makeDoc('w4', 'wiki', 'frontend', 'Wiki 4'),
    // self intentionally omitted to verify empty layers are skipped
    makeDoc('sp1', 'spaces', 'career', 'Space 1'),
  ];

  // TB with maxNodesPerRow = 3 wraps 4 wiki docs into 2 rows
  const tb = computeGraphLayout(docs, [], {
    ...DEFAULT_GRAPH_CONFIG,
    layoutMode: 'layered',
    direction: 'TB',
    maxNodesPerRow: 3,
    nodesep: 20,
    ranksep: 80,
    rowGap: 16,
  });

  assert.deepEqual(
    tb.bands.map((b) => b.layer),
    ['sources', 'wiki', 'spaces']
  );
  assert.equal(tb.positions.size, docs.length);
  assert.ok(tb.bands[0].y < tb.bands[1].y);
  assert.ok(tb.bands[1].y < tb.bands[2].y);

  // Verify no node overlaps inside TB layout
  const { width, height } = getNodeDimensions(false);
  const rects = docs.map((d) => ({ id: d.id, ...tb.positions.get(d.id)! }));
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const overlaps =
        a.x < b.x + width &&
        a.x + width > b.x &&
        a.y < b.y + height &&
        a.y + height > b.y;
      assert.equal(overlaps, false, `Expected ${a.id} and ${b.id} not to overlap`);
    }
  }

  // BT reverses vertical layer order
  const bt = computeGraphLayout(docs, [], {
    ...DEFAULT_GRAPH_CONFIG,
    layoutMode: 'layered',
    direction: 'BT',
    maxNodesPerRow: 3,
  });
  assert.deepEqual(
    bt.bands.map((b) => b.layer),
    ['spaces', 'wiki', 'sources']
  );
  assert.ok(bt.bands[0].y < bt.bands[1].y);
  assert.ok(bt.bands[1].y < bt.bands[2].y);

  // LR lays bands out left-to-right
  const lr = computeGraphLayout(docs, [], {
    ...DEFAULT_GRAPH_CONFIG,
    layoutMode: 'layered',
    direction: 'LR',
    maxNodesPerRow: 3,
  });
  assert.deepEqual(
    lr.bands.map((b) => b.layer),
    ['sources', 'wiki', 'spaces']
  );
  assert.ok(lr.bands[0].x < lr.bands[1].x);
  assert.ok(lr.bands[1].x < lr.bands[2].x);

  // RL reverses horizontal layer order
  const rl = computeGraphLayout(docs, [], {
    ...DEFAULT_GRAPH_CONFIG,
    layoutMode: 'layered',
    direction: 'RL',
    maxNodesPerRow: 3,
  });
  assert.deepEqual(
    rl.bands.map((b) => b.layer),
    ['spaces', 'wiki', 'sources']
  );
  assert.ok(rl.bands[0].x < rl.bands[1].x);
  assert.ok(rl.bands[1].x < rl.bands[2].x);
});

test('computeGraphLayout layered mode respects layerSort options deterministically', () => {
  const docs = [
    makeDoc('a', 'wiki', 'z-domain', 'Charlie'),
    makeDoc('b', 'wiki', 'a-domain', 'Alpha'),
    makeDoc('c', 'wiki', 'm-domain', 'Bravo'),
    makeDoc('s', 'sources', 'a-domain', 'Src'),
  ];
  const edges: KbEdge[] = [
    { id: 'e1', source: 's', target: 'a', kind: 'source' },
    { id: 'e2', source: 'a', target: 'c', kind: 'prereq' },
  ];

  // By domain: a-domain ('b'), m-domain ('c'), z-domain ('a')
  const byDomain = computeGraphLayout(docs, edges, {
    ...DEFAULT_GRAPH_CONFIG,
    layoutMode: 'layered',
    direction: 'TB',
    layerSort: 'domain',
    maxNodesPerRow: 6,
  });
  assert.ok(byDomain.positions.get('b')!.x < byDomain.positions.get('c')!.x);
  assert.ok(byDomain.positions.get('c')!.x < byDomain.positions.get('a')!.x);

  // By degree: 'a' has degree 2, 'c' has degree 1, 'b' has degree 0
  const byDegree = computeGraphLayout(docs, edges, {
    ...DEFAULT_GRAPH_CONFIG,
    layoutMode: 'layered',
    direction: 'TB',
    layerSort: 'degree',
    maxNodesPerRow: 6,
  });
  assert.ok(byDegree.positions.get('a')!.x < byDegree.positions.get('c')!.x);
  assert.ok(byDegree.positions.get('c')!.x < byDegree.positions.get('b')!.x);

  // By title: Alpha ('b'), Bravo ('c'), Charlie ('a')
  const byTitle = computeGraphLayout(docs, edges, {
    ...DEFAULT_GRAPH_CONFIG,
    layoutMode: 'layered',
    direction: 'TB',
    layerSort: 'title',
    maxNodesPerRow: 6,
  });
  assert.ok(byTitle.positions.get('b')!.x < byTitle.positions.get('c')!.x);
  assert.ok(byTitle.positions.get('c')!.x < byTitle.positions.get('a')!.x);
});

test('computeGraphLayout dagre mode computes finite coordinates and empty bands across rankers and aligns', () => {
  const docs = [
    makeDoc('src', 'sources'),
    makeDoc('wiki', 'wiki'),
    makeDoc('self', 'self'),
  ];
  const edges: KbEdge[] = [
    { id: 'e1', source: 'src', target: 'wiki', kind: 'source' },
    { id: 'e2', source: 'wiki', target: 'self', kind: 'related' },
  ];

  for (const ranker of ['network-simplex', 'tight-tree', 'longest-path'] as const) {
    for (const align of ['none', 'UL'] as const) {
      for (const direction of ['TB', 'LR'] as const) {
        const res = computeGraphLayout(docs, edges, {
          ...DEFAULT_GRAPH_CONFIG,
          layoutMode: 'dagre',
          direction,
          ranker,
          align,
          compactNodes: ranker === 'tight-tree',
        });
        assert.equal(res.bands.length, 0);
        assert.equal(res.positions.size, 3);
        for (const d of docs) {
          const pos = res.positions.get(d.id)!;
          assert.ok(Number.isFinite(pos.x) && Number.isFinite(pos.y));
        }
        if (direction === 'TB') {
          assert.ok(res.positions.get('src')!.y < res.positions.get('wiki')!.y);
          assert.ok(res.positions.get('wiki')!.y < res.positions.get('self')!.y);
        } else {
          assert.ok(res.positions.get('src')!.x < res.positions.get('wiki')!.x);
          assert.ok(res.positions.get('wiki')!.x < res.positions.get('self')!.x);
        }
      }
    }
  }
});
