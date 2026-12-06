import { filterAndScopeGraph, type EdgeKindFilter } from './graph-utils';
import type {
  EdgeKind,
  KbDocSummary,
  KbEdge,
  KbLayer,
  MasteryLevel,
  ReviewStateFile,
} from './types';
import { ALL_LAYERS, EDGE_META, LAYER_META, MASTERY_META } from './ui-meta';

export type PlanetTheme = 'cosmos' | 'paper';
export type PlanetColorBy = 'layer' | 'domain' | 'mastery';
export type TimelapseOrder = 'mtime' | 'layer';
export type PlanetNodeKind = 'doc' | 'tag' | 'studio';
export type PlanetLinkKind = EdgeKind | 'tag' | 'studio';

export interface PlanetGraphConfig {
  theme: PlanetTheme;
  colorBy: PlanetColorBy;
  showTags: boolean;
  showOrphans: boolean;
  showArrows: boolean;
  showStarfield: boolean;
  showStudioOutbound: boolean;
  nodeSizeScale: number;
  linkThickness: number;
  textFadeThreshold: number;
  centerForce: number;
  repelForce: number;
  linkForce: number;
  linkDistance: number;
}

export interface PlanetNode {
  id: string;
  kind: PlanetNodeKind;
  label: string;
  doc?: KbDocSummary;
  tag?: string;
  isStudioOutbound?: boolean;
  studioPacket?: StudioOutboundPacketInput;
  layer?: KbLayer;
  domain?: string;
  mastery?: MasteryLevel;
  degree: number;
  radius: number;
  isHub: boolean;
  mtimeMs: number;
  timelineRank: number;
  color: string;
}

export interface PlanetLink {
  id: string;
  sourceId: string;
  targetId: string;
  kind: PlanetLinkKind;
  color: string;
  dashed: boolean;
}

export interface StudioOutboundPacketInput {
  slug: string;
  title: string;
  stage?: string;
  basedOnDocIds: string[];
  updatedAt?: string;
}

export interface StudioOutboundGraphInput {
  packets: StudioOutboundPacketInput[];
}

export interface PlanetLegendItem {
  key: string;
  label: string;
  color: string;
  count: number;
  isTag?: boolean;
  isStudio?: boolean;
}

export interface PlanetGraphData {
  nodes: PlanetNode[];
  links: PlanetLink[];
  edgeCountsByKind: Record<EdgeKind, number>;
  docCount: number;
  tagCount: number;
  studioCount: number;
  maxDocRank: number;
  legendItems: PlanetLegendItem[];
}

export interface PlanetSpotlightState {
  active: boolean;
  focusId: string | null;
  neighborIds: Set<string>;
  incidentLinkIds: Set<string>;
}

export interface PlanetCamera {
  x: number;
  y: number;
  k: number;
}

export interface PlanetPositionedNode {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface PlanetPalette {
  theme: PlanetTheme;
  bgInner: string;
  bgMid: string;
  bgOuter: string;
  starColor: string;
  linkBase: string;
  linkMuted: string;
  labelColor: string;
  labelHalo: string;
  ringHighlight: string;
  tagColor: string;
  tagCore: string;
  studioColor: string;
  studioCore: string;
  layerColors: Record<KbLayer, string>;
  masteryColors: Record<MasteryLevel, string>;
  edgeColors: Record<PlanetLinkKind, string>;
}

export const PLANET_GRAPH_STORAGE_KEY = 'second-brain:planet-graph-config:v1';

export const DEFAULT_PLANET_CONFIG: PlanetGraphConfig = {
  theme: 'paper',
  colorBy: 'layer',
  showTags: false,
  showOrphans: true,
  showArrows: false,
  showStarfield: true,
  showStudioOutbound: false,
  nodeSizeScale: 0.4,
  linkThickness: 1.0,
  textFadeThreshold: 0.75,
  centerForce: 0.08,
  repelForce: 240,
  linkForce: 0.45,
  linkDistance: 92,
};

export const PLANET_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  description: string;
  patch: Partial<PlanetGraphConfig>;
}> = [
  {
    id: 'obsidian-classic',
    label: '经典星海',
    description: 'Obsidian 原味深空星空与均衡力场',
    patch: {
      theme: 'cosmos',
      showArrows: false,
      showStarfield: true,
      nodeSizeScale: 1.0,
      linkThickness: 1.0,
      textFadeThreshold: 0.75,
      centerForce: 0.08,
      repelForce: 240,
      linkForce: 0.45,
      linkDistance: 92,
    },
  },
  {
    id: 'dense-cluster',
    label: '星团聚类',
    description: '更强连线引力与紧凑距，强化星团聚合感',
    patch: {
      theme: 'cosmos',
      showArrows: false,
      showStarfield: true,
      nodeSizeScale: 0.95,
      linkThickness: 1.1,
      textFadeThreshold: 0.85,
      centerForce: 0.14,
      repelForce: 170,
      linkForce: 0.75,
      linkDistance: 66,
    },
  },
  {
    id: 'expanded-web',
    label: '舒展星网',
    description: '更大斥力与长连线，放宽标题显现阈值便于阅读',
    patch: {
      theme: 'cosmos',
      showArrows: true,
      showStarfield: true,
      nodeSizeScale: 1.1,
      linkThickness: 0.95,
      textFadeThreshold: 0.45,
      centerForce: 0.04,
      repelForce: 420,
      linkForce: 0.3,
      linkDistance: 136,
    },
  },
  {
    id: 'light-notebook',
    label: '浅色笔记',
    description: '与实验室笔记浅色画风一体的白昼模式',
    patch: {
      theme: 'paper',
      showArrows: true,
      showStarfield: false,
      nodeSizeScale: 1.0,
      linkThickness: 1.05,
      textFadeThreshold: 0.65,
      centerForce: 0.08,
      repelForce: 250,
      linkForce: 0.45,
      linkDistance: 96,
    },
  },
];

