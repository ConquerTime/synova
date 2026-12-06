import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPlanetGraphData,
  computeFitCamera,
  computePlanetSearchMatches,
  computePlanetSpotlight,
  computeTimelapseVisibility,
  DEFAULT_PLANET_CONFIG,
  hitTestPlanetNode,
  MAX_PLANET_LABEL_CHARS,
  sanitizePlanetConfig,
  screenToWorld,
  truncatePlanetLabel,
  worldToScreen,
  type StudioOutboundGraphInput,
} from '../src/lib/kb/planet-graph';
import type {
  KbDocSummary,
  KbEdge,
  KbLayer,
  ReviewStateFile,
} from '../src/lib/kb/types';

function makeDoc(
  id: string,
  options?: {
    layer?: KbLayer;
    domain?: string;
    title?: string;
    tags?: string[];
    mtimeMs?: number;
    excerpt?: string;
  }
): KbDocSummary {
  const layer = options?.layer ?? 'wiki';
  const domain = options?.domain ?? 'ai-agent';
  const title = options?.title ?? id;
  const mtimeMs = options?.mtimeMs ?? 1000;
  return {
    id,
    relPath: `${id}.md`,
    fileUri: `file:///kb/${id}.md`,
    title,
    kind: 'md',
    layer,
    domain,
    status: 'evergreen',
    tags: options?.tags ?? [],
    excerpt: options?.excerpt ?? '',
    mtimeMs,
    mtimeIso: new Date(mtimeMs).toISOString(),
    wordCount: 120,
    sectionCount: 2,
    mermaidCount: 0,
    oralSegmentCount: 0,
    outboundCount: 0,
    backlinkCount: 0,
    outboundIds: [],
  };
}

const ALL_EDGES = {
  source: true,
  prereq: true,
  related: true,
  mention: true,
} as const;

test('sanitizePlanetConfig falls back on invalid inputs, validates enums, clamps numbers, and keeps valid overrides', () => {
  assert.deepEqual(sanitizePlanetConfig(null), DEFAULT_PLANET_CONFIG);
  assert.deepEqual(sanitizePlanetConfig('bad'), DEFAULT_PLANET_CONFIG);
  assert.deepEqual(sanitizePlanetConfig([]), DEFAULT_PLANET_CONFIG);

  const sanitized = sanitizePlanetConfig({
    theme: 'paper',
    colorBy: 'invalid-mode',
    showTags: true,
    showOrphans: 'nope',
    showArrows: true,
    showStarfield: false,
    nodeSizeScale: 99,
    linkThickness: 0.1,
    textFadeThreshold: Number.NaN,
    centerForce: -2,
    repelForce: 9999,
    linkForce: 5,
    linkDistance: 10,
  });

  assert.equal(sanitized.theme, 'paper');
  assert.equal(sanitized.colorBy, DEFAULT_PLANET_CONFIG.colorBy);
  assert.equal(sanitized.showTags, true);
  assert.equal(sanitized.showOrphans, DEFAULT_PLANET_CONFIG.showOrphans);
  assert.equal(sanitized.showArrows, true);
  assert.equal(sanitized.showStarfield, false);
  assert.equal(sanitized.nodeSizeScale, 1.8);
  assert.equal(sanitized.linkThickness, 0.5);
  assert.equal(sanitized.textFadeThreshold, DEFAULT_PLANET_CONFIG.textFadeThreshold);
  assert.equal(sanitized.centerForce, 0.01);
  assert.equal(sanitized.repelForce, 700);
  assert.equal(sanitized.linkForce, 1.2);
  assert.equal(sanitized.linkDistance, 40);
  assert.equal(DEFAULT_PLANET_CONFIG.showStudioOutbound, false);
  assert.equal(sanitized.showStudioOutbound, false);
  assert.equal(sanitizePlanetConfig({ showStudioOutbound: true }).showStudioOutbound, true);
  assert.equal(sanitizePlanetConfig({ showStudioOutbound: 'yes' }).showStudioOutbound, false);
});

