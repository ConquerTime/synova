import dagre from '@dagrejs/dagre';
import type { KbDocSummary, KbEdge, KbLayer } from './types';
import { ALL_LAYERS } from './ui-meta';

export type GraphLayoutMode = 'layered' | 'dagre';
export type GraphDirection = 'TB' | 'LR' | 'BT' | 'RL';
export type DagreRanker = 'network-simplex' | 'tight-tree' | 'longest-path';
export type DagreAlign = 'none' | 'UL' | 'UR' | 'DL' | 'DR';
export type LayerSortBy = 'domain' | 'degree' | 'title';
export type GraphEdgeType = 'default' | 'smoothstep' | 'step' | 'straight';
export type EdgeLabelMode = 'focus' | 'always' | 'never';
export type GraphBgVariant = 'dots' | 'lines' | 'cross' | 'none';

export interface GraphConfig {
  layoutMode: GraphLayoutMode;
  direction: GraphDirection;
  nodesep: number;
  ranksep: number;
  edgesep: number;
  ranker: DagreRanker;
  align: DagreAlign;
  maxNodesPerRow: number;
  rowGap: number;
  layerSort: LayerSortBy;
  compactNodes: boolean;
  edgeType: GraphEdgeType;
  edgeOpacity: number;
  edgeLabelMode: EdgeLabelMode;
  animatePrereq: boolean;
  backgroundVariant: GraphBgVariant;
  showMiniMap: boolean;
  nodesDraggable: boolean;
  autoFitOnChange: boolean;
}

export interface LayerBand {
  layer: KbLayer;
  count: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GraphLayoutResult {
  positions: Map<string, { x: number; y: number }>;
  bands: LayerBand[];
}

export const GRAPH_CONFIG_STORAGE_KEY = 'second-brain:graph-config:v1';

export const DEFAULT_GRAPH_CONFIG: GraphConfig = {
  layoutMode: 'layered',
  direction: 'TB',
  nodesep: 28,
  ranksep: 88,
  edgesep: 16,
  ranker: 'network-simplex',
  align: 'none',
  maxNodesPerRow: 6,
  rowGap: 24,
  layerSort: 'domain',
  compactNodes: false,
  edgeType: 'default',
  edgeOpacity: 0.65,
  edgeLabelMode: 'focus',
  animatePrereq: true,
  backgroundVariant: 'dots',
  showMiniMap: true,
  nodesDraggable: true,
  autoFitOnChange: true,
};

export const GRAPH_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  description: string;
  patch: Partial<GraphConfig>;
}> = [
  {
    id: 'layered-tb',
    label: '四层垂直',
    description: 'Sources → Wiki → Self → Spaces 自上而下分组',
    patch: {
      layoutMode: 'layered',
      direction: 'TB',
      maxNodesPerRow: 6,
      nodesep: 28,
      ranksep: 88,
      rowGap: 24,
      layerSort: 'domain',
      compactNodes: false,
      edgeType: 'default',
    },
  },
  {
    id: 'layered-lr',
    label: '四层横向',
    description: '四列泳道从左到右对齐排列',
    patch: {
      layoutMode: 'layered',
      direction: 'LR',
      maxNodesPerRow: 6,
      nodesep: 24,
      ranksep: 110,
      rowGap: 24,
      layerSort: 'domain',
      compactNodes: false,
      edgeType: 'default',
    },
  },
  {
    id: 'dagre-compact',
    label: '紧凑拓扑',
    description: 'Tight-Tree 紧凑上下拓扑流',
    patch: {
      layoutMode: 'dagre',
      direction: 'TB',
      ranker: 'tight-tree',
      align: 'none',
      nodesep: 20,
      ranksep: 64,
      edgesep: 12,
      compactNodes: true,
      edgeType: 'default',
    },
  },
  {
    id: 'dagre-lr',
    label: '横向依赖流',
    description: 'Dagre 经典从左至右有向依赖流',
    patch: {
      layoutMode: 'dagre',
      direction: 'LR',
      ranker: 'network-simplex',
      align: 'none',
      nodesep: 24,
      ranksep: 96,
      edgesep: 16,
      compactNodes: false,
      edgeType: 'smoothstep',
    },
  },
];

const GEOMETRY_KEYS: ReadonlyArray<keyof GraphConfig> = [
  'layoutMode',
  'direction',
  'nodesep',
  'ranksep',
  'edgesep',
  'ranker',
  'align',
  'maxNodesPerRow',
  'rowGap',
  'layerSort',
  'compactNodes',
];

export function hasGeometryConfigChange(patch: Partial<GraphConfig>): boolean {
  return GEOMETRY_KEYS.some((key) => key in patch);
}

export function getNodeDimensions(compact: boolean): { width: number; height: number } {
  return compact ? { width: 184, height: 58 } : { width: 228, height: 76 };
}