const THEMES = new Set<PlanetTheme>(['cosmos', 'paper']);
const COLOR_BYS = new Set<PlanetColorBy>(['layer', 'domain', 'mastery']);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pickEnum<T extends string>(
  value: unknown,
  allowed: Set<T>,
  fallback: T
): T {
  return typeof value === 'string' && allowed.has(value as T)
    ? (value as T)
    : fallback;
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return clamp(value, min, max);
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Validates and clamps a potentially untrusted planet graph configuration object.
 */
export function sanitizePlanetConfig(raw: unknown): PlanetGraphConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_PLANET_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  return {
    theme: pickEnum(obj.theme, THEMES, DEFAULT_PLANET_CONFIG.theme),
    colorBy: pickEnum(obj.colorBy, COLOR_BYS, DEFAULT_PLANET_CONFIG.colorBy),
    showTags: pickBoolean(obj.showTags, DEFAULT_PLANET_CONFIG.showTags),
    showOrphans: pickBoolean(obj.showOrphans, DEFAULT_PLANET_CONFIG.showOrphans),
    showArrows: pickBoolean(obj.showArrows, DEFAULT_PLANET_CONFIG.showArrows),
    showStarfield: pickBoolean(obj.showStarfield, DEFAULT_PLANET_CONFIG.showStarfield),
    showStudioOutbound: pickBoolean(
      obj.showStudioOutbound,
      DEFAULT_PLANET_CONFIG.showStudioOutbound
    ),
    nodeSizeScale: clampNumber(
      obj.nodeSizeScale,
      0.4,
      1.8,
      DEFAULT_PLANET_CONFIG.nodeSizeScale
    ),
    linkThickness: clampNumber(
      obj.linkThickness,
      0.5,
      2.5,
      DEFAULT_PLANET_CONFIG.linkThickness
    ),
    textFadeThreshold: clampNumber(
      obj.textFadeThreshold,
      0.25,
      2.2,
      DEFAULT_PLANET_CONFIG.textFadeThreshold
    ),
    centerForce: clampNumber(
      obj.centerForce,
      0.01,
      0.35,
      DEFAULT_PLANET_CONFIG.centerForce
    ),
    repelForce: clampNumber(
      obj.repelForce,
      60,
      700,
      DEFAULT_PLANET_CONFIG.repelForce
    ),
    linkForce: clampNumber(
      obj.linkForce,
      0.05,
      1.2,
      DEFAULT_PLANET_CONFIG.linkForce
    ),
    linkDistance: clampNumber(
      obj.linkDistance,
      40,
      220,
      DEFAULT_PLANET_CONFIG.linkDistance
    ),
  };
}

const KNOWN_DOMAIN_COLORS: Record<string, { cosmos: string; paper: string }> = {
  'ai-agent': { cosmos: '#60a5fa', paper: '#2563eb' },
  'frontend-fullstack': { cosmos: '#34d399', paper: '#059669' },
  'interview-practice': { cosmos: '#fbbf24', paper: '#d97706' },
  algorithms: { cosmos: '#f472b6', paper: '#db2777' },
  career: { cosmos: '#a78bfa', paper: '#7c3aed' },
};

/**
 * Returns a deterministic, high-contrast color for a knowledge domain.
 */