test('buildPlanetGraphData handles hop scoping, shared tags, degree radii, and orphan filtering', () => {
  // Build 18 docs so automatic threshold (>15 docs -> minTagDocs=2) kicks in
  const docs: KbDocSummary[] = [
    makeDoc('src-1', { layer: 'sources', tags: ['shared-topic', 'unique-tag-a'], mtimeMs: 100 }),
    makeDoc('wiki-hub', { layer: 'wiki', tags: ['shared-topic', 'core'], mtimeMs: 300 }),
    makeDoc('self-1', { layer: 'self', tags: ['core'], mtimeMs: 500 }),
    makeDoc('orphan-1', { layer: 'spaces', tags: ['solo-tag'], mtimeMs: 700 }),
  ];
  for (let i = 0; i < 14; i++) {
    docs.push(makeDoc(`extra-${i}`, { layer: 'wiki', mtimeMs: 1000 + i }));
  }

  const edges: KbEdge[] = [
    { id: 'e1', source: 'src-1', target: 'wiki-hub', kind: 'source' },
    { id: 'e2', source: 'wiki-hub', target: 'self-1', kind: 'related' },
    { id: 'e3', source: 'wiki-hub', target: 'extra-0', kind: 'prereq' },
    { id: 'e4', source: 'self-1', target: 'extra-1', kind: 'mention' },
  ];

  // With tags enabled and orphans hidden
  const fullWithTags = buildPlanetGraphData({
    docs,
    edges,
    enabledEdgeKinds: ALL_EDGES,
    focusHops: 0,
    centerId: null,
    showTags: true,
    showOrphans: false,
    colorBy: 'layer',
    theme: 'cosmos',
    nodeSizeScale: 1,
    timelapseOrder: 'mtime',
  });

  // Shared tags: 'shared-topic' (2 docs) and 'core' (2 docs); unique tags excluded
  const tagNodes = fullWithTags.nodes.filter((n) => n.kind === 'tag');
  assert.deepEqual(
    tagNodes.map((t) => t.id).sort(),
    ['tag:core', 'tag:shared-topic']
  );
  assert.equal(
    fullWithTags.nodes.some((n) => n.id === 'orphan-1'),
    false
  );
  assert.ok(fullWithTags.links.some((l) => l.kind === 'tag'));

  // Radius monotonically increases with degree for doc nodes
  const hubNode = fullWithTags.nodes.find((n) => n.id === 'wiki-hub')!;
  const leafNode = fullWithTags.nodes.find((n) => n.id === 'extra-0')!;
  assert.ok(hubNode.degree > leafNode.degree);
  assert.ok(hubNode.radius > leafNode.radius);

  // When showOrphans is false but orphan is centerId in 1-hop, centerId is preserved
  const oneHopOrphanCenter = buildPlanetGraphData({
    docs,
    edges,
    enabledEdgeKinds: ALL_EDGES,
    focusHops: 1,
    centerId: 'orphan-1',
    showTags: false,
    showOrphans: false,
    colorBy: 'layer',
    theme: 'cosmos',
    nodeSizeScale: 1,
    timelapseOrder: 'mtime',
  });
  assert.deepEqual(
    oneHopOrphanCenter.nodes.map((n) => n.id),
    ['orphan-1']
  );

  // 1-hop around wiki-hub excludes extra-1 (2 hops away via self-1)
  const oneHopHub = buildPlanetGraphData({
    docs,
    edges,
    enabledEdgeKinds: ALL_EDGES,
    focusHops: 1,
    centerId: 'wiki-hub',
    showTags: false,
    showOrphans: true,
    colorBy: 'layer',
    theme: 'cosmos',
    nodeSizeScale: 1,
    timelapseOrder: 'mtime',
  });
  assert.deepEqual(
    new Set(oneHopHub.nodes.map((n) => n.id)),
    new Set(['src-1', 'wiki-hub', 'self-1', 'extra-0'])
  );
});

