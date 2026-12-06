import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSpotlight,
  filterAndScopeGraph,
  resolveEffectiveEdgeKinds,
} from '../src/lib/kb/graph-utils';
import type { KbDocSummary, KbEdge, KbLayer } from '../src/lib/kb/types';

function makeDoc(id: string, layer: KbLayer = 'wiki'): KbDocSummary {
  return {
    id,
    relPath: `${id}.md`,
    fileUri: `file:///kb/${id}.md`,
    title: id,
    kind: 'md',
    layer,
    domain: 'ai-agent',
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

test('resolveEffectiveEdgeKinds defaults mention off for full graph and on for hop views unless overridden', () => {
  const base = { source: true, prereq: true, related: true };

  assert.deepEqual(resolveEffectiveEdgeKinds(base, 0, null), {
    source: true,
    prereq: true,
    related: true,
    mention: false,
  });
  assert.deepEqual(resolveEffectiveEdgeKinds(base, 1, null), {
    source: true,
    prereq: true,
    related: true,
    mention: true,
  });
  assert.deepEqual(resolveEffectiveEdgeKinds(base, 2, null), {
    source: true,
    prereq: true,
    related: true,
    mention: true,
  });
  assert.deepEqual(resolveEffectiveEdgeKinds(base, 0, true), {
    source: true,
    prereq: true,
    related: true,
    mention: true,
  });
  assert.deepEqual(resolveEffectiveEdgeKinds(base, 1, false), {
    source: true,
    prereq: true,
    related: true,
    mention: false,
  });
});

test('filterAndScopeGraph handles full graph, 1-hop/2-hop BFS, induced edges, and disabled edge counts', () => {
  const docs = [
    makeDoc('src', 'sources'),
    makeDoc('core', 'wiki'),
    makeDoc('prereqA', 'wiki'),
    makeDoc('proj', 'self'),
    makeDoc('space', 'spaces'),
    makeDoc('isolated', 'wiki'),
  ];
  const edges: KbEdge[] = [
    { id: 'e-src', source: 'src', target: 'core', kind: 'source' },
    { id: 'e-pre', source: 'prereqA', target: 'core', kind: 'prereq' },
    { id: 'e-rel', source: 'core', target: 'proj', kind: 'related' },
    // Induced edge between two 1-hop neighbors of core
    { id: 'e-induced', source: 'src', target: 'prereqA', kind: 'related' },
    // 2nd hop from core via proj -> space
    { id: 'e-2hop', source: 'proj', target: 'space', kind: 'mention' },
    // Mention directly from core to isolated
    { id: 'e-mention', source: 'core', target: 'isolated', kind: 'mention' },
  ];

  // Full graph with mention disabled
  const full = filterAndScopeGraph(docs, edges, 0, 'core', {
    source: true,
    prereq: true,
    related: true,
    mention: false,
  });
  assert.equal(full.scopedDocs.length, 6);
  assert.deepEqual(
    full.scopedEdges.map((e) => e.id),
    ['e-src', 'e-pre', 'e-rel', 'e-induced']
  );
  assert.deepEqual(full.edgeCountsByKind, {
    source: 1,
    prereq: 1,
    related: 2,
    mention: 2,
  });
  assert.deepEqual(
    new Set(full.centerDirectNeighborIds),
    new Set(['src', 'prereqA', 'proj'])
  );

  // 1-hop with all kinds enabled: excludes 'space', keeps induced edge e-induced
  const oneHopAll = filterAndScopeGraph(docs, edges, 1, 'core', {
    source: true,
    prereq: true,
    related: true,
    mention: true,
  });
  assert.deepEqual(
    new Set(oneHopAll.scopedDocs.map((d) => d.id)),
    new Set(['src', 'core', 'prereqA', 'proj', 'isolated'])
  );
  assert.deepEqual(
    new Set(oneHopAll.scopedEdges.map((e) => e.id)),
    new Set(['e-src', 'e-pre', 'e-rel', 'e-induced', 'e-mention'])
  );

  // 2-hop with mention disabled: does not traverse e-2hop or e-mention, but still counts them in 2-hop candidate neighborhood
  const twoHopNoMention = filterAndScopeGraph(docs, edges, 2, 'core', {
    source: true,
    prereq: true,
    related: true,
    mention: false,
  });
  assert.deepEqual(
    new Set(twoHopNoMention.scopedDocs.map((d) => d.id)),
    new Set(['src', 'core', 'prereqA', 'proj'])
  );
  assert.deepEqual(
    new Set(twoHopNoMention.scopedEdges.map((e) => e.id)),
    new Set(['e-src', 'e-pre', 'e-rel', 'e-induced'])
  );
  assert.deepEqual(twoHopNoMention.edgeCountsByKind, {
    source: 1,
    prereq: 1,
    related: 2,
    mention: 2,
  });

  // 2-hop with all kinds enabled reaches 'space' through proj -> space
  const twoHopAll = filterAndScopeGraph(docs, edges, 2, 'core', {
    source: true,
    prereq: true,
    related: true,
    mention: true,
  });
  assert.deepEqual(
    new Set(twoHopAll.scopedDocs.map((d) => d.id)),
    new Set(['src', 'core', 'prereqA', 'proj', 'space', 'isolated'])
  );
  assert.deepEqual(
    new Set(twoHopAll.centerDirectNeighborIds),
    new Set(['src', 'prereqA', 'proj', 'isolated'])
  );
});

test('computeSpotlight returns direct 1-hop neighbors and incident edges or inactive state', () => {
  const edges: KbEdge[] = [
    { id: 'e1', source: 'a', target: 'b', kind: 'prereq' },
    { id: 'e2', source: 'b', target: 'c', kind: 'related' },
    { id: 'e3', source: 'c', target: 'd', kind: 'source' },
  ];

  const inactive = computeSpotlight(null, edges);
  assert.equal(inactive.active, false);
  assert.equal(inactive.focusId, null);
  assert.equal(inactive.neighborIds.size, 0);
  assert.equal(inactive.incidentEdgeIds.size, 0);

  const active = computeSpotlight('b', edges);
  assert.equal(active.active, true);
  assert.equal(active.focusId, 'b');
  assert.deepEqual(active.neighborIds, new Set(['a', 'c']));
  assert.deepEqual(active.incidentEdgeIds, new Set(['e1', 'e2']));
});