export function getDomainColor(domain: string, theme: PlanetTheme): string {
  const known = KNOWN_DOMAIN_COLORS[domain];
  if (known) return known[theme];

  let hash = 2166136261;
  for (let i = 0; i < domain.length; i++) {
    hash ^= domain.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = Math.abs(hash) % 360;
  return theme === 'cosmos'
    ? `hsl(${hue}, 76%, 66%)`
    : `hsl(${hue}, 68%, 44%)`;
}

/**
 * Resolves the cohesive theme palette for Cosmos (dark starfield) or Paper (light).
 */
export function resolvePlanetPalette(theme: PlanetTheme): PlanetPalette {
  if (theme === 'paper') {
    return {
      theme: 'paper',
      bgInner: '#ffffff',
      bgMid: '#f8fafc',
      bgOuter: '#eef2f7',
      starColor: 'rgba(100, 116, 139, 0.14)',
      linkBase: 'rgba(100, 116, 139, 0.36)',
      linkMuted: 'rgba(148, 163, 184, 0.14)',
      labelColor: '#0f172a',
      labelHalo: 'rgba(255, 255, 255, 0.92)',
      ringHighlight: '#1d4ed8',
      tagColor: '#db2777',
      tagCore: '#fdf2f8',
      studioColor: '#0891b2',
      studioCore: '#ecfeff',
      layerColors: {
        sources: LAYER_META.sources.barColor,
        wiki: LAYER_META.wiki.barColor,
        self: LAYER_META.self.barColor,
        spaces: LAYER_META.spaces.barColor,
      },
      masteryColors: {
        strong: MASTERY_META.strong.dotColor,
        partial: MASTERY_META.partial.dotColor,
        gap: MASTERY_META.gap.dotColor,
        untested: MASTERY_META.untested.dotColor,
      },
      edgeColors: {
        source: EDGE_META.source.color,
        prereq: EDGE_META.prereq.color,
        related: EDGE_META.related.color,
        mention: EDGE_META.mention.color,
        tag: '#db2777',
        studio: '#0891b2',
      },
    };
  }

  return {
    theme: 'cosmos',
    bgInner: '#111a33',
    bgMid: '#0a0f1f',
    bgOuter: '#060912',
    starColor: 'rgba(226, 232, 240, 0.52)',
    linkBase: 'rgba(148, 163, 184, 0.28)',
    linkMuted: 'rgba(71, 85, 105, 0.12)',
    labelColor: '#f1f5f9',
    labelHalo: 'rgba(6, 9, 18, 0.9)',
    ringHighlight: '#38bdf8',
    tagColor: '#f472b6',
    tagCore: '#1e1b2e',
    studioColor: '#22d3ee',
    studioCore: '#082f49',
    layerColors: {
      sources: '#fbbf24',
      wiki: '#60a5fa',
      self: '#34d399',
      spaces: '#a78bfa',
    },
    masteryColors: {
      strong: '#34d399',
      partial: '#fbbf24',
      gap: '#f87171',
      untested: '#94a3b8',
    },
    edgeColors: {
      source: '#fbbf24',
      prereq: '#60a5fa',
      related: '#34d399',
      mention: '#94a3b8',
      tag: '#f472b6',
      studio: '#22d3ee',
    },
  };
}

export interface BuildPlanetGraphParams {
  docs: KbDocSummary[];
  edges: KbEdge[];
  reviewState?: ReviewStateFile | null;
  enabledEdgeKinds: EdgeKindFilter;
  focusHops: 0 | 1 | 2;
  centerId: string | null;
  showTags: boolean;
  showOrphans: boolean;
  colorBy: PlanetColorBy;
  theme: PlanetTheme;
  nodeSizeScale: number;
  timelapseOrder: TimelapseOrder;
  minTagDocs?: number;
  showStudioOutbound?: boolean;
  studioOutbound?: StudioOutboundGraphInput | null;
}

const MASTERY_ORDER: readonly MasteryLevel[] = ['strong', 'partial', 'gap', 'untested'];

/**
 * Builds the planet constellation graph (document planets, optional shared tag
 * gravity hubs, radii, colors, ordinal timelapse ranks, and legend metadata).
 */
export function buildPlanetGraphData(
  params: BuildPlanetGraphParams,
  studioOutboundArg?: StudioOutboundGraphInput | null
): PlanetGraphData {
  const {
    docs,
    edges,
    reviewState,
    enabledEdgeKinds,
    focusHops,
    centerId,
    showTags,
    showOrphans,
    colorBy,
    theme,
    nodeSizeScale,
    timelapseOrder,
    minTagDocs,
    showStudioOutbound = false,
  } = params;

  const effectiveStudioOutbound = showStudioOutbound
    ? (studioOutboundArg ?? params.studioOutbound ?? null)
    : null;

  const palette = resolvePlanetPalette(theme);
  const { scopedDocs, scopedEdges, edgeCountsByKind, preservedSeedDocIds } =
    resolveScopedSubgraph(
      docs,
      edges,
      focusHops,
      centerId,
      enabledEdgeKinds,
      effectiveStudioOutbound
    );

  const docLinks: PlanetLink[] = scopedEdges.map((edge) => ({
    id: edge.id,
    sourceId: edge.source,
    targetId: edge.target,
    kind: edge.kind,
    color: palette.edgeColors[edge.kind],
    dashed: edge.kind === 'mention',
  }));

  const tagDocMap = new Map<string, string[]>();
  const tagLinks: PlanetLink[] = [];

  if (showTags && scopedDocs.length > 0) {
    for (const doc of scopedDocs) {
      const seen = new Set<string>();
      for (const rawTag of doc.tags) {
        const normalized = rawTag.trim().toLowerCase();
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        const list = tagDocMap.get(normalized) ?? [];
        list.push(doc.id);
        tagDocMap.set(normalized, list);
      }
    }

    const threshold = minTagDocs ?? (scopedDocs.length <= 15 ? 1 : 2);
    for (const [tag, linkedIds] of tagDocMap.entries()) {
      if (linkedIds.length < threshold) {
        tagDocMap.delete(tag);
        continue;
      }
      const tagNodeId = `tag:${tag}`;
      for (const docId of linkedIds) {
        tagLinks.push({
          id: `tag-link:${docId}->${tag}`,
          sourceId: docId,
          targetId: tagNodeId,
          kind: 'tag',
          color: palette.tagColor,
          dashed: true,
        });
      }
    }
  }

  const preDegree = new Map<string, number>();
  for (const doc of scopedDocs) preDegree.set(doc.id, 0);
  for (const tag of tagDocMap.keys()) preDegree.set(`tag:${tag}`, 0);

  for (const link of [...docLinks, ...tagLinks]) {
    preDegree.set(link.sourceId, (preDegree.get(link.sourceId) ?? 0) + 1);
    preDegree.set(link.targetId, (preDegree.get(link.targetId) ?? 0) + 1);
  }

  const survivingDocs = showOrphans
    ? scopedDocs
    : scopedDocs.filter(
        (doc) =>
          (preDegree.get(doc.id) ?? 0) > 0 ||
          doc.id === centerId ||
          preservedSeedDocIds.has(doc.id)
      );
  const survivingDocIds = new Set(survivingDocs.map((d) => d.id));

  const survivingTags = new Map<string, string[]>();
  for (const [tag, linkedIds] of tagDocMap.entries()) {
    const kept = linkedIds.filter((id) => survivingDocIds.has(id));
    if (kept.length > 0) {
      survivingTags.set(tag, kept);
    }
  }

  const survivingNodeIds = new Set<string>(survivingDocIds);
  for (const tag of survivingTags.keys()) {
    survivingNodeIds.add(`tag:${tag}`);
  }

  const studioPlan = buildStudioOutboundPlan(
    effectiveStudioOutbound,
    survivingDocIds,
    centerId,
    focusHops,
    palette
  );
  for (const entry of studioPlan.entries) {
    survivingNodeIds.add(entry.nodeId);
  }

  const links = [...docLinks, ...tagLinks, ...studioPlan.links].filter(
    (l) => survivingNodeIds.has(l.sourceId) && survivingNodeIds.has(l.targetId)
  );

  const degreeMap = new Map<string, number>();
  for (const id of survivingNodeIds) degreeMap.set(id, 0);
  for (const l of links) {
    degreeMap.set(l.sourceId, (degreeMap.get(l.sourceId) ?? 0) + 1);
    degreeMap.set(l.targetId, (degreeMap.get(l.targetId) ?? 0) + 1);
  }

  const orderedDocs = [...survivingDocs].sort((a, b) => {
    if (timelapseOrder === 'layer') {
      return (
        ALL_LAYERS.indexOf(a.layer) - ALL_LAYERS.indexOf(b.layer) ||
        a.domain.localeCompare(b.domain) ||
        a.mtimeMs - b.mtimeMs ||
        a.id.localeCompare(b.id)
      );
    }
    return a.mtimeMs - b.mtimeMs || a.id.localeCompare(b.id);
  });

  const docRankMap = new Map<string, number>();
  orderedDocs.forEach((doc, index) => {
    docRankMap.set(doc.id, index);
  });

  const docNodes: PlanetNode[] = survivingDocs.map((doc) => {
    const degree = degreeMap.get(doc.id) ?? 0;
    const mastery = reviewState?.docs[doc.id]?.mastery ?? 'untested';
    let color = palette.layerColors[doc.layer];
    if (colorBy === 'domain') {
      color = getDomainColor(doc.domain, theme);
    } else if (colorBy === 'mastery') {
      color = palette.masteryColors[mastery];
    }

    return {
      id: doc.id,
      kind: 'doc',
      label: doc.title,
      doc,
      layer: doc.layer,
      domain: doc.domain,
      mastery,
      degree,
      radius: clamp((4.5 + Math.sqrt(degree) * 2.4) * nodeSizeScale, 2, 28),
      isHub: degree >= 10 || doc.relPath.includes('/_maps/'),
      mtimeMs: doc.mtimeMs,
      timelineRank: docRankMap.get(doc.id) ?? 0,
      color,
    };
  });

  const tagNodes: PlanetNode[] = Array.from(survivingTags.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tag, linkedIds]) => {
      const id = `tag:${tag}`;
      const degree = degreeMap.get(id) ?? linkedIds.length;
      let earliestRank = Number.MAX_SAFE_INTEGER;
      let earliestMtime = Number.MAX_SAFE_INTEGER;
      for (const docId of linkedIds) {
        const rank = docRankMap.get(docId) ?? 0;
        if (rank < earliestRank) earliestRank = rank;
      }
      if (!Number.isFinite(earliestRank) || earliestRank === Number.MAX_SAFE_INTEGER) {
        earliestRank = 0;
      }
      earliestMtime = orderedDocs[earliestRank]?.mtimeMs ?? 0;

      return {
        id,
        kind: 'tag',
        label: `#${tag}`,
        tag,
        degree,
        radius: clamp((3.6 + Math.sqrt(degree) * 1.35) * nodeSizeScale, 1.5, 16),
        isHub: false,
        mtimeMs: earliestMtime,
        timelineRank: earliestRank,
        color: palette.tagColor,
      };
    });

  const studioNodes: PlanetNode[] = studioPlan.entries.map((entry) => {
    const degree = degreeMap.get(entry.nodeId) ?? entry.resolvedSourceIds.length;
    const { rank: earliestRank, mtimeMs: earliestMtime } = resolveEarliestDocTiming(
      entry.resolvedSourceIds,
      docRankMap,
      orderedDocs
    );
    const updatedMs = entry.packet.updatedAt
      ? Date.parse(entry.packet.updatedAt)
      : Number.NaN;

    return {
      id: entry.nodeId,
      kind: 'studio',
      label: entry.packet.title,
      isStudioOutbound: true,
      studioPacket: entry.packet,
      degree,
      radius: clamp((4.8 + Math.sqrt(degree) * 2.1) * nodeSizeScale, 2.5, 24),
      isHub: false,
      mtimeMs: Number.isFinite(updatedMs) ? updatedMs : earliestMtime,
      timelineRank: earliestRank,
      color: palette.studioColor,
    };
  });

  const legendItems = buildLegendItems(
    docNodes,
    tagNodes.length,
    studioNodes.length,
    colorBy,
    theme,
    palette
  );

  return {
    nodes: [...docNodes, ...tagNodes, ...studioNodes],
    links,
    edgeCountsByKind,
    docCount: docNodes.length,
    tagCount: tagNodes.length,
    studioCount: studioNodes.length,
    maxDocRank: docNodes.length,
    legendItems,
  };
}