test('buildPlanetGraphData produces distinct color modes, legend items, and deterministic timelapse ranks', () => {
  const docs: KbDocSummary[] = [
    makeDoc('sp', { layer: 'spaces', domain: 'career', mtimeMs: 100, tags: ['prep'] }),
    makeDoc('src', { layer: 'sources', domain: 'ai-agent', mtimeMs: 300, tags: ['prep'] }),
    makeDoc('wk', { layer: 'wiki', domain: 'frontend-fullstack', mtimeMs: 200 }),
  ];

  const reviewState: ReviewStateFile = {
    version: 1,
    updatedAt: '2026-12-01T00:00:00.000Z',
    docs: {
      sp: {
        docId: 'sp',
        mastery: 'strong',
        dueDate: '2026-12-05',
        dueAt: '2026-12-05T00:00:00.000Z',
        reviewCount: 1,
        streak: 1,
        fsrsCard: {
          due: '2026-12-05T00:00:00.000Z',
          stability: 1,
          difficulty: 5,
          scheduled_days: 4,
          reps: 1,
          lapses: 0,
          learning_steps: 0,
          state: 2,
        },
        logs: [],
      },
      wk: {
        docId: 'wk',
        mastery: 'gap',
        dueDate: '2026-12-01',
        dueAt: '2026-12-01T00:00:00.000Z',
        reviewCount: 1,
        streak: 0,
        fsrsCard: {
          due: '2026-12-01T00:00:00.000Z',
          stability: 1,
          difficulty: 5,
          scheduled_days: 0,
          reps: 1,
          lapses: 1,
          learning_steps: 0,
          state: 3,
        },
        logs: [],
      },
    },
  };

  const byMasteryMtime = buildPlanetGraphData({
    docs,
    edges: [],
    reviewState,
    enabledEdgeKinds: ALL_EDGES,
    focusHops: 0,
    centerId: null,
    showTags: true,
    showOrphans: true,
    colorBy: 'mastery',
    theme: 'cosmos',
    nodeSizeScale: 1,
    timelapseOrder: 'mtime',
    minTagDocs: 2,
  });

  // mtime order: sp (100 -> 0), wk (200 -> 1), src (300 -> 2)
  assert.equal(byMasteryMtime.nodes.find((n) => n.id === 'sp')?.timelineRank, 0);
  assert.equal(byMasteryMtime.nodes.find((n) => n.id === 'wk')?.timelineRank, 1);
  assert.equal(byMasteryMtime.nodes.find((n) => n.id === 'src')?.timelineRank, 2);
  // Tag #prep links sp (rank 0) & src (rank 2) -> inherits earliest rank 0
  assert.equal(byMasteryMtime.nodes.find((n) => n.id === 'tag:prep')?.timelineRank, 0);
  assert.ok(byMasteryMtime.legendItems.some((l) => l.key === 'strong'));
  assert.ok(byMasteryMtime.legendItems.some((l) => l.key === 'gap'));
  assert.ok(byMasteryMtime.legendItems.some((l) => l.isTag));

  const byDomainLayerOrder = buildPlanetGraphData({
    docs,
    edges: [],
    reviewState,
    enabledEdgeKinds: ALL_EDGES,
    focusHops: 0,
    centerId: null,
    showTags: false,
    showOrphans: true,
    colorBy: 'domain',
    theme: 'paper',
    nodeSizeScale: 1,
    timelapseOrder: 'layer',
  });

  // layer order: sources ('src' -> 0), wiki ('wk' -> 1), spaces ('sp' -> 2)
  assert.equal(byDomainLayerOrder.nodes.find((n) => n.id === 'src')?.timelineRank, 0);
  assert.equal(byDomainLayerOrder.nodes.find((n) => n.id === 'wk')?.timelineRank, 1);
  assert.equal(byDomainLayerOrder.nodes.find((n) => n.id === 'sp')?.timelineRank, 2);
  assert.equal(byDomainLayerOrder.legendItems.length, 3);
});