const LAYOUT_MODES = new Set<GraphLayoutMode>(['layered', 'dagre']);
const DIRECTIONS = new Set<GraphDirection>(['TB', 'LR', 'BT', 'RL']);
const RANKERS = new Set<DagreRanker>(['network-simplex', 'tight-tree', 'longest-path']);
const ALIGNS = new Set<DagreAlign>(['none', 'UL', 'UR', 'DL', 'DR']);
const LAYER_SORTS = new Set<LayerSortBy>(['domain', 'degree', 'title']);
const EDGE_TYPES = new Set<GraphEdgeType>(['default', 'smoothstep', 'step', 'straight']);
const LABEL_MODES = new Set<EdgeLabelMode>(['focus', 'always', 'never']);
const BG_VARIANTS = new Set<GraphBgVariant>(['dots', 'lines', 'cross', 'none']);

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
  fallback: number,
  round = false
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(max, Math.max(min, value));
  return round ? Math.round(clamped) : clamped;
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Validates and normalizes an untrusted config object (e.g. from localStorage)
 * against allowed enums and clamped numeric bounds.
 */
export function sanitizeGraphConfig(raw: unknown): GraphConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_GRAPH_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  return {
    layoutMode: pickEnum(obj.layoutMode, LAYOUT_MODES, DEFAULT_GRAPH_CONFIG.layoutMode),
    direction: pickEnum(obj.direction, DIRECTIONS, DEFAULT_GRAPH_CONFIG.direction),
    nodesep: clampNumber(obj.nodesep, 8, 140, DEFAULT_GRAPH_CONFIG.nodesep),
    ranksep: clampNumber(obj.ranksep, 24, 220, DEFAULT_GRAPH_CONFIG.ranksep),
    edgesep: clampNumber(obj.edgesep, 4, 80, DEFAULT_GRAPH_CONFIG.edgesep),
    ranker: pickEnum(obj.ranker, RANKERS, DEFAULT_GRAPH_CONFIG.ranker),
    align: pickEnum(obj.align, ALIGNS, DEFAULT_GRAPH_CONFIG.align),
    maxNodesPerRow: clampNumber(
      obj.maxNodesPerRow,
      3,
      12,
      DEFAULT_GRAPH_CONFIG.maxNodesPerRow,
      true
    ),
    rowGap: clampNumber(obj.rowGap, 12, 80, DEFAULT_GRAPH_CONFIG.rowGap),
    layerSort: pickEnum(obj.layerSort, LAYER_SORTS, DEFAULT_GRAPH_CONFIG.layerSort),
    compactNodes: pickBoolean(obj.compactNodes, DEFAULT_GRAPH_CONFIG.compactNodes),
    edgeType: pickEnum(obj.edgeType, EDGE_TYPES, DEFAULT_GRAPH_CONFIG.edgeType),
    edgeOpacity: clampNumber(
      obj.edgeOpacity,
      0.15,
      1.0,
      DEFAULT_GRAPH_CONFIG.edgeOpacity
    ),
    edgeLabelMode: pickEnum(
      obj.edgeLabelMode,
      LABEL_MODES,
      DEFAULT_GRAPH_CONFIG.edgeLabelMode
    ),
    animatePrereq: pickBoolean(obj.animatePrereq, DEFAULT_GRAPH_CONFIG.animatePrereq),
    backgroundVariant: pickEnum(
      obj.backgroundVariant,
      BG_VARIANTS,
      DEFAULT_GRAPH_CONFIG.backgroundVariant
    ),
    showMiniMap: pickBoolean(obj.showMiniMap, DEFAULT_GRAPH_CONFIG.showMiniMap),
    nodesDraggable: pickBoolean(
      obj.nodesDraggable,
      DEFAULT_GRAPH_CONFIG.nodesDraggable
    ),
    autoFitOnChange: pickBoolean(
      obj.autoFitOnChange,
      DEFAULT_GRAPH_CONFIG.autoFitOnChange
    ),
  };
}

function sortLayerDocs(
  docs: KbDocSummary[],
  degreeMap: Map<string, number>,
  sortBy: LayerSortBy
): KbDocSummary[] {
  const deg = (id: string) => degreeMap.get(id) ?? 0;
  return [...docs].sort((a, b) => {
    if (sortBy === 'degree') {
      return (
        deg(b.id) - deg(a.id) ||
        a.domain.localeCompare(b.domain) ||
        a.title.localeCompare(b.title, 'zh-CN')
      );
    }
    if (sortBy === 'title') {
      return a.title.localeCompare(b.title, 'zh-CN');
    }
    return (
      a.domain.localeCompare(b.domain) ||
      deg(b.id) - deg(a.id) ||
      a.title.localeCompare(b.title, 'zh-CN')
    );
  });
}

function computeDagreLayoutPositions(
  docs: KbDocSummary[],
  edges: KbEdge[],
  config: GraphConfig
): GraphLayoutResult {
  const { width, height } = getNodeDimensions(config.compactNodes);
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: config.direction,
    nodesep: config.nodesep,
    ranksep: config.ranksep,
    edgesep: config.edgesep,
    ranker: config.ranker,
    ...(config.align !== 'none' ? { align: config.align } : {}),
    marginx: 24,
    marginy: 24,
  });

  const docIds = new Set(docs.map((d) => d.id));
  for (const d of docs) {
    g.setNode(d.id, { width, height });
  }

  for (const e of edges) {
    if (docIds.has(e.source) && docIds.has(e.target)) {
      g.setEdge(e.source, e.target);
    }
  }

  dagre.layout(g);

  const positions = new Map<string, { x: number; y: number }>();
  for (const doc of docs) {
    const pos = g.node(doc.id);
    positions.set(doc.id, {
      x: (pos?.x ?? 0) - width / 2,
      y: (pos?.y ?? 0) - height / 2,
    });
  }

  return { positions, bands: [] };
}