interface StudioOutboundPlanEntry {
  nodeId: string;
  packet: StudioOutboundPacketInput;
  resolvedSourceIds: string[];
}

function expandDocIdsOneHop(
  seedIds: ReadonlySet<string>,
  candidateEdges: KbEdge[]
): Set<string> {
  const expanded = new Set<string>(seedIds);
  for (const edge of candidateEdges) {
    if (seedIds.has(edge.source)) expanded.add(edge.target);
    if (seedIds.has(edge.target)) expanded.add(edge.source);
  }
  return expanded;
}

function countSubgraphEdgesByKind(edges: KbEdge[]): Record<EdgeKind, number> {
  const counts: Record<EdgeKind, number> = {
    source: 0,
    prereq: 0,
    related: 0,
    mention: 0,
  };
  for (const edge of edges) {
    counts[edge.kind] += 1;
  }
  return counts;
}

function resolveScopedSubgraph(
  docs: KbDocSummary[],
  edges: KbEdge[],
  focusHops: 0 | 1 | 2,
  centerId: string | null,
  enabledEdgeKinds: EdgeKindFilter,
  studioOutbound: StudioOutboundGraphInput | null
): {
  scopedDocs: KbDocSummary[];
  scopedEdges: KbEdge[];
  edgeCountsByKind: Record<EdgeKind, number>;
  preservedSeedDocIds: Set<string>;
} {
  if (focusHops > 0 && centerId && centerId.startsWith('studio:') && studioOutbound) {
    const slug = centerId.slice('studio:'.length);
    const matchedPacket = studioOutbound.packets.find((p) => p?.slug?.trim() === slug);
    if (matchedPacket) {
      const allowedIds = new Set(docs.map((d) => d.id));
      const seedDocIds = new Set<string>();
      for (const id of matchedPacket.basedOnDocIds ?? []) {
        if (typeof id === 'string' && allowedIds.has(id)) {
          seedDocIds.add(id);
        }
      }

      if (seedDocIds.size === 0) {
        return {
          scopedDocs: [],
          scopedEdges: [],
          edgeCountsByKind: { source: 0, prereq: 0, related: 0, mention: 0 },
          preservedSeedDocIds: seedDocIds,
        };
      }

      const allowedEdges = edges.filter(
        (e) => allowedIds.has(e.source) && allowedIds.has(e.target)
      );
      const enabledAllowedEdges = allowedEdges.filter((e) => enabledEdgeKinds[e.kind]);

      const allKindsDocIds =
        focusHops === 1 ? seedDocIds : expandDocIdsOneHop(seedDocIds, allowedEdges);
      const enabledDocIds =
        focusHops === 1 ? seedDocIds : expandDocIdsOneHop(seedDocIds, enabledAllowedEdges);

      return {
        scopedDocs: docs.filter((d) => enabledDocIds.has(d.id)),
        scopedEdges: enabledAllowedEdges.filter(
          (e) => enabledDocIds.has(e.source) && enabledDocIds.has(e.target)
        ),
        edgeCountsByKind: countSubgraphEdgesByKind(
          allowedEdges.filter(
            (e) => allKindsDocIds.has(e.source) && allKindsDocIds.has(e.target)
          )
        ),
        preservedSeedDocIds: seedDocIds,
      };
    }
  }

  const scoped = filterAndScopeGraph(docs, edges, focusHops, centerId, enabledEdgeKinds);
  return {
    scopedDocs: scoped.scopedDocs,
    scopedEdges: scoped.scopedEdges,
    edgeCountsByKind: scoped.edgeCountsByKind,
    preservedSeedDocIds: new Set<string>(),
  };
}

