'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type OnNodesChange,
} from '@xyflow/react';
import {
  Crosshair,
  ExternalLink,
  Focus,
  FolderOpen,
  Maximize2,
  Minimize2,
  Scan,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useKb } from './KbProvider';
import { GraphConfigPanel } from './GraphConfigPanel';
import {
  computeSpotlight,
  EDGE_KINDS,
  filterAndScopeGraph,
  resolveEffectiveEdgeKinds,
} from '@/lib/kb/graph-utils';
import {
  computeGraphLayout,
  DEFAULT_GRAPH_CONFIG,
  getNodeDimensions,
  GRAPH_CONFIG_STORAGE_KEY,
  hasGeometryConfigChange,
  sanitizeGraphConfig,
  type GraphBgVariant,
  type GraphConfig,
  type GraphDirection,
} from '@/lib/kb/graph-layout';
import {
  docHref,
  EDGE_META,
  LAYER_META,
  MASTERY_META,
  OPEN_MODE_META,
} from '@/lib/kb/ui-meta';
import type {
  EdgeKind,
  KbDocSummary,
  KbEdge,
  KbLayer,
  MasteryLevel,
} from '@/lib/kb/types';

interface KbNodeData extends Record<string, unknown> {
  doc: KbDocSummary;
  mastery: MasteryLevel;
  selected: boolean;
  isSpotlightCenter: boolean;
  isSpotlightNeighbor: boolean;
  opacity: number;
  compact: boolean;
  targetPosition: Position;
  sourcePosition: Position;
}

interface LayerBandNodeData extends Record<string, unknown> {
  layer: KbLayer;
  count: number;
  width: number;
  height: number;
}

const EDGE_LABEL_STYLE = { fontSize: 10, fontWeight: 600 };
const EDGE_LABEL_BG_PADDING: [number, number] = [6, 3];

function getHandlePositions(direction: GraphDirection): {
  target: Position;
  source: Position;
} {
  switch (direction) {
    case 'BT':
      return { target: Position.Bottom, source: Position.Top };
    case 'LR':
      return { target: Position.Left, source: Position.Right };
    case 'RL':
      return { target: Position.Right, source: Position.Left };
    case 'TB':
    default:
      return { target: Position.Top, source: Position.Bottom };
  }
}

function resolveBgVariant(variant: GraphBgVariant): BackgroundVariant | null {
  switch (variant) {
    case 'dots':
      return BackgroundVariant.Dots;
    case 'lines':
      return BackgroundVariant.Lines;
    case 'cross':
      return BackgroundVariant.Cross;
    case 'none':
    default:
      return null;
  }
}

function KbGraphNode({ data }: NodeProps<Node<KbNodeData>>) {
  const {
    doc,
    mastery,
    selected,
    isSpotlightCenter,
    isSpotlightNeighbor,
    opacity,
    compact,
    targetPosition,
    sourcePosition,
  } = data;
  const layerMeta = LAYER_META[doc.layer];
  const masteryMeta = MASTERY_META[mastery];

  const borderClass =
    isSpotlightCenter || selected
      ? 'border-blue-600 ring-2 ring-blue-500/25 shadow-md'
      : isSpotlightNeighbor
        ? 'border-slate-400 shadow-sm'
        : 'border-[var(--line-hairline)] shadow-sm hover:border-slate-300';

  return (
    <div
      style={{ opacity }}
      className={`relative flex rounded-lg border bg-white transition-all duration-150 ${
        compact ? 'h-[58px] w-[184px]' : 'h-[76px] w-[228px]'
      } ${borderClass}`}
    >
      <Handle
        type="target"
        position={targetPosition}
        className="!h-2 !w-2 !bg-slate-400"
      />
      <div className="flex h-full w-full overflow-hidden rounded-[7px]">
        <div
          className="w-1.5 shrink-0"
          style={{ backgroundColor: layerMeta.barColor }}
        />
        <div
          className={`flex min-w-0 flex-1 flex-col justify-between ${
            compact ? 'px-2 py-1.5' : 'p-2.5'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${layerMeta.badgeClass}`}
            >
              {layerMeta.shortLabel}
            </span>
            <span className="flex items-center gap-1 text-[10px] text-[var(--ink-secondary)]">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: masteryMeta.dotColor }}
              />
              {!compact && <span>{masteryMeta.label}</span>}
            </span>
          </div>
          <div
            className={`line-clamp-2 font-medium text-[var(--ink-primary)] ${
              compact ? 'text-[11px] leading-tight' : 'text-xs leading-snug'
            }`}
          >
            {doc.title}
          </div>
        </div>
      </div>
      <Handle
        type="source"
        position={sourcePosition}
        className="!h-2 !w-2 !bg-slate-400"
      />
    </div>
  );
}