function computeLayeredLayoutPositions(
  docs: KbDocSummary[],
  edges: KbEdge[],
  config: GraphConfig
): GraphLayoutResult {
  const positions = new Map<string, { x: number; y: number }>();
  const bands: LayerBand[] = [];
  if (docs.length === 0) return { positions, bands };

  const { width, height } = getNodeDimensions(config.compactNodes);
  const docIds = new Set(docs.map((d) => d.id));
  const degreeMap = new Map<string, number>();
  for (const edge of edges) {
    if (!docIds.has(edge.source) || !docIds.has(edge.target)) continue;
    degreeMap.set(edge.source, (degreeMap.get(edge.source) ?? 0) + 1);
    degreeMap.set(edge.target, (degreeMap.get(edge.target) ?? 0) + 1);
  }

  const orderedLayers =
    config.direction === 'BT' || config.direction === 'RL'
      ? [...ALL_LAYERS].reverse()
      : [...ALL_LAYERS];

  const nonEmptyLayers = orderedLayers
    .map((layer) => ({
      layer,
      docs: sortLayerDocs(
        docs.filter((d) => d.layer === layer),
        degreeMap,
        config.layerSort
      ),
    }))
    .filter((group) => group.docs.length > 0);

  if (nonEmptyLayers.length === 0) return { positions, bands };

  const perLine = Math.max(1, config.maxNodesPerRow);
  const isVerticalStack = config.direction === 'TB' || config.direction === 'BT';

  if (isVerticalStack) {
    const padX = 24;
    const padTop = 40;
    const padBottom = 20;
    const maxCols = Math.max(
      ...nonEmptyLayers.map((g) => Math.min(g.docs.length, perLine))
    );
    const maxContentWidth =
      maxCols * width + Math.max(0, maxCols - 1) * config.nodesep;

    let cursorY = 0;
    for (const group of nonEmptyLayers) {
      const rows = Math.ceil(group.docs.length / perLine);
      for (let r = 0; r < rows; r++) {
        const rowDocs = group.docs.slice(r * perLine, (r + 1) * perLine);
        const rowWidth =
          rowDocs.length * width + Math.max(0, rowDocs.length - 1) * config.nodesep;
        const startX = padX + (maxContentWidth - rowWidth) / 2;
        const y = cursorY + padTop + r * (height + config.rowGap);
        for (let c = 0; c < rowDocs.length; c++) {
          positions.set(rowDocs[c].id, {
            x: startX + c * (width + config.nodesep),
            y,
          });
        }
      }

      const bandHeight =
        padTop + rows * height + Math.max(0, rows - 1) * config.rowGap + padBottom;
      bands.push({
        layer: group.layer,
        count: group.docs.length,
        x: 0,
        y: cursorY,
        width: maxContentWidth + padX * 2,
        height: bandHeight,
      });
      cursorY += bandHeight + config.ranksep;
    }
  } else {
    const padX = 20;
    const padTop = 40;
    const padBottom = 20;
    const maxRows = Math.max(
      ...nonEmptyLayers.map((g) => Math.min(g.docs.length, perLine))
    );
    const maxContentHeight =
      maxRows * height + Math.max(0, maxRows - 1) * config.nodesep;

    let cursorX = 0;
    for (const group of nonEmptyLayers) {
      const cols = Math.ceil(group.docs.length / perLine);
      for (let c = 0; c < cols; c++) {
        const colDocs = group.docs.slice(c * perLine, (c + 1) * perLine);
        const x = cursorX + padX + c * (width + config.rowGap);
        for (let r = 0; r < colDocs.length; r++) {
          positions.set(colDocs[r].id, {
            x,
            y: padTop + r * (height + config.nodesep),
          });
        }
      }

      const bandWidth =
        padX * 2 + cols * width + Math.max(0, cols - 1) * config.rowGap;
      bands.push({
        layer: group.layer,
        count: group.docs.length,
        x: cursorX,
        y: 0,
        width: bandWidth,
        height: padTop + maxContentHeight + padBottom,
      });
      cursorX += bandWidth + config.ranksep;
    }
  }

  return { positions, bands };
}

/**
 * Computes node positions (and optional layer bands) according to the active
 * layout mode and configuration parameters.
 */
export function computeGraphLayout(
  docs: KbDocSummary[],
  edges: KbEdge[],
  config: GraphConfig
): GraphLayoutResult {
  if (config.layoutMode === 'dagre') {
    return computeDagreLayoutPositions(docs, edges, config);
  }
  return computeLayeredLayoutPositions(docs, edges, config);
}