test('computePlanetSearchMatches ranks prefix title matches above substring, tags, and excerpts', () => {
  const docs = [
    makeDoc('d-excerpt', { title: 'Unrelated Note', excerpt: 'Deep dive into Memory systems' }),
    makeDoc('d-tag', { title: 'Context Compression', tags: ['memory'] }),
    makeDoc('d-sub', { title: 'Agent Memory Overview' }),
    makeDoc('d-prefix', { title: 'Memory Architecture' }),
  ];

  const data = buildPlanetGraphData({
    docs,
    edges: [],
    enabledEdgeKinds: ALL_EDGES,
    focusHops: 0,
    centerId: null,
    showTags: false,
    showOrphans: true,
    colorBy: 'layer',
    theme: 'cosmos',
    nodeSizeScale: 1,
    timelapseOrder: 'mtime',
  });

  assert.deepEqual(computePlanetSearchMatches(data.nodes, '   '), []);
  assert.deepEqual(computePlanetSearchMatches(data.nodes, 'memory'), [
    'd-prefix',
    'd-sub',
    'd-tag',
    'd-excerpt',
  ]);
});

test('computePlanetSpotlight and computeTimelapseVisibility operate across doc and tag links without dangling edges', () => {
  const docs = [
    makeDoc('a', { mtimeMs: 100, tags: ['shared'] }),
    makeDoc('b', { mtimeMs: 200, tags: ['shared'] }),
    makeDoc('c', { mtimeMs: 300 }),
  ];
  const edges: KbEdge[] = [
    { id: 'e-ab', source: 'a', target: 'b', kind: 'prereq' },
    { id: 'e-bc', source: 'b', target: 'c', kind: 'related' },
  ];

  const data = buildPlanetGraphData({
    docs,
    edges,
    enabledEdgeKinds: ALL_EDGES,
    focusHops: 0,
    centerId: null,
    showTags: true,
    showOrphans: true,
    colorBy: 'layer',
    theme: 'cosmos',
    nodeSizeScale: 1,
    timelapseOrder: 'mtime',
    minTagDocs: 2,
  });

  const tagSpotlight = computePlanetSpotlight('tag:shared', data.links);
  assert.equal(tagSpotlight.active, true);
  assert.deepEqual(tagSpotlight.neighborIds, new Set(['a', 'b']));
  assert.equal(tagSpotlight.incidentLinkIds.size, 2);

  // At step 1: only doc 'a' + tag 'tag:shared' are visible; no e-ab, e-bc, or tag link to 'b'
  const step1 = computeTimelapseVisibility(data.nodes, data.links, 1);
  assert.deepEqual(step1.visibleNodeIds, new Set(['a', 'tag:shared']));
  assert.deepEqual(step1.visibleLinkIds, new Set(['tag-link:a->shared']));
  assert.equal(step1.latestDoc?.id, 'a');

  // At step 2: 'a', 'b', and 'tag:shared' are visible, edge 'e-ab' appears, 'e-bc' remains hidden
  const step2 = computeTimelapseVisibility(data.nodes, data.links, 2);
  assert.deepEqual(step2.visibleNodeIds, new Set(['a', 'b', 'tag:shared']));
  assert.equal(step2.visibleLinkIds.has('e-ab'), true);
  assert.equal(step2.visibleLinkIds.has('e-bc'), false);
  assert.equal(step2.latestDoc?.id, 'b');
});