function LayerBandNode({ data }: NodeProps<Node<LayerBandNodeData>>) {
  const meta = LAYER_META[data.layer];
  return (
    <div
      style={{
        width: data.width,
        height: data.height,
        backgroundColor: `${meta.tintBg}44`,
        borderColor: `${meta.barColor}55`,
      }}
      className="pointer-events-none select-none rounded-xl border border-dashed p-2.5"
    >
      <div
        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
      >
        <span>{meta.label}</span>
        <span className="font-mono text-[10px] opacity-80">· {data.count}</span>
      </div>
    </div>
  );
}

const nodeTypes = { kbNode: KbGraphNode, layerBand: LayerBandNode };

function getFallbackDocId(docs: KbDocSummary[]): string | null {
  return docs.find((doc) => doc.id.startsWith('wiki/_maps/'))?.id ?? docs[0]?.id ?? null;
}

interface KnowledgeGraphProps {
  docs: KbDocSummary[];
  edges: KbEdge[];
  onNavigateDoc: (docId: string) => void;
}

function KnowledgeGraphInner({ docs, edges, onNavigateDoc }: KnowledgeGraphProps) {
  const { corpus, openLocalFile, openMode } = useKb();
  const { fitView, setCenter } = useReactFlow();

  const [selectedId, setSelectedId] = useState<string | null>(() =>
    getFallbackDocId(docs)
  );
  const [focusHops, setFocusHops] = useState<0 | 1 | 2>(() =>
    docs.length > 25 ? 1 : 0
  );
  const [baseEdgeKinds, setBaseEdgeKinds] = useState<
    Record<Exclude<EdgeKind, 'mention'>, boolean>
  >({
    source: true,
    prereq: true,
    related: true,
  });
  const [mentionOverride, setMentionOverride] = useState<boolean | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [pinnedSpotlightId, setPinnedSpotlightId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [config, setConfig] = useState<GraphConfig>(() => ({
    ...DEFAULT_GRAPH_CONFIG,
  }));
  const configHydratedRef = useRef(false);
  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [manualPositions, setManualPositions] = useState<
    Record<string, { x: number; y: number }>
  >({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(GRAPH_CONFIG_STORAGE_KEY);
      if (raw) {
        setConfig(sanitizeGraphConfig(JSON.parse(raw)));
      }
    } catch {
      // Ignore storage or JSON errors
    } finally {
      configHydratedRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!configHydratedRef.current) return;
    try {
      window.localStorage.setItem(GRAPH_CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  const masteryById = useMemo(() => {
    const m = new Map<string, MasteryLevel>();
    if (!corpus) return m;
    for (const [id, rec] of Object.entries(corpus.reviewState.docs)) {
      m.set(id, rec.mastery);
    }
    return m;
  }, [corpus]);

  const activeSelectedId = useMemo(() => {
    if (selectedId && docs.some((d) => d.id === selectedId)) return selectedId;
    if (selectedId === null && focusHops === 0) return null;
    return getFallbackDocId(docs);
  }, [docs, selectedId, focusHops]);

  const effectiveEdgeKinds = useMemo(
    () => resolveEffectiveEdgeKinds(baseEdgeKinds, focusHops, mentionOverride),
    [baseEdgeKinds, focusHops, mentionOverride]
  );

  const { scopedDocs, scopedEdges, edgeCountsByKind, centerDirectNeighborIds } =
    useMemo(
      () =>
        filterAndScopeGraph(
          docs,
          edges,
          focusHops,
          activeSelectedId,
          effectiveEdgeKinds
        ),
      [docs, edges, focusHops, activeSelectedId, effectiveEdgeKinds]
    );

  const scopedDocIds = useMemo(
    () => new Set(scopedDocs.map((d) => d.id)),
    [scopedDocs]
  );

  const activeHoveredId =
    hoveredNodeId && scopedDocIds.has(hoveredNodeId) ? hoveredNodeId : null;
  const activePinnedSpotlightId =
    pinnedSpotlightId && scopedDocIds.has(pinnedSpotlightId)
      ? pinnedSpotlightId
      : null;

  const spotlightId = activeHoveredId
    ? activeHoveredId
    : focusHops === 0
      ? activePinnedSpotlightId
      : null;

  const spotlight = useMemo(
    () => computeSpotlight(spotlightId, scopedEdges),
    [spotlightId, scopedEdges]
  );

  const { positions: layoutPositions, bands } = useMemo(
    () => computeGraphLayout(scopedDocs, scopedEdges, config),
    // Depend only on topology and geometry-affecting config fields.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      scopedDocs,
      scopedEdges,
      config.layoutMode,
      config.direction,
      config.nodesep,
      config.ranksep,
      config.edgesep,
      config.ranker,
      config.align,
      config.maxNodesPerRow,
      config.rowGap,
      config.layerSort,
      config.compactNodes,
    ]
  );

  const handlePos = useMemo(
    () => getHandlePositions(config.direction),
    [config.direction]
  );

  const allNodes = useMemo<Node[]>(() => {
    const bandNodes: Node<LayerBandNodeData>[] = bands.map((band) => ({
      id: `__band_${band.layer}`,
      type: 'layerBand',
      position: { x: band.x, y: band.y },
      data: {
        layer: band.layer,
        count: band.count,
        width: band.width,
        height: band.height,
      },
      selectable: false,
      draggable: false,
      focusable: false,
      connectable: false,
      zIndex: -10,
      style: { pointerEvents: 'none' },
    }));

    const docNodes: Node<KbNodeData>[] = scopedDocs.map((doc) => {
      const pos = manualPositions[doc.id] ??
        layoutPositions.get(doc.id) ?? { x: 0, y: 0 };
      const isSpotlightCenter = spotlight.active && doc.id === spotlight.focusId;
      const isSpotlightNeighbor =
        spotlight.active && spotlight.neighborIds.has(doc.id);

      let opacity = 1;
      if (spotlight.active) {
        opacity = isSpotlightCenter || isSpotlightNeighbor ? 1 : 0.16;
      } else if (focusHops > 0) {
        opacity =
          doc.id === activeSelectedId || centerDirectNeighborIds.has(doc.id)
            ? 1
            : 0.78;
      }

      return {
        id: doc.id,
        type: 'kbNode',
        position: pos,
        targetPosition: handlePos.target,
        sourcePosition: handlePos.source,
        data: {
          doc,
          mastery: masteryById.get(doc.id) ?? 'untested',
          selected: doc.id === activeSelectedId,
          isSpotlightCenter,
          isSpotlightNeighbor,
          opacity,
          compact: config.compactNodes,
          targetPosition: handlePos.target,
          sourcePosition: handlePos.source,
        },
      };
    });

    return [...bandNodes, ...docNodes];
  }, [
    bands,
    scopedDocs,
    manualPositions,
    layoutPositions,
    spotlight,
    focusHops,
    activeSelectedId,
    centerDirectNeighborIds,
    handlePos,
    masteryById,
    config.compactNodes,
  ]);

  const flowEdges = useMemo<Edge[]>(() => {
    return scopedEdges.map((e) => {
      const meta = EDGE_META[e.kind];
      const baseOpacity =
        e.kind === 'mention'
          ? Math.max(0.15, config.edgeOpacity * 0.55)
          : config.edgeOpacity;

      let strokeWidth = e.kind === 'mention' ? 1.2 : 1.8;
      let opacity = baseOpacity;
      let zIndex = 0;
      let showLabel = config.edgeLabelMode === 'always';

      if (spotlight.active) {
        if (spotlight.incidentEdgeIds.has(e.id)) {
          strokeWidth = 2.5;
          opacity = 1;
          zIndex = 20;
          showLabel = config.edgeLabelMode !== 'never';
        } else {
          strokeWidth = e.kind === 'mention' ? 1.2 : 1.5;
          opacity = 0.08;
          zIndex = 0;
          showLabel = false;
        }
      } else if (focusHops > 0) {
        const touchesCenter = Boolean(
          activeSelectedId &&
            (e.source === activeSelectedId || e.target === activeSelectedId)
        );
        if (touchesCenter) {
          strokeWidth = 2;
          opacity = Math.max(0.75, config.edgeOpacity);
          zIndex = 10;
          showLabel =
            config.edgeLabelMode === 'always' ||
            (config.edgeLabelMode === 'focus' && focusHops === 1);
        } else {
          strokeWidth = e.kind === 'mention' ? 1.2 : 1.6;
          opacity = Math.min(0.45, baseOpacity);
          zIndex = 0;
          showLabel = config.edgeLabelMode === 'always';
        }
      }

      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: config.edgeType,
        animated: config.animatePrereq && e.kind === 'prereq',
        zIndex,
        label: showLabel ? meta.label : undefined,
        labelStyle: showLabel ? { ...EDGE_LABEL_STYLE, fill: meta.color } : undefined,
        labelBgStyle: showLabel
          ? {
              fill: '#ffffff',
              fillOpacity: 0.94,
              stroke: meta.color,
              strokeOpacity: 0.35,
              strokeWidth: 1,
            }
          : undefined,
        labelBgPadding: showLabel ? EDGE_LABEL_BG_PADDING : undefined,
        labelBgBorderRadius: showLabel ? 4 : undefined,
        style: {
          stroke: meta.color,
          strokeWidth,
          strokeDasharray: meta.dashed ? '5 4' : undefined,
          opacity,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: meta.color,
          width: 16,
          height: 16,
        },
      };
    });
  }, [
    scopedEdges,
    spotlight,
    focusHops,
    activeSelectedId,
    config.edgeType,
    config.animatePrereq,
    config.edgeOpacity,
    config.edgeLabelMode,
  ]);

  const layoutSignature = useMemo(
    () =>
      [
        focusHops,
        isFullscreen,
        config.layoutMode,
        config.direction,
        config.nodesep,
        config.ranksep,
        config.edgesep,
        config.ranker,
        config.align,
        config.maxNodesPerRow,
        config.rowGap,
        config.layerSort,
        config.compactNodes,
        scopedDocs.map((d) => d.id).join(','),
        scopedEdges.map((e) => e.id).join(','),
      ].join('|'),
    [
      focusHops,
      isFullscreen,
      config.layoutMode,
      config.direction,
      config.nodesep,
      config.ranksep,
      config.edgesep,
      config.ranker,
      config.align,
      config.maxNodesPerRow,
      config.rowGap,
      config.layerSort,
      config.compactNodes,
      scopedDocs,
      scopedEdges,
    ]
  );

  useEffect(() => {
    if (!config.autoFitOnChange) return;
    const frame = requestAnimationFrame(() => {
      fitView({ padding: 0.14, duration: 240 });
    });
    return () => cancelAnimationFrame(frame);
  }, [fitView, layoutSignature, config.autoFitOnChange]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isFullscreen) {
        setIsFullscreen(false);
      } else if (showConfigPanel) {
        setShowConfigPanel(false);
      } else if (pinnedSpotlightId) {
        setPinnedSpotlightId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, showConfigPanel, pinnedSpotlightId]);

  const updateConfig = useCallback((patch: Partial<GraphConfig>) => {
    setConfig((prev) => sanitizeGraphConfig({ ...prev, ...patch }));
    if (hasGeometryConfigChange(patch)) {
      setManualPositions({});
    }
  }, []);

  const handleResetConfig = useCallback(() => {
    setConfig({ ...DEFAULT_GRAPH_CONFIG });
    setManualPositions({});
  }, []);

  const handleNodesChange: OnNodesChange<Node> = useCallback((changes) => {
    const positionChanges = changes.getByType('position');
    if (positionChanges.length === 0) return;

    const updates: Array<[string, { x: number; y: number }]> = [];
    for (const change of positionChanges) {
      if (change.position && !change.id.startsWith('__band_')) {
        updates.push([change.id, { x: change.position.x, y: change.position.y }]);
      }
    }
    if (updates.length === 0) return;
    setManualPositions((prev) => {
      const next = { ...prev };
      for (const [id, pos] of updates) {
        next[id] = pos;
      }
      return next;
    });
  }, []);

  const handleChangeFocusHops = useCallback(
    (nextHops: 0 | 1 | 2) => {
      setFocusHops(nextHops);
      setMentionOverride(null);
      setPinnedSpotlightId(null);
      setManualPositions({});
      if (nextHops > 0 && !activeSelectedId) {
        setSelectedId(getFallbackDocId(docs));
      }
    },
    [activeSelectedId, docs]
  );

  const handleToggleEdgeKind = useCallback(
    (kind: EdgeKind) => {
      if (kind === 'mention') {
        setMentionOverride(!effectiveEdgeKinds.mention);
      } else {
        setBaseEdgeKinds((prev) => ({ ...prev, [kind]: !prev[kind] }));
      }
    },
    [effectiveEdgeKinds.mention]
  );

  const handleCenterSelectedNode = useCallback(() => {
    if (!activeSelectedId) return;
    const pos = manualPositions[activeSelectedId] ?? layoutPositions.get(activeSelectedId);
    if (!pos) return;
    const { width, height } = getNodeDimensions(config.compactNodes);
    setCenter(pos.x + width / 2, pos.y + height / 2, {
      zoom: 0.9,
      duration: 260,
    });
  }, [
    activeSelectedId,
    manualPositions,
    layoutPositions,
    config.compactNodes,
    setCenter,
  ]);

  const selectedDoc = useMemo(
    () => docs.find((d) => d.id === activeSelectedId) ?? null,
    [docs, activeSelectedId]
  );

  const neighborList = useMemo(() => {
    if (!selectedDoc) return [];
    const docsMap = new Map(docs.map((d) => [d.id, d]));
    const items: Array<{ doc: KbDocSummary; kind: EdgeKind; direction: 'in' | 'out' }> =
      [];
    for (const e of edges) {
      if (e.target === selectedDoc.id && docsMap.has(e.source)) {
        items.push({ doc: docsMap.get(e.source)!, kind: e.kind, direction: 'in' });
      } else if (e.source === selectedDoc.id && docsMap.has(e.target)) {
        items.push({ doc: docsMap.get(e.target)!, kind: e.kind, direction: 'out' });
      }
    }
    return items;
  }, [selectedDoc, docs, edges]);

  const bgVariant = resolveBgVariant(config.backgroundVariant);
  const manualDragCount = Object.keys(manualPositions).length;

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 grid grid-cols-1 gap-4 bg-[var(--bg-canvas)] p-4 lg:grid-cols-[minmax(0,1fr)_340px]'
          : 'grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]'
      }
    >
      <div
        className={`flex flex-col overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] ${
          isFullscreen
            ? 'h-full'
            : 'h-[calc(100vh-240px)] min-h-[560px] max-h-[820px]'
        }`}
      >
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] bg-white px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* View Scope Group */}
            <div className="flex flex-wrap items-center gap-1">
              <span className="flex items-center gap-1 font-medium text-[var(--ink-secondary)]">
                <Focus className="h-3.5 w-3.5" />
                视图范围：
              </span>
              {(
                [
                  { val: 0, label: '全部分层' },
                  { val: 1, label: '1 跳邻域' },
                  { val: 2, label: '2 跳邻域' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => handleChangeFocusHops(opt.val)}
                  className={`rounded px-2 py-0.5 font-medium transition ${
                    focusHops === opt.val
                      ? 'bg-blue-600 text-white'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              {focusHops === 0 && activePinnedSpotlightId && (
                <button
                  type="button"
                  onClick={() => setPinnedSpotlightId(null)}
                  className="ml-1 inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                  title="取消固定聚光灯高亮"
                >
                  <X className="h-3 w-3" />
                  <span>取消聚焦</span>
                </button>
              )}
            </div>

            <div className="hidden h-4 w-px bg-[var(--line-hairline)] sm:block" />

            {/* Interactive Edge Kind Toggles */}
            <div className="flex flex-wrap items-center gap-1.5">
              {EDGE_KINDS.map((kind) => {
                const meta = EDGE_META[kind];
                const enabled = effectiveEdgeKinds[kind];
                const count = edgeCountsByKind[kind];
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={enabled}
                    onClick={() => handleToggleEdgeKind(kind)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                      enabled
                        ? 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-slate-300'
                        : 'border-transparent bg-slate-100/70 text-[var(--ink-secondary)] opacity-45 hover:opacity-75'
                    }`}
                    title={
                      enabled
                        ? `点击隐藏「${meta.label}」连线`
                        : `点击显示「${meta.label}」连线`
                    }
                  >
                    {meta.dashed ? (
                      <span
                        className="inline-block w-3.5 border-t-2 border-dashed"
                        style={{ borderColor: meta.color }}
                      />
                    ) : (
                      <span
                        className="inline-block h-0.5 w-3.5 rounded-full"
                        style={{ backgroundColor: meta.color }}
                      />
                    )}
                    <span className={enabled ? undefined : 'line-through'}>
                      {meta.label}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--ink-secondary)] tabular-nums">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Action Cluster */}
          <div className="ml-auto flex items-center gap-2">
            <span className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
              {scopedDocs.length} 节点 · {scopedEdges.length} 边
            </span>
            <button
              type="button"
              onClick={() => setShowConfigPanel((v) => !v)}
              aria-pressed={showConfigPanel}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                showConfigPanel
                  ? 'border-blue-500 bg-blue-50 text-blue-800'
                  : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
              }`}
              title="打开 React Flow 布局与视觉参数配置"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>布局配置</span>
            </button>
            <button
              type="button"
              onClick={() => fitView({ padding: 0.14, duration: 240 })}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              title="自适应缩放并居中当前子图"
            >
              <Scan className="h-3.5 w-3.5" />
              <span>适配全图</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              title={isFullscreen ? '退出全屏 (Esc)' : '全屏查看图谱'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>退出全屏</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>全屏</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Graph Canvas */}
        <div className="relative min-h-0 flex-1">
          <ReactFlow
            nodes={allNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            nodesDraggable={config.nodesDraggable}
            onNodesChange={handleNodesChange}
            fitView
            fitViewOptions={{ padding: 0.14 }}
            minZoom={0.08}
            maxZoom={1.8}
            onNodeClick={(_, node) => {
              if (node.id.startsWith('__band_')) return;
              setSelectedId(node.id);
              if (focusHops === 0) {
                setPinnedSpotlightId(node.id);
              }
            }}
            onNodeDoubleClick={(_, node) => {
              if (node.id.startsWith('__band_')) return;
              onNavigateDoc(node.id);
            }}
            onNodeMouseEnter={(_, node) => {
              if (node.id.startsWith('__band_')) return;
              setHoveredNodeId(node.id);
            }}
            onNodeMouseLeave={(_, node) => {
              if (node.id.startsWith('__band_')) return;
              setHoveredNodeId((prev) => (prev === node.id ? null : prev));
            }}
            onPaneClick={() => {
              setPinnedSpotlightId(null);
              if (focusHops === 0) {
                setSelectedId(null);
              }
            }}
          >
            {bgVariant && <Background variant={bgVariant} color="#cbd5e1" gap={20} size={1} />}
            <Controls position="bottom-left" showInteractive={false} />
            {config.showMiniMap && (
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                maskColor="rgba(241, 245, 249, 0.72)"
                className="!rounded-lg !border !border-[var(--line-hairline)] !bg-white/95 !shadow-sm"
                style={{ width: 168, height: 112 }}
                nodeColor={(n) => {
                  if (n.type === 'layerBand') return 'transparent';
                  const d = n.data as KbNodeData | undefined;
                  return d?.doc ? LAYER_META[d.doc.layer].barColor : '#94a3b8';
                }}
                nodeStrokeColor={(n) => {
                  if (n.type === 'layerBand') return 'transparent';
                  return n.id === activeSelectedId ? '#0f172a' : 'transparent';
                }}
                nodeStrokeWidth={3}
              />
            )}
          </ReactFlow>

          {showConfigPanel && (
            <GraphConfigPanel
              config={config}
              onChange={updateConfig}
              onApplyPreset={updateConfig}
              onResetConfig={handleResetConfig}
              manualDragCount={manualDragCount}
              onResetManualPositions={() => setManualPositions({})}
              onClose={() => setShowConfigPanel(false)}
              showMiniMap={config.showMiniMap}
            />
          )}
        </div>
      </div>

      {/* Right Node Inspector */}
      <aside
        className={`flex flex-col rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 ${
          isFullscreen
            ? 'h-full overflow-hidden'
            : 'lg:h-[calc(100vh-240px)] lg:min-h-[560px] lg:max-h-[820px] lg:overflow-hidden'
        }`}
      >
        {selectedDoc ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span
                className={`rounded border px-2 py-0.5 text-xs font-medium ${
                  LAYER_META[selectedDoc.layer].badgeClass
                }`}
              >
                {LAYER_META[selectedDoc.layer].label}
              </span>
              <span className="font-mono text-xs text-[var(--ink-secondary)]">
                {selectedDoc.domain}
              </span>
            </div>

            <h3 className="mt-3 text-base font-semibold leading-snug text-[var(--ink-primary)]">
              {selectedDoc.title}
            </h3>
            <p className="mt-1 font-mono text-[11px] text-[var(--ink-secondary)]">
              {selectedDoc.relPath}
            </p>
            <p className="mt-3 line-clamp-4 text-xs leading-relaxed text-[var(--ink-secondary)]">
              {selectedDoc.excerpt}
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href={docHref(selectedDoc.id)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>进入阅读与自测</span>
              </Link>
              <button
                type="button"
                onClick={() => void openLocalFile(selectedDoc.relPath, { mode: openMode })}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                title={selectedDoc.fileUri}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>
                  {openMode === 'file' ? '本地打开' : OPEN_MODE_META[openMode].shortLabel}
                </span>
              </button>
              {focusHops === 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleCenterSelectedNode}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                    title="将画布视角定位到当前节点"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    <span>定位节点</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeFocusHops(1)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100"
                  >
                    <Focus className="h-3.5 w-3.5" />
                    <span>以该节点为中心 (1 跳)</span>
                  </button>
                </>
              )}
            </div>

            <div className="mt-5 min-h-0 flex-1 overflow-y-auto border-t border-[var(--line-hairline)] pt-4">
              <div className="mb-2 text-xs font-semibold text-[var(--ink-secondary)]">
                直接关联节点（{neighborList.length}）
              </div>
              {neighborList.length === 0 ? (
                <p className="text-xs text-slate-400">暂无关联边</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {neighborList.map((item, idx) => {
                    const edgeHidden = !effectiveEdgeKinds[item.kind];
                    return (
                      <li key={`${item.doc.id}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(item.doc.id);
                            if (focusHops === 0) {
                              setPinnedSpotlightId(item.doc.id);
                            }
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left hover:border-[var(--line-hairline)] hover:bg-[var(--bg-canvas)]"
                        >
                          <span className="truncate font-medium text-[var(--ink-primary)]">
                            {item.doc.title}
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            <span className="rounded bg-[var(--bg-tint)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]">
                              {item.direction === 'in' ? '← ' : '→ '}
                              {EDGE_META[item.kind].label}
                            </span>
                            {edgeHidden && (
                              <span className="text-[10px] text-slate-400">
                                (边已隐藏)
                              </span>
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        ) : (
          <div className="py-16 text-center text-xs text-[var(--ink-secondary)]">
            点击图谱任意节点查看详情，双击直接跳转阅读。
          </div>
        )}
      </aside>
    </div>
  );
}

export function KnowledgeGraph(props: KnowledgeGraphProps) {
  return (
    <ReactFlowProvider>
      <KnowledgeGraphInner {...props} />
    </ReactFlowProvider>
  );
}