function buildStudioOutboundPlan(
  studioOutbound: StudioOutboundGraphInput | null,
  survivingDocIds: Set<string>,
  centerId: string | null,
  focusHops: 0 | 1 | 2,
  palette: PlanetPalette
): { entries: StudioOutboundPlanEntry[]; links: PlanetLink[] } {
  if (!studioOutbound || !Array.isArray(studioOutbound.packets)) {
    return { entries: [], links: [] };
  }

  const restrictToCenterStudio =
    focusHops === 1 && Boolean(centerId && centerId.startsWith('studio:'));
  const seenSlugs = new Set<string>();
  const entries: StudioOutboundPlanEntry[] = [];
  const links: PlanetLink[] = [];

  for (const packet of studioOutbound.packets) {
    const slug = typeof packet?.slug === 'string' ? packet.slug.trim() : '';
    if (!slug || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);

    const nodeId = `studio:${slug}`;
    if (restrictToCenterStudio && nodeId !== centerId) {
      continue;
    }
    const seenSources = new Set<string>();
    const resolvedSourceIds: string[] = [];

    for (const docId of packet.basedOnDocIds ?? []) {
      if (typeof docId !== 'string' || seenSources.has(docId)) continue;
      seenSources.add(docId);
      if (survivingDocIds.has(docId)) {
        resolvedSourceIds.push(docId);
      }
    }

    if (resolvedSourceIds.length === 0 && centerId !== nodeId) {
      continue;
    }

    const title =
      typeof packet.title === 'string' && packet.title.trim().length > 0
        ? packet.title.trim()
        : slug;

    entries.push({
      nodeId,
      packet: {
        slug,
        title,
        stage: packet.stage,
        basedOnDocIds: resolvedSourceIds,
        updatedAt: packet.updatedAt,
      },
      resolvedSourceIds,
    });

    for (const docId of resolvedSourceIds) {
      links.push({
        id: `studio-link:${docId}->${nodeId}`,
        sourceId: docId,
        targetId: nodeId,
        kind: 'studio',
        color: palette.studioColor,
        dashed: true,
      });
    }
  }

  return { entries, links };
}