test('coordinate transforms, hit testing at low zoom, and fit camera work accurately', () => {
  const camera = { x: 120, y: -40, k: 1.5 };
  const world = { x: 42, y: -18 };
  const screen = worldToScreen(world.x, world.y, camera);
  const roundTrip = screenToWorld(screen.x, screen.y, camera);
  assert.ok(Math.abs(roundTrip.x - world.x) < 1e-9);
  assert.ok(Math.abs(roundTrip.y - world.y) < 1e-9);

  const positioned = [
    { id: 'small', x: 0, y: 0, radius: 4 },
    { id: 'far', x: 200, y: 120, radius: 14 },
  ];

  // At low zoom k=0.4, min hit radius is 10/0.4 = 25 world units -> hits 'small' at dist 18
  assert.equal(hitTestPlanetNode(18, 0, positioned, 0.4), 'small');
  assert.equal(hitTestPlanetNode(90, 60, positioned, 1.0), null);

  const fit = computeFitCamera(positioned, 800, 600, 48);
  assert.ok(Number.isFinite(fit.x) && Number.isFinite(fit.y) && Number.isFinite(fit.k));
  assert.ok(fit.k >= 0.25 && fit.k <= 2.2);

  // Bounding box midpoint (95, 55) should project near screen center (400, 300)
  // minX = -4, maxX = 214 => cx = 105; minY = -4, maxY = 134 => cy = 65
  const centerScreen = worldToScreen(105, 65, fit);
  assert.ok(Math.abs(centerScreen.x - 400) < 1e-6);
  assert.ok(Math.abs(centerScreen.y - 300) < 1e-6);

  const emptyFit = computeFitCamera([], 800, 600);
  assert.deepEqual(emptyFit, { x: 400, y: 300, k: 1 });
});

test('truncatePlanetLabel limits canvas planet labels to 10 characters with ellipsis', () => {
  assert.equal(MAX_PLANET_LABEL_CHARS, 10);
  assert.equal(truncatePlanetLabel('记忆系统'), '记忆系统');
  assert.equal(truncatePlanetLabel('一二三四五六七八九十'), '一二三四五六七八九十');
  assert.equal(truncatePlanetLabel('一二三四五六七八九十一'), '一二三四五六七八九十…');
  assert.equal(truncatePlanetLabel('Agent Memory System'), 'Agent Memo…');
});

test('buildPlanetGraphData with showStudioOutbound false produces identical output even when studioOutbound is passed', () => {
  const docs: KbDocSummary[] = [
    makeDoc('src-1', { layer: 'sources', tags: ['agent'], mtimeMs: 100 }),
    makeDoc('wiki-1', { layer: 'wiki', tags: ['agent'], mtimeMs: 200 }),
    makeDoc('self-1', { layer: 'self', mtimeMs: 300 }),
  ];
  const edges: KbEdge[] = [
    { id: 'e1', source: 'src-1', target: 'wiki-1', kind: 'source' },
    { id: 'e2', source: 'wiki-1', target: 'self-1', kind: 'related' },
  ];
  const studioOutbound: StudioOutboundGraphInput = {
    packets: [
      {
        slug: 'agent-memory-video',
        title: '为什么 Agent 记忆越用越傻',
        stage: 'video-scripting',
        basedOnDocIds: ['wiki-1', 'self-1'],
        updatedAt: '2026-12-02T10:00:00.000Z',
      },
    ],
  };

  const baseParams = {
    docs,
    edges,
    enabledEdgeKinds: ALL_EDGES,
    focusHops: 0 as const,
    centerId: null,
    showTags: true,
    showOrphans: true,
    colorBy: 'layer' as const,
    theme: 'cosmos' as const,
    nodeSizeScale: 1,
    timelapseOrder: 'mtime' as const,
    minTagDocs: 2,
  };

  const baseline = buildPlanetGraphData(baseParams);
  const disabledViaArg = buildPlanetGraphData(
    { ...baseParams, showStudioOutbound: false },
    studioOutbound
  );
  const disabledViaParam = buildPlanetGraphData({
    ...baseParams,
    showStudioOutbound: false,
    studioOutbound,
  });

  assert.equal(baseline.studioCount, 0);
  assert.deepEqual(disabledViaArg, baseline);
  assert.deepEqual(disabledViaParam, baseline);
});

test('buildPlanetGraphData with showStudioOutbound true attaches studio outbound nodes, dashed links, legend, search, and skips unresolved targets', () => {
  const docs: KbDocSummary[] = [
    makeDoc('src-1', { layer: 'sources', mtimeMs: 100 }),
    makeDoc('wiki-1', { layer: 'wiki', mtimeMs: 200 }),
    makeDoc('self-1', { layer: 'self', mtimeMs: 300 }),
  ];
  const edges: KbEdge[] = [
    { id: 'e1', source: 'src-1', target: 'wiki-1', kind: 'source' },
    { id: 'e2', source: 'wiki-1', target: 'self-1', kind: 'related' },
  ];
  const studioOutbound: StudioOutboundGraphInput = {
    packets: [
      {
        slug: 'agent-memory-video',
        title: 'Agent 记忆系统长视频',
        stage: 'video-scripting',
        basedOnDocIds: ['wiki-1', 'wiki-1', 'self-1', 'missing-doc'],
        updatedAt: '2026-12-02T10:00:00.000Z',
      },
      {
        slug: 'broken-only',
        title: 'Unresolved Packet',
        stage: 'idea',
        basedOnDocIds: ['does-not-exist'],
      },
    ],
  };

  const data = buildPlanetGraphData(
    {
      docs,
      edges,
      enabledEdgeKinds: ALL_EDGES,
      focusHops: 0,
      centerId: null,
      showTags: false,
      showOrphans: true,
      colorBy: 'layer',
      theme: 'cosmos',
      nodeSizeScale: 1,
      timelapseOrder: 'mtime',
      showStudioOutbound: true,
    },
    studioOutbound
  );

  assert.equal(data.docCount, 3);
  assert.equal(data.maxDocRank, 3);
  assert.equal(data.studioCount, 1);

  const nodeIds = new Set(data.nodes.map((n) => n.id));
  assert.equal(nodeIds.has('studio:agent-memory-video'), true);
  assert.equal(nodeIds.has('studio:broken-only'), false);

  const studioNode = data.nodes.find((n) => n.id === 'studio:agent-memory-video')!;
  assert.equal(studioNode.kind, 'studio');
  assert.equal(studioNode.isStudioOutbound, true);
  assert.equal(studioNode.degree, 2);
  assert.equal(studioNode.studioPacket?.slug, 'agent-memory-video');
  assert.equal(studioNode.studioPacket?.stage, 'video-scripting');

  const docColors = new Set(
    data.nodes.filter((n) => n.kind === 'doc').map((n) => n.color)
  );
  assert.equal(docColors.has(studioNode.color), false);

  const studioLinks = data.links.filter((l) => l.kind === 'studio');
  assert.equal(studioLinks.length, 2);
  assert.deepEqual(
    studioLinks.map((l) => `${l.sourceId}->${l.targetId}`).sort(),
    ['self-1->studio:agent-memory-video', 'wiki-1->studio:agent-memory-video']
  );
  assert.ok(studioLinks.every((l) => l.dashed === true));

  // Zero dangling edges invariant
  for (const link of data.links) {
    assert.ok(nodeIds.has(link.sourceId), `dangling sourceId: ${link.sourceId}`);
    assert.ok(nodeIds.has(link.targetId), `dangling targetId: ${link.targetId}`);
  }

  const studioLegend = data.legendItems.find((item) => item.key === '__studio__');
  assert.deepEqual(studioLegend, {
    key: '__studio__',
    label: 'Studio 出站作品',
    color: studioNode.color,
    count: 1,
    isStudio: true,
  });

  assert.ok(
    computePlanetSearchMatches(data.nodes, 'agent-memory-video').includes(
      'studio:agent-memory-video'
    )
  );
  assert.ok(
    computePlanetSearchMatches(data.nodes, '长视频').includes(
      'studio:agent-memory-video'
    )
  );
});

function assertNoDanglingEdges(data: {
  nodes: Array<{ id: string }>;
  links: Array<{ id: string; sourceId: string; targetId: string }>;
}) {
  const nodeIds = new Set(data.nodes.map((n) => n.id));
  for (const link of data.links) {
    assert.ok(nodeIds.has(link.sourceId), `dangling sourceId ${link.sourceId} on ${link.id}`);
    assert.ok(nodeIds.has(link.targetId), `dangling targetId ${link.targetId} on ${link.id}`);
  }
}