function resolveEarliestDocTiming(
  docIds: string[],
  docRankMap: Map<string, number>,
  orderedDocs: KbDocSummary[]
): { rank: number; mtimeMs: number } {
  if (docIds.length === 0 || orderedDocs.length === 0) {
    return { rank: 0, mtimeMs: 0 };
  }
  let earliestRank = Number.MAX_SAFE_INTEGER;
  for (const docId of docIds) {
    const rank = docRankMap.get(docId) ?? 0;
    if (rank < earliestRank) earliestRank = rank;
  }
  if (!Number.isFinite(earliestRank) || earliestRank === Number.MAX_SAFE_INTEGER) {
    earliestRank = 0;
  }
  return {
    rank: earliestRank,
    mtimeMs: orderedDocs[earliestRank]?.mtimeMs ?? 0,
  };
}

function buildLegendItems(
  docNodes: PlanetNode[],
  tagCount: number,
  studioCount: number,
  colorBy: PlanetColorBy,
  theme: PlanetTheme,
  palette: PlanetPalette
): PlanetLegendItem[] {
  const items: PlanetLegendItem[] = [];

  if (colorBy === 'layer') {
    const counts = new Map<KbLayer, number>();
    for (const node of docNodes) {
      if (node.layer) counts.set(node.layer, (counts.get(node.layer) ?? 0) + 1);
    }
    for (const layer of ALL_LAYERS) {
      const count = counts.get(layer) ?? 0;
      if (count > 0) {
        items.push({
          key: layer,
          label: LAYER_META[layer].shortLabel,
          color: palette.layerColors[layer],
          count,
        });
      }
    }
  } else if (colorBy === 'domain') {
    const counts = new Map<string, number>();
    for (const node of docNodes) {
      if (node.domain) counts.set(node.domain, (counts.get(node.domain) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    );
    for (const [domain, count] of sorted) {
      items.push({
        key: domain,
        label: domain,
        color: getDomainColor(domain, theme),
        count,
      });
    }
  } else {
    const counts = new Map<MasteryLevel, number>();
    for (const node of docNodes) {
      if (node.mastery) counts.set(node.mastery, (counts.get(node.mastery) ?? 0) + 1);
    }
    for (const mastery of MASTERY_ORDER) {
      const count = counts.get(mastery) ?? 0;
      if (count > 0) {
        items.push({
          key: mastery,
          label: MASTERY_META[mastery].label,
          color: palette.masteryColors[mastery],
          count,
        });
      }
    }
  }

  if (tagCount > 0) {
    items.push({
      key: '__tag__',
      label: '标签引力',
      color: palette.tagColor,
      count: tagCount,
      isTag: true,
    });
  }

  if (studioCount > 0) {
    items.push({
      key: '__studio__',
      label: 'Studio 出站作品',
      color: palette.studioColor,
      count: studioCount,
      isStudio: true,
    });
  }

  return items;
}

/**
 * Computes 1-hop spotlight membership (center node, direct neighbors, incident links)
 * across both document and tag links.
 */
export function computePlanetSpotlight(
  focusId: string | null,
  links: PlanetLink[]
): PlanetSpotlightState {
  if (!focusId) {
    return {
      active: false,
      focusId: null,
      neighborIds: new Set<string>(),
      incidentLinkIds: new Set<string>(),
    };
  }

  const neighborIds = new Set<string>();
  const incidentLinkIds = new Set<string>();

  for (const link of links) {
    if (link.sourceId === focusId) {
      incidentLinkIds.add(link.id);
      if (link.targetId !== focusId) neighborIds.add(link.targetId);
    } else if (link.targetId === focusId) {
      incidentLinkIds.add(link.id);
      if (link.sourceId !== focusId) neighborIds.add(link.sourceId);
    }
  }

  return {
    active: true,
    focusId,
    neighborIds,
    incidentLinkIds,
  };
}

/**
 * Ranks planet nodes matching the search query by relevance:
 * exact/prefix label > label substring > tags > domain/relPath > excerpt.
 */
export function computePlanetSearchMatches(
  nodes: PlanetNode[],
  query: string
): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const scored: Array<{ node: PlanetNode; score: number }> = [];

  for (const node of nodes) {
    const labelLower = node.label.toLowerCase();
    let score = 0;

    if (labelLower === q) {
      score += 120;
    } else if (labelLower.startsWith(q)) {
      score += 100;
    } else if (labelLower.includes(q)) {
      score += 60;
    }

    if (node.kind === 'doc' && node.doc) {
      const tags = node.doc.tags;
      if (tags.some((t) => t.toLowerCase() === q)) {
        score += 55;
      } else if (tags.some((t) => t.toLowerCase().includes(q))) {
        score += 45;
      }

      if (
        node.doc.domain.toLowerCase().includes(q) ||
        node.doc.relPath.toLowerCase().includes(q)
      ) {
        score += 30;
      }

      if (node.doc.excerpt.toLowerCase().includes(q)) {
        score += 15;
      }
    } else if (node.kind === 'tag' && node.tag) {
      if (node.tag.toLowerCase() === q) {
        score += 95;
      } else if (node.tag.toLowerCase().includes(q)) {
        score += 55;
      }
    } else if (node.kind === 'studio' && node.studioPacket) {
      const slugLower = node.studioPacket.slug.toLowerCase();
      if (slugLower === q) {
        score += 95;
      } else if (slugLower.includes(q)) {
        score += 55;
      }
      if (node.studioPacket.stage?.toLowerCase().includes(q)) {
        score += 25;
      }
    }

    if (score > 0) {
      scored.push({ node, score });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.node.degree - a.node.degree ||
      a.node.label.localeCompare(b.node.label, 'zh-CN')
  );

  return scored.map((item) => item.node.id);
}

/**
 * Computes the visible subset of nodes and links at a given Timelapse ordinal limit
 * without leaving dangling edges or orphan tag nodes.
 */
export function computeTimelapseVisibility(
  nodes: PlanetNode[],
  links: PlanetLink[],
  docLimit: number
): {
  visibleNodeIds: Set<string>;
  visibleLinkIds: Set<string>;
  latestDoc: PlanetNode | null;
} {
  const limit = Math.max(0, Math.floor(docLimit));
  const visibleDocIds = new Set<string>();
  let latestDoc: PlanetNode | null = null;

  for (const node of nodes) {
    if (node.kind === 'doc' && node.timelineRank < limit) {
      visibleDocIds.add(node.id);
      if (node.timelineRank === limit - 1) {
        latestDoc = node;
      }
    }
  }

  const visibleNodeIds = new Set<string>(visibleDocIds);

  // Reveal tag and studio outbound nodes once at least one of their linked docs has emerged.
  for (const link of links) {
    if (link.kind === 'tag') {
      if (visibleDocIds.has(link.sourceId) && link.targetId.startsWith('tag:')) {
        visibleNodeIds.add(link.targetId);
      } else if (visibleDocIds.has(link.targetId) && link.sourceId.startsWith('tag:')) {
        visibleNodeIds.add(link.sourceId);
      }
    } else if (link.kind === 'studio') {
      if (visibleDocIds.has(link.sourceId) && link.targetId.startsWith('studio:')) {
        visibleNodeIds.add(link.targetId);
      } else if (visibleDocIds.has(link.targetId) && link.sourceId.startsWith('studio:')) {
        visibleNodeIds.add(link.sourceId);
      }
    }
  }

  const visibleLinkIds = new Set<string>();
  for (const link of links) {
    if (visibleNodeIds.has(link.sourceId) && visibleNodeIds.has(link.targetId)) {
      visibleLinkIds.add(link.id);
    }
  }

  return { visibleNodeIds, visibleLinkIds, latestDoc };
}

export function screenToWorld(
  sx: number,
  sy: number,
  camera: PlanetCamera
): { x: number; y: number } {
  const k = Math.max(camera.k, 0.001);
  return {
    x: (sx - camera.x) / k,
    y: (sy - camera.y) / k,
  };
}

export function worldToScreen(
  wx: number,
  wy: number,
  camera: PlanetCamera
): { x: number; y: number } {
  return {
    x: wx * camera.k + camera.x,
    y: wy * camera.k + camera.y,
  };
}

/**
 * Finds the topmost / closest planet node under world coordinates `(wx, wy)`,
 * enlarging the hit target gracefully when zoomed out.
 */
export function hitTestPlanetNode(
  wx: number,
  wy: number,
  nodes: PlanetPositionedNode[],
  zoom: number
): string | null {
  const minHitRadius = 10 / Math.max(zoom, 0.25);
  let bestId: string | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    const hitRadius = Math.max(node.radius + 4, minHitRadius);
    const dx = wx - node.x;
    const dy = wy - node.y;
    const distSq = dx * dx + dy * dy;
    if (distSq <= hitRadius * hitRadius && distSq < bestDistSq) {
      bestDistSq = distSq;
      bestId = node.id;
    }
  }

  return bestId;
}

/**
 * Computes a centered camera transform framing all provided planet nodes inside
 * a viewport of `(width, height)` with uniform padding.
 */
export function computeFitCamera(
  nodes: PlanetPositionedNode[],
  width: number,
  height: number,
  padding = 48
): PlanetCamera {
  if (width <= 0 || height <= 0) {
    return { x: 0, y: 0, k: 1 };
  }
  if (nodes.length === 0) {
    return { x: width / 2, y: height / 2, k: 1 };
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const n of nodes) {
    minX = Math.min(minX, n.x - n.radius);
    maxX = Math.max(maxX, n.x + n.radius);
    minY = Math.min(minY, n.y - n.radius);
    maxY = Math.max(maxY, n.y + n.radius);
  }

  const bboxW = Math.max(40, maxX - minX);
  const bboxH = Math.max(40, maxY - minY);
  const safePad = Math.min(padding, Math.min(width, height) * 0.25);
  const availW = Math.max(40, width - safePad * 2);
  const availH = Math.max(40, height - safePad * 2);

  const k = clamp(Math.min(availW / bboxW, availH / bboxH), 0.25, 2.2);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  return {
    x: width / 2 - cx * k,
    y: height / 2 - cy * k,
    k,
  };
}

export const MAX_PLANET_LABEL_CHARS = 10;

/**
 * Truncates a planet canvas label to at most `maxChars` Unicode characters,
 * appending an ellipsis when the original label exceeds the limit.
 */
export function truncatePlanetLabel(
  label: string,
  maxChars = MAX_PLANET_LABEL_CHARS
): string {
  const chars = Array.from(label);
  if (chars.length <= maxChars) return label;
  if (maxChars <= 0) return '…';
  return `${chars.slice(0, maxChars).join('')}…`;
}