test('showStudioOutbound maintains zero-dangling-edge invariant across hop scoping, orphan filtering, spotlight, and timelapse', () => {
  const docs: KbDocSummary[] = [
    makeDoc('src-1', { layer: 'sources', mtimeMs: 100 }),
    makeDoc('wiki-hub', { layer: 'wiki', mtimeMs: 200 }),
    makeDoc('self-1', { layer: 'self', mtimeMs: 300 }),
    makeDoc('extra-2hop', { layer: 'wiki', mtimeMs: 400 }),
    makeDoc('extra-3hop', { layer: 'self', mtimeMs: 500 }),
    makeDoc('orphan-doc', { layer: 'wiki', mtimeMs: 600 }),
  ];
  const edges: KbEdge[] = [
    { id: 'e1', source: 'src-1', target: 'wiki-hub', kind: 'source' },
    { id: 'e2', source: 'wiki-hub', target: 'self-1', kind: 'related' },
    { id: 'e3', source: 'self-1', target: 'extra-2hop', kind: 'prereq' },
    { id: 'e4', source: 'extra-2hop', target: 'extra-3hop', kind: 'mention' },
  ];
  const studioOutbound: StudioOutboundGraphInput = {
    packets: [
      {
        slug: 'mixed-pack',
        title: 'Mixed Reach Packet',
        stage: 'article',
        basedOnDocIds: ['wiki-hub', 'extra-2hop', 'extra-3hop', 'non-existent'],
      },
      {
        slug: 'far-pack',
        title: 'Far Only Packet',
        stage: 'brief',
        basedOnDocIds: ['extra-3hop'],
      },
      {
        slug: 'orphan-pack',
        title: 'Orphan Packet',
        stage: 'idea',
        basedOnDocIds: ['orphan-doc'],
      },
    ],
  };

  // 1-hop around wiki-hub: only src-1, wiki-hub, self-1 in doc scope -> mixed-pack links ONLY to wiki-hub
  const oneHop = buildPlanetGraphData(
    {
      docs,
      edges,
      enabledEdgeKinds: ALL_EDGES,
      focusHops: 1,
      centerId: 'wiki-hub',
      showTags: false,
      showOrphans: true,
      colorBy: 'layer',
      theme: 'paper',
      nodeSizeScale: 1,
      timelapseOrder: 'mtime',
      showStudioOutbound: true,
    },
    studioOutbound
  );
  assertNoDanglingEdges(oneHop);
  assert.equal(oneHop.nodes.some((n) => n.id === 'studio:mixed-pack'), true);
  assert.equal(oneHop.nodes.some((n) => n.id === 'studio:far-pack'), false);
  assert.equal(oneHop.nodes.some((n) => n.id === 'studio:orphan-pack'), false);
  assert.deepEqual(
    oneHop.links.filter((l) => l.kind === 'studio').map((l) => `${l.sourceId}->${l.targetId}`),
    ['wiki-hub->studio:mixed-pack']
  );

  // 2-hop around wiki-hub: extra-2hop enters scope, extra-3hop remains out of scope
  const twoHop = buildPlanetGraphData(
    {
      docs,
      edges,
      enabledEdgeKinds: ALL_EDGES,
      focusHops: 2,
      centerId: 'wiki-hub',
      showTags: false,
      showOrphans: true,
      colorBy: 'layer',
      theme: 'paper',
      nodeSizeScale: 1,
      timelapseOrder: 'mtime',
      showStudioOutbound: true,
    },
    studioOutbound
  );
  assertNoDanglingEdges(twoHop);
  assert.deepEqual(
    twoHop.links
      .filter((l) => l.kind === 'studio')
      .map((l) => `${l.sourceId}->${l.targetId}`)
      .sort(),
    ['extra-2hop->studio:mixed-pack', 'wiki-hub->studio:mixed-pack']
  );

  // 1-hop centered directly on a studio node scopes only to its resolved basedOn docs
  const studioCenterHop = buildPlanetGraphData(
    {
      docs,
      edges,
      enabledEdgeKinds: ALL_EDGES,
      focusHops: 1,
      centerId: 'studio:far-pack',
      showTags: false,
      showOrphans: true,
      colorBy: 'layer',
      theme: 'cosmos',
      nodeSizeScale: 1,
      timelapseOrder: 'mtime',
      showStudioOutbound: true,
    },
    studioOutbound
  );
  assertNoDanglingEdges(studioCenterHop);
  assert.deepEqual(
    new Set(studioCenterHop.nodes.map((n) => n.id)),
    new Set(['extra-3hop', 'studio:far-pack'])
  );

  // showOrphans: false excludes orphan-doc and orphan-pack without dangling edges
  const noOrphans = buildPlanetGraphData(
    {
      docs,
      edges,
      enabledEdgeKinds: ALL_EDGES,
      focusHops: 0,
      centerId: null,
      showTags: false,
      showOrphans: false,
      colorBy: 'layer',
      theme: 'cosmos',
      nodeSizeScale: 1,
      timelapseOrder: 'mtime',
      showStudioOutbound: true,
    },
    studioOutbound
  );
  assertNoDanglingEdges(noOrphans);
  assert.equal(noOrphans.nodes.some((n) => n.id === 'orphan-doc'), false);
  assert.equal(noOrphans.nodes.some((n) => n.id === 'studio:orphan-pack'), false);
  assert.equal(noOrphans.nodes.some((n) => n.id === 'studio:mixed-pack'), true);

  // Spotlight on studio node & doc node
  const studioSpotlight = computePlanetSpotlight('studio:mixed-pack', noOrphans.links);
  assert.equal(studioSpotlight.active, true);
  assert.deepEqual(
    studioSpotlight.neighborIds,
    new Set(['wiki-hub', 'extra-2hop', 'extra-3hop'])
  );
  assert.equal(studioSpotlight.incidentLinkIds.size, 3);

  const docSpotlight = computePlanetSpotlight('extra-3hop', noOrphans.links);
  assert.ok(docSpotlight.neighborIds.has('studio:mixed-pack'));
  assert.ok(docSpotlight.neighborIds.has('studio:far-pack'));

  // Timelapse progression across every step 0..maxDocRank has zero dangling links
  for (let step = 0; step <= noOrphans.maxDocRank; step++) {
    const vis = computeTimelapseVisibility(noOrphans.nodes, noOrphans.links, step);
    for (const link of noOrphans.links) {
      if (vis.visibleLinkIds.has(link.id)) {
        assert.ok(
          vis.visibleNodeIds.has(link.sourceId) && vis.visibleNodeIds.has(link.targetId),
          `dangling link at step ${step}: ${link.id}`
        );
      }
    }
  }

  // In noOrphans, mtime ranks: src-1 (0), wiki-hub (1), self-1 (2), extra-2hop (3), extra-3hop (4)
  // Step 1: only src-1 visible -> no studio nodes yet
  const step1 = computeTimelapseVisibility(noOrphans.nodes, noOrphans.links, 1);
  assert.equal(step1.visibleNodeIds.has('studio:mixed-pack'), false);
  assert.equal(step1.visibleNodeIds.has('studio:far-pack'), false);

  // Step 2: src-1 and wiki-hub visible -> studio:mixed-pack emerges with ONLY wiki-hub link
  const step2 = computeTimelapseVisibility(noOrphans.nodes, noOrphans.links, 2);
  assert.equal(step2.visibleNodeIds.has('studio:mixed-pack'), true);
  assert.equal(step2.visibleNodeIds.has('studio:far-pack'), false);
  assert.equal(step2.visibleLinkIds.has('studio-link:wiki-hub->studio:mixed-pack'), true);
  assert.equal(step2.visibleLinkIds.has('studio-link:extra-2hop->studio:mixed-pack'), false);

  // Step maxDocRank: all studio nodes & links visible
  const stepFull = computeTimelapseVisibility(
    noOrphans.nodes,
    noOrphans.links,
    noOrphans.maxDocRank
  );
  assert.equal(stepFull.visibleNodeIds.has('studio:mixed-pack'), true);
  assert.equal(stepFull.visibleNodeIds.has('studio:far-pack'), true);
  assert.equal(stepFull.visibleLinkIds.size, noOrphans.links.length);
});
