'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  Crosshair,
  ExternalLink,
  Focus,
  FolderOpen,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scan,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tag,
  X,
} from 'lucide-react';
import { useKb } from './KbProvider';
import { PlanetCanvas, type PlanetCanvasHandle } from './PlanetCanvas';
import { PlanetConfigPanel } from './PlanetConfigPanel';
import {
  EDGE_KINDS,
  resolveEffectiveEdgeKinds,
} from '@/lib/kb/graph-utils';
import {
  buildPlanetGraphData,
  computePlanetSearchMatches,
  computeTimelapseVisibility,
  DEFAULT_PLANET_CONFIG,
  PLANET_GRAPH_STORAGE_KEY,
  sanitizePlanetConfig,
  type PlanetColorBy,
  type PlanetGraphConfig,
  type PlanetNode,
  type StudioOutboundGraphInput,
  type TimelapseOrder,
} from '@/lib/kb/planet-graph';
import { fetchStudioCorpus } from '@/lib/studio/client-api';
import {
  STUDIO_STAGE_META,
  type StudioCorpusPayload,
  type StudioStage,
} from '@/lib/studio/types';
import {
  docHref,
  EDGE_META,
  LAYER_META,
  MASTERY_META,
  OPEN_MODE_META,
} from '@/lib/kb/ui-meta';
import type { EdgeKind, KbDocSummary, KbEdge } from '@/lib/kb/types';


function getFallbackDocId(docs: KbDocSummary[]): string | null {
  return docs.find((doc) => doc.id.startsWith('wiki/_maps/'))?.id ?? docs[0]?.id ?? null;
}

const COLOR_BY_PILLS: ReadonlyArray<{ val: PlanetColorBy; label: string }> = [
  { val: 'layer', label: '层级' },
  { val: 'domain', label: '领域' },
  { val: 'mastery', label: '掌握度' },
];

interface PlanetGraphViewProps {
  docs: KbDocSummary[];
  edges: KbEdge[];
  initialFocusId?: string | null;
  onNavigateDoc: (docId: string) => void;
}

export function PlanetGraphView({
  docs,
  edges,
  initialFocusId = null,
  onNavigateDoc,
}: PlanetGraphViewProps) {
  const { corpus, openLocalFile, openMode } = useKb();
  const router = useRouter();
  const canvasRef = useRef<PlanetCanvasHandle | null>(null);

  const [config, setConfig] = useState<PlanetGraphConfig>(() => ({
    ...DEFAULT_PLANET_CONFIG,
  }));
  const configHydratedRef = useRef(false);

  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (initialFocusId && docs.some((d) => d.id === initialFocusId)) {
      return initialFocusId;
    }
    return null;
  });
  const [pinnedSpotlightId, setPinnedSpotlightId] = useState<string | null>(() => {
    if (initialFocusId && docs.some((d) => d.id === initialFocusId)) {
      return initialFocusId;
    }
    return null;
  });

  const [focusHops, setFocusHops] = useState<0 | 1 | 2>(0);
  const [baseEdgeKinds, setBaseEdgeKinds] = useState<
    Record<Exclude<EdgeKind, 'mention'>, boolean>
  >({
    source: true,
    prereq: true,
    related: true,
  });
  const [mentionOverride, setMentionOverride] = useState<boolean | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);

  const [timelapseOpen, setTimelapseOpen] = useState(false);
  const [timelapsePlaying, setTimelapsePlaying] = useState(false);
  const [timelapseOrder, setTimelapseOrder] = useState<TimelapseOrder>('mtime');
  const [timelapseSpeed, setTimelapseSpeed] = useState<1 | 2 | 4>(1);
  const [timelapseStep, setTimelapseStep] = useState(1);

  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const appliedInitialFocusRef = useRef<string | null>(null);

  const [studioCorpus, setStudioCorpus] = useState<StudioCorpusPayload | null>(null);
  const [studioLoading, setStudioLoading] = useState(false);
  const [studioError, setStudioError] = useState(false);

  // Hydrate persisted config safely after mount to avoid SSR mismatch
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PLANET_GRAPH_STORAGE_KEY);
      if (raw) {
        setConfig(sanitizePlanetConfig(JSON.parse(raw)));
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
      window.localStorage.setItem(
        PLANET_GRAPH_STORAGE_KEY,
        JSON.stringify(config)
      );
    } catch {
      // Ignore quota errors
    }
  }, [config]);

  // Lazily fetch /api/studio/corpus ONLY when the user turns on the Studio outbound overlay
  useEffect(() => {
    if (!config.showStudioOutbound) return;
    let cancelled = false;
    setStudioLoading(true);
    setStudioError(false);

    fetchStudioCorpus()
      .then((payload) => {
        if (!cancelled) {
          setStudioCorpus(payload);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStudioError(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setStudioLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [config.showStudioOutbound, corpus?.updatedAt]);

  const effectiveEdgeKinds = useMemo(
    () => resolveEffectiveEdgeKinds(baseEdgeKinds, focusHops, mentionOverride),
    [baseEdgeKinds, focusHops, mentionOverride]
  );

  const studioOutboundInput = useMemo<StudioOutboundGraphInput | null>(() => {
    if (!config.showStudioOutbound || !studioCorpus) return null;
    return { packets: studioCorpus.packets };
  }, [config.showStudioOutbound, studioCorpus]);

  const activeCenterId = useMemo(() => {
    if (selectedId && docs.some((d) => d.id === selectedId)) {
      return selectedId;
    }
    if (
      config.showStudioOutbound &&
      selectedId?.startsWith('studio:') &&
      studioOutboundInput?.packets.some((p) => `studio:${p.slug}` === selectedId)
    ) {
      return selectedId;
    }
    if (focusHops === 0) return null;
    return getFallbackDocId(docs);
  }, [docs, selectedId, focusHops, config.showStudioOutbound, studioOutboundInput]);

  const graphData = useMemo(
    () =>
      buildPlanetGraphData(
        {
          docs,
          edges,
          reviewState: corpus?.reviewState ?? null,
          enabledEdgeKinds: effectiveEdgeKinds,
          focusHops,
          centerId: activeCenterId,
          showTags: config.showTags,
          showOrphans: config.showOrphans,
          colorBy: config.colorBy,
          theme: config.theme,
          nodeSizeScale: config.nodeSizeScale,
          timelapseOrder,
          showStudioOutbound: config.showStudioOutbound,
        },
        studioOutboundInput
      ),
    [
      docs,
      edges,
      corpus?.reviewState,
      effectiveEdgeKinds,
      focusHops,
      activeCenterId,
      config.showTags,
      config.showOrphans,
      config.colorBy,
      config.theme,
      config.nodeSizeScale,
      config.showStudioOutbound,
      studioOutboundInput,
      timelapseOrder,
    ]
  );

  const nodeById = useMemo(() => {
    const map = new Map<string, PlanetNode>();
    for (const node of graphData.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [graphData.nodes]);

  const activeSelectedId = useMemo(() => {
    if (selectedId && nodeById.has(selectedId)) return selectedId;
    if (focusHops > 0 && activeCenterId && nodeById.has(activeCenterId)) {
      return activeCenterId;
    }
    return null;
  }, [selectedId, nodeById, focusHops, activeCenterId]);

  const activePinnedSpotlightId = useMemo(() => {
    if (focusHops !== 0) return null;
    return pinnedSpotlightId && nodeById.has(pinnedSpotlightId)
      ? pinnedSpotlightId
      : null;
  }, [focusHops, pinnedSpotlightId, nodeById]);

  // Search matching & fly-to cursor
  const searchMatchIds = useMemo(
    () => computePlanetSearchMatches(graphData.nodes, searchQuery),
    [graphData.nodes, searchQuery]
  );
  const searchMatchSet = useMemo(
    () => new Set(searchMatchIds),
    [searchMatchIds]
  );
  const clampedSearchCursor =
    searchMatchIds.length > 0
      ? Math.min(searchCursor, searchMatchIds.length - 1)
      : 0;
  const activeSearchId =
    searchMatchIds.length > 0 ? searchMatchIds[clampedSearchCursor] : null;

  const jumpToSearchMatch = useCallback(
    (index: number) => {
      if (searchMatchIds.length === 0) return;
      const len = searchMatchIds.length;
      const wrapped = ((index % len) + len) % len;
      const targetId = searchMatchIds[wrapped];
      setSearchCursor(wrapped);
      setSelectedId(targetId);
      if (focusHops === 0) {
        setPinnedSpotlightId(targetId);
      }
      canvasRef.current?.focusNode(targetId, 1.45, 320);
    },
    [searchMatchIds, focusHops]
  );

  // Timelapse progression & visibility slicing
  const clampedTimelapseStep =
    graphData.docCount > 0
      ? Math.min(Math.max(1, timelapseStep), graphData.docCount)
      : 0;

  useEffect(() => {
    if (!timelapseOpen || !timelapsePlaying || graphData.docCount <= 1) return;
    const intervalMs =
      timelapseSpeed === 4 ? 95 : timelapseSpeed === 2 ? 190 : 380;
    const timer = window.setInterval(() => {
      setTimelapseStep((prev) => {
        if (prev >= graphData.docCount) {
          setTimelapsePlaying(false);
          return graphData.docCount;
        }
        const next = prev + 1;
        if (next >= graphData.docCount) {
          setTimelapsePlaying(false);
        }
        return next;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [timelapseOpen, timelapsePlaying, timelapseSpeed, graphData.docCount]);

  const timelapseVis = useMemo(() => {
    if (!timelapseOpen) return null;
    return computeTimelapseVisibility(
      graphData.nodes,
      graphData.links,
      clampedTimelapseStep
    );
  }, [timelapseOpen, graphData.nodes, graphData.links, clampedTimelapseStep]);

  // Apply URL deep-link initial focus once after mount
  useEffect(() => {
    if (!initialFocusId) return;
    if (appliedInitialFocusRef.current === initialFocusId) return;
    if (!nodeById.has(initialFocusId)) return;
    appliedInitialFocusRef.current = initialFocusId;
    setSelectedId(initialFocusId);
    setPinnedSpotlightId(initialFocusId);
    const timer = window.setTimeout(() => {
      canvasRef.current?.focusNode(initialFocusId, 1.38, 360);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [initialFocusId, nodeById]);

  // Keyboard Escape cascade
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isFullscreen) {
        setIsFullscreen(false);
      } else if (showConfigPanel) {
        setShowConfigPanel(false);
      } else if (timelapseOpen) {
        setTimelapseOpen(false);
        setTimelapsePlaying(false);
      } else if (searchQuery) {
        setSearchQuery('');
      } else if (pinnedSpotlightId) {
        setPinnedSpotlightId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isFullscreen,
    showConfigPanel,
    timelapseOpen,
    searchQuery,
    pinnedSpotlightId,
  ]);

  const updateConfig = useCallback((patch: Partial<PlanetGraphConfig>) => {
    setConfig((prev) => sanitizePlanetConfig({ ...prev, ...patch }));
  }, []);

  const handleResetConfig = useCallback(() => {
    setConfig({ ...DEFAULT_PLANET_CONFIG });
  }, []);

  const handleChangeFocusHops = useCallback(
    (nextHops: 0 | 1 | 2) => {
      setFocusHops(nextHops);
      setMentionOverride(null);
      setPinnedSpotlightId(null);
      const isKnownStudio =
        config.showStudioOutbound &&
        Boolean(selectedId?.startsWith('studio:')) &&
        Boolean(
          studioOutboundInput?.packets.some(
            (p) => `studio:${p.slug}` === selectedId
          )
        );
      if (
        nextHops > 0 &&
        (!selectedId || (!docs.some((d) => d.id === selectedId) && !isKnownStudio))
      ) {
        setSelectedId(getFallbackDocId(docs));
      }
    },
    [selectedId, docs, config.showStudioOutbound, studioOutboundInput]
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

  const handleToggleTimelapse = useCallback(() => {
    setTimelapseOpen((prev) => {
      if (!prev) {
        setTimelapseStep(graphData.docCount > 0 ? 1 : 0);
        setTimelapsePlaying(graphData.docCount > 1);
        setPinnedSpotlightId(null);
        return true;
      }
      setTimelapsePlaying(false);
      return false;
    });
  }, [graphData.docCount]);

  const handleSelectCanvasNode = useCallback(
    (nodeId: string | null) => {
      setSelectedId(nodeId);
      if (focusHops === 0) {
        setPinnedSpotlightId(nodeId);
      }
    },
    [focusHops]
  );

  const handleDoubleClickCanvasNode = useCallback(
    (nodeId: string) => {
      const node = nodeById.get(nodeId);
      if (!node) return;
      if (node.kind === 'doc') {
        onNavigateDoc(node.id);
      } else if (node.kind === 'studio' && node.studioPacket?.slug) {
        router.push(
          `/studio?tab=director&slug=${encodeURIComponent(node.studioPacket.slug)}`
        );
      }
    },
    [nodeById, onNavigateDoc, router]
  );

  const selectedNode = activeSelectedId ? nodeById.get(activeSelectedId) ?? null : null;
  const selectedDoc = selectedNode?.kind === 'doc' ? selectedNode.doc ?? null : null;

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

  const downstreamStudioNodes = useMemo(() => {
    if (!selectedDoc) return [];
    const studioIds = new Set<string>();
    for (const l of graphData.links) {
      if (l.kind === 'studio' && l.sourceId === selectedDoc.id) {
        studioIds.add(l.targetId);
      }
    }
    return graphData.nodes.filter((n) => n.kind === 'studio' && studioIds.has(n.id));
  }, [selectedDoc, graphData.links, graphData.nodes]);

  const studioUpstreamDocs = useMemo(() => {
    if (!selectedNode || selectedNode.kind !== 'studio') return [];
    const docIds = new Set<string>();
    for (const l of graphData.links) {
      if (l.kind === 'studio' && l.targetId === selectedNode.id) {
        docIds.add(l.sourceId);
      }
    }
    return graphData.nodes
      .filter((n) => n.kind === 'doc' && docIds.has(n.id))
      .sort((a, b) => b.degree - a.degree || a.label.localeCompare(b.label, 'zh-CN'));
  }, [selectedNode, graphData.links, graphData.nodes]);

  const taggedDocsList = useMemo(() => {
    if (!selectedNode || selectedNode.kind !== 'tag') return [];
    const linkedIds = new Set<string>();
    for (const l of graphData.links) {
      if (l.kind !== 'tag') continue;
      if (l.targetId === selectedNode.id) linkedIds.add(l.sourceId);
      else if (l.sourceId === selectedNode.id) linkedIds.add(l.targetId);
    }
    return graphData.nodes
      .filter((n) => n.kind === 'doc' && linkedIds.has(n.id))
      .sort((a, b) => b.degree - a.degree || a.label.localeCompare(b.label, 'zh-CN'));
  }, [selectedNode, graphData.links, graphData.nodes]);

  const topHubNodes = useMemo(() => {
    return graphData.nodes
      .filter((n) => n.kind === 'doc')
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 6);
  }, [graphData.nodes]);

  const isCosmos = config.theme === 'cosmos';
  const autoFitTrigger = `${focusHops}|${docs.length}|${
    effectiveEdgeKinds.mention ? 1 : 0
  }|${isFullscreen ? 1 : 0}`;

  const focusAndHighlightNode = useCallback(
    (nodeId: string, zoom = 1.38) => {
      setSelectedId(nodeId);
      if (focusHops === 0) {
        setPinnedSpotlightId(nodeId);
      }
      canvasRef.current?.focusNode(nodeId, zoom, 320);
    },
    [focusHops]
  );

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 grid grid-cols-1 gap-4 bg-[var(--bg-canvas)] p-4 lg:grid-cols-[minmax(0,1fr)_340px]'
          : 'grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]'
      }
    >
      {/* Left: Galaxy Canvas Shell */}
      <div
        className={`flex flex-col overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] ${
          isFullscreen
            ? 'h-full'
            : 'h-[calc(100vh-240px)] min-h-[560px] max-h-[820px]'
        }`}
      >
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] bg-white px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
            {/* Scope Switcher */}
            <div className="flex items-center gap-1">
              <span className="flex items-center gap-1 font-medium text-[var(--ink-secondary)]">
                <Focus className="h-3.5 w-3.5" />
                星域：
              </span>
              {(
                [
                  { val: 0, label: '全星系' },
                  { val: 1, label: '1 跳星团' },
                  { val: 2, label: '2 跳星团' },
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
                  className="ml-0.5 inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                  title="取消聚光灯高亮"
                >
                  <X className="h-3 w-3" />
                  <span>取消聚焦</span>
                </button>
              )}
            </div>

            <div className="hidden h-4 w-px bg-[var(--line-hairline)] sm:block" />

            {/* Edge Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              {EDGE_KINDS.map((kind) => {
                const meta = EDGE_META[kind];
                const enabled = effectiveEdgeKinds[kind];
                const count = graphData.edgeCountsByKind[kind];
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
                        className="inline-block w-3 border-t-2 border-dashed"
                        style={{ borderColor: meta.color }}
                      />
                    ) : (
                      <span
                        className="inline-block h-0.5 w-3 rounded-full"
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

            <div className="hidden h-4 w-px bg-[var(--line-hairline)] xl:block" />

            {/* In-Canvas Instant Search & Fly-To */}
            <div className="flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchCursor(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchMatchIds.length > 0) {
                    e.preventDefault();
                    const nextIdx = e.shiftKey
                      ? clampedSearchCursor - 1
                      : activeSearchId === selectedId
                        ? clampedSearchCursor + 1
                        : clampedSearchCursor;
                    jumpToSearchMatch(nextIdx);
                  }
                }}
                placeholder="搜星球/标签…"
                className="w-28 bg-transparent text-[11px] text-[var(--ink-primary)] placeholder:text-slate-400 focus:outline-none sm:w-36"
              />
              {searchQuery && (
                <>
                  <span className="font-mono text-[10px] text-[var(--ink-secondary)] tabular-nums">
                    {searchMatchIds.length > 0
                      ? `${clampedSearchCursor + 1}/${searchMatchIds.length}`
                      : '0'}
                  </span>
                  {searchMatchIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => jumpToSearchMatch(clampedSearchCursor - 1)}
                        className="rounded p-0.5 text-[var(--ink-secondary)] hover:bg-slate-200/70 hover:text-[var(--ink-primary)]"
                        title="上一个匹配星球 (Shift+Enter)"
                      >
                        <ChevronUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpToSearchMatch(clampedSearchCursor + 1)}
                        className="rounded p-0.5 text-[var(--ink-secondary)] hover:bg-slate-200/70 hover:text-[var(--ink-primary)]"
                        title="下一个匹配星球 (Enter)"
                      >
                        <ChevronDown className="h-3 w-3" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="rounded p-0.5 text-[var(--ink-secondary)] hover:bg-slate-200/70 hover:text-[var(--ink-primary)]"
                    title="清空搜索"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Right Action Cluster */}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
              {graphData.docCount} 星球
              {graphData.tagCount > 0 ? ` + ${graphData.tagCount} 标签` : ''}
              {graphData.studioCount > 0 ? ` + ${graphData.studioCount} 作品` : ''} ·{' '}
              {graphData.links.length} 边
            </span>
            <button
              type="button"
              onClick={() =>
                updateConfig({ showStudioOutbound: !config.showStudioOutbound })
              }
              aria-pressed={config.showStudioOutbound}
              aria-label="显示创作作品（Studio 出站图层）"
              title="显示创作作品（Studio 出站图层）"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                config.showStudioOutbound
                  ? 'border-cyan-500 bg-cyan-50 text-cyan-800'
                  : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
              }`}
            >
              <Clapperboard className="h-3.5 w-3.5 text-cyan-600" />
              <span>
                {studioLoading ? '加载 Studio…' : '显示创作作品（Studio 出站图层）'}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                updateConfig({ theme: isCosmos ? 'paper' : 'cosmos' })
              }
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              title={isCosmos ? '切换到浅色纸面' : '切换到深空星海'}
            >
              {isCosmos ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  <span className="hidden sm:inline">浅色</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="hidden sm:inline">深空</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleToggleTimelapse}
              aria-pressed={timelapseOpen}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                timelapseOpen
                  ? 'border-blue-500 bg-blue-50 text-blue-800'
                  : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
              }`}
              title="按时间或知识层级演绎星系生长动画"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>生长回放</span>
            </button>
            <button
              type="button"
              onClick={() => setShowConfigPanel((v) => !v)}
              aria-pressed={showConfigPanel}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                showConfigPanel
                  ? 'border-blue-500 bg-blue-50 text-blue-800'
                  : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
              }`}
              title="调整物理引力、标签节点与显示阈值"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>图谱设置</span>
            </button>
            <button
              type="button"
              onClick={() => canvasRef.current?.fitView(280)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              title="自适应缩放并居中星图"
            >
              <Scan className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">适配全图</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              title={isFullscreen ? '退出全屏 (Esc)' : '全屏探索星图'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">退出全屏</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">全屏</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Interactive Canvas Area */}
        <div className="relative min-h-0 flex-1">
          <PlanetCanvas
            ref={canvasRef}
            nodes={graphData.nodes}
            links={graphData.links}
            config={config}
            selectedId={activeSelectedId}
            pinnedSpotlightId={activePinnedSpotlightId}
            searchMatchIds={searchMatchSet}
            activeSearchId={activeSearchId}
            visibleNodeIds={timelapseVis?.visibleNodeIds ?? null}
            visibleLinkIds={timelapseVis?.visibleLinkIds ?? null}
            centerNodeId={focusHops > 0 ? activeCenterId : null}
            autoFitTrigger={autoFitTrigger}
            onSelectNode={handleSelectCanvasNode}
            onDoubleClickNode={handleDoubleClickCanvasNode}
          />

          {/* Bottom-Left HUD: Legend + Quick ColorBy + Zoom Controls */}
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-col gap-2">
            <div
              className={`pointer-events-auto flex flex-col gap-2 rounded-xl border px-3 py-2 text-[11px] shadow-lg backdrop-blur-md ${
                isCosmos
                  ? 'border-slate-700/75 bg-slate-900/82 text-slate-200'
                  : 'border-[var(--line-hairline)] bg-white/90 text-[var(--ink-primary)]'
              }`}
            >
              <div className="flex flex-wrap items-center gap-1">
                <span
                  className={`mr-1 text-[10px] font-semibold ${
                    isCosmos ? 'text-slate-400' : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  着色:
                </span>
                {COLOR_BY_PILLS.map((pill) => {
                  const active = config.colorBy === pill.val;
                  return (
                    <button
                      key={pill.val}
                      type="button"
                      onClick={() => updateConfig({ colorBy: pill.val })}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                        active
                          ? isCosmos
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-blue-600 text-white'
                          : isCosmos
                            ? 'text-slate-300 hover:bg-slate-800'
                            : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
                <div
                  className={`ml-auto flex items-center gap-0.5 border-l pl-1.5 ${
                    isCosmos ? 'border-slate-700/80' : 'border-[var(--line-hairline)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => canvasRef.current?.zoomBy(1.28)}
                    className={`rounded p-1 ${
                      isCosmos ? 'hover:bg-slate-800' : 'hover:bg-[var(--bg-tint)]'
                    }`}
                    title="放大"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => canvasRef.current?.zoomBy(0.78)}
                    className={`rounded p-1 ${
                      isCosmos ? 'hover:bg-slate-800' : 'hover:bg-[var(--bg-tint)]'
                    }`}
                    title="缩小"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => canvasRef.current?.fitView(280)}
                    className={`rounded p-1 ${
                      isCosmos ? 'hover:bg-slate-800' : 'hover:bg-[var(--bg-tint)]'
                    }`}
                    title="居中适配全图"
                  >
                    <Scan className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {graphData.legendItems.map((item) => (
                  <span
                    key={item.key}
                    className="inline-flex items-center gap-1.5 text-[10px]"
                  >
                    {item.isTag ? (
                      <span
                        className="inline-block h-2 w-2 rotate-45 border"
                        style={{ borderColor: item.color }}
                      />
                    ) : item.isStudio ? (
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-sm border-2"
                        style={{ borderColor: item.color }}
                      />
                    ) : (
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                    )}
                    <span>{item.label}</span>
                    <span
                      className={`font-mono tabular-nums ${
                        isCosmos ? 'text-slate-400' : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {item.count}
                    </span>
                  </span>
                ))}
                {config.showStudioOutbound &&
                  !studioLoading &&
                  (studioError || graphData.studioCount === 0) && (
                    <span
                      className={`text-[10px] ${
                        isCosmos ? 'text-slate-400' : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {studioError
                        ? 'Studio 出站图层暂不可用'
                        : '当前筛选下无匹配 Studio 作品'}
                    </span>
                  )}
              </div>
            </div>
          </div>

          {/* Bottom-Center Timelapse Controls */}
          {timelapseOpen && (
            <div
              className={`absolute bottom-3 left-1/2 z-20 flex w-[min(560px,calc(100%-24px))] -translate-x-1/2 flex-col gap-2 rounded-xl border px-3.5 py-2.5 text-xs shadow-xl backdrop-blur-md ${
                isCosmos
                  ? 'border-slate-700/80 bg-slate-900/92 text-slate-100'
                  : 'border-[var(--line-hairline)] bg-white/95 text-[var(--ink-primary)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!timelapsePlaying && clampedTimelapseStep >= graphData.docCount) {
                        setTimelapseStep(1);
                      }
                      setTimelapsePlaying((p) => !p);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      isCosmos
                        ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                        : 'bg-blue-600 text-white hover:bg-blue-700'
                    }`}
                  >
                    {timelapsePlaying ? (
                      <>
                        <Pause className="h-3 w-3" />
                        <span>暂停</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" />
                        <span>播放</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimelapseStep(graphData.docCount > 0 ? 1 : 0);
                      setTimelapsePlaying(graphData.docCount > 1);
                    }}
                    className={`rounded-md border p-1 transition ${
                      isCosmos
                        ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                        : 'border-[var(--line-hairline)] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                    }`}
                    title="从头重播"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>

                  {/* Speed Pills */}
                  <div
                    className={`ml-1 inline-flex rounded-md border p-0.5 text-[10px] font-mono ${
                      isCosmos
                        ? 'border-slate-700 bg-slate-950/60'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    {([1, 2, 4] as const).map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setTimelapseSpeed(spd)}
                        className={`rounded px-1.5 py-0.5 font-semibold transition ${
                          timelapseSpeed === spd
                            ? isCosmos
                              ? 'bg-sky-500 text-slate-950'
                              : 'bg-blue-600 text-white'
                            : isCosmos
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-[var(--ink-secondary)]'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* Order Switcher */}
                <div className="flex items-center gap-1.5">
                  <div
                    className={`inline-flex rounded-md border p-0.5 text-[10px] font-medium ${
                      isCosmos
                        ? 'border-slate-700 bg-slate-950/60'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    {(
                      [
                        { val: 'mtime', label: '按时间演化' },
                        { val: 'layer', label: '按四层流向' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setTimelapseOrder(opt.val)}
                        className={`rounded px-2 py-0.5 transition ${
                          timelapseOrder === opt.val
                            ? isCosmos
                              ? 'bg-slate-700 text-white'
                              : 'bg-white text-[var(--ink-primary)] shadow-2xs'
                            : isCosmos
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-[var(--ink-secondary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTimelapseOpen(false);
                      setTimelapsePlaying(false);
                    }}
                    className={`rounded p-1 ${
                      isCosmos
                        ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                    }`}
                    title="退出生长回放 (Esc)"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <input
                  type="range"
                  min={graphData.docCount > 0 ? 1 : 0}
                  max={Math.max(1, graphData.docCount)}
                  step={1}
                  value={clampedTimelapseStep}
                  onChange={(e) => {
                    setTimelapsePlaying(false);
                    setTimelapseStep(Number(e.target.value));
                  }}
                  className={`h-1.5 flex-1 cursor-pointer ${
                    isCosmos ? 'accent-sky-400' : 'accent-blue-600'
                  }`}
                />
                <span className="shrink-0 font-mono text-[11px] tabular-nums">
                  {clampedTimelapseStep} / {graphData.docCount}
                </span>
              </div>

              {timelapseVis?.latestDoc && (
                <div
                  className={`flex items-center gap-1.5 truncate text-[11px] ${
                    isCosmos ? 'text-sky-300' : 'text-blue-700'
                  }`}
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span className="truncate font-medium">
                    当前点亮：{timelapseVis.latestDoc.label}
                  </span>
                  {timelapseVis.latestDoc.layer && (
                    <span
                      className={`shrink-0 rounded px-1 py-0.2 text-[10px] ${
                        isCosmos
                          ? 'bg-slate-800 text-slate-300'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {LAYER_META[timelapseVis.latestDoc.layer].shortLabel}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Top-Right Obsidian Config Panel */}
          {showConfigPanel && (
            <PlanetConfigPanel
              config={config}
              tagCount={graphData.tagCount}
              studioCount={graphData.studioCount}
              onChange={updateConfig}
              onResetConfig={handleResetConfig}
              onReheat={() => canvasRef.current?.reheat(0.7)}
              onClose={() => setShowConfigPanel(false)}
            />
          )}
        </div>
      </div>

      {/* Right Planet Inspector */}
      <aside
        className={`flex flex-col rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 ${
          isFullscreen
            ? 'h-full overflow-hidden'
            : 'lg:h-[calc(100vh-240px)] lg:min-h-[560px] lg:max-h-[820px] lg:overflow-hidden'
        }`}
      >
        {selectedDoc && selectedNode ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span
                className={`rounded border px-2 py-0.5 text-xs font-medium ${
                  LAYER_META[selectedDoc.layer].badgeClass
                }`}
              >
                {LAYER_META[selectedDoc.layer].label}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                  MASTERY_META[selectedNode.mastery ?? 'untested'].badgeClass
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      MASTERY_META[selectedNode.mastery ?? 'untested'].dotColor,
                  }}
                />
                {MASTERY_META[selectedNode.mastery ?? 'untested'].label}
              </span>
            </div>

            <h3 className="mt-3 text-base font-semibold leading-snug text-[var(--ink-primary)]">
              {selectedDoc.title}
            </h3>
            <p className="mt-1 font-mono text-[11px] text-[var(--ink-secondary)]">
              {selectedDoc.relPath}
            </p>

            {selectedDoc.tags.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1">
                {selectedDoc.tags.slice(0, 8).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      if (!config.showTags) {
                        updateConfig({ showTags: true });
                      }
                      setSearchQuery(tag);
                      setSearchCursor(0);
                    }}
                    className="inline-flex items-center gap-0.5 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)] hover:border-pink-300 hover:text-pink-700"
                    title={`筛选或展示标签 #${tag}`}
                  >
                    <Tag className="h-2.5 w-2.5" />
                    <span>{tag}</span>
                  </button>
                ))}
              </div>
            )}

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
                onClick={() =>
                  void openLocalFile(selectedDoc.relPath, { mode: openMode })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                title={selectedDoc.fileUri}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>
                  {openMode === 'file'
                    ? '本地打开'
                    : OPEN_MODE_META[openMode].shortLabel}
                </span>
              </button>
              <button
                type="button"
                onClick={() => canvasRef.current?.focusNode(selectedDoc.id, 1.45, 320)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                title="飞跃居中到当前星球"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>飞跃定位</span>
              </button>
              {focusHops === 0 && (
                <button
                  type="button"
                  onClick={() => handleChangeFocusHops(1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100"
                >
                  <Focus className="h-3.5 w-3.5" />
                  <span>1 跳星团</span>
                </button>
              )}
            </div>

            <div className="mt-5 min-h-0 flex-1 overflow-y-auto border-t border-[var(--line-hairline)] pt-4">
              <div className="mb-2 text-xs font-semibold text-[var(--ink-secondary)]">
                直接关联星球（{neighborList.length}）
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
                          onClick={() => focusAndHighlightNode(item.doc.id)}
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

              {downstreamStudioNodes.length > 0 && (
                <div className="mt-4 border-t border-[var(--line-hairline)] pt-3">
                  <div className="mb-2 text-xs font-semibold text-cyan-800">
                    衍生出站作品（{downstreamStudioNodes.length}）
                  </div>
                  <ul className="space-y-1.5 text-xs">
                    {downstreamStudioNodes.map((sn) => {
                      const slug = sn.studioPacket?.slug ?? '';
                      const stageKey = sn.studioPacket?.stage as StudioStage | undefined;
                      const stageMeta = stageKey ? STUDIO_STAGE_META[stageKey] : null;
                      return (
                        <li key={sn.id} className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => focusAndHighlightNode(sn.id)}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left hover:border-cyan-200 hover:bg-cyan-50/40"
                          >
                            <span className="truncate font-medium text-[var(--ink-primary)]">
                              {sn.label}
                            </span>
                            {stageMeta && (
                              <span
                                className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${stageMeta.badgeClass}`}
                              >
                                {stageMeta.label}
                              </span>
                            )}
                          </button>
                          {slug && (
                            <Link
                              href={`/studio?tab=director&slug=${encodeURIComponent(slug)}`}
                              className="shrink-0 rounded p-1.5 text-cyan-700 hover:bg-cyan-50"
                              title="在 Studio 导演台打开"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          </>
        ) : selectedNode &&
          selectedNode.kind === 'studio' &&
          selectedNode.studioPacket ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-xs font-medium text-cyan-800">
                <Clapperboard className="h-3 w-3" />
                <span>Studio 出站作品</span>
              </span>
              {selectedNode.studioPacket.stage && (
                <span
                  className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                    STUDIO_STAGE_META[
                      selectedNode.studioPacket.stage as StudioStage
                    ]?.badgeClass ?? 'border-slate-200 bg-slate-100 text-slate-700'
                  }`}
                >
                  {STUDIO_STAGE_META[
                    selectedNode.studioPacket.stage as StudioStage
                  ]?.label ?? selectedNode.studioPacket.stage}
                </span>
              )}
            </div>

            <h3 className="mt-3 text-base font-semibold leading-snug text-[var(--ink-primary)]">
              {selectedNode.label}
            </h3>
            <p className="mt-1 font-mono text-[11px] text-[var(--ink-secondary)]">
              studio/{selectedNode.studioPacket.slug}/
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
              基于核心知识库沉淀衍生的对外创作制作包，不纳入间隔复习与四层基础健康台账。
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href={`/studio?tab=director&slug=${encodeURIComponent(selectedNode.studioPacket.slug)}`}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-2 text-xs font-medium text-white hover:bg-cyan-800"
              >
                <Clapperboard className="h-3.5 w-3.5" />
                <span>进入 Studio 导演台</span>
              </Link>
              <button
                type="button"
                onClick={() =>
                  canvasRef.current?.focusNode(selectedNode.id, 1.45, 320)
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                title="飞跃居中到当前出站节点"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>飞跃定位</span>
              </button>
              {focusHops === 0 && (
                <button
                  type="button"
                  onClick={() => handleChangeFocusHops(1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-2 text-xs font-medium text-cyan-800 hover:bg-cyan-100"
                >
                  <Focus className="h-3.5 w-3.5" />
                  <span>1 跳星团</span>
                </button>
              )}
            </div>

            <div className="mt-5 min-h-0 flex-1 overflow-y-auto border-t border-[var(--line-hairline)] pt-4">
              <div className="mb-2 text-xs font-semibold text-[var(--ink-secondary)]">
                溯源上游知识星球（{studioUpstreamDocs.length}）
              </div>
              {studioUpstreamDocs.length === 0 ? (
                <p className="text-xs text-slate-400">当前筛选范围内无上游节点</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {studioUpstreamDocs.map((dn) => (
                    <li key={dn.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => focusAndHighlightNode(dn.id)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left hover:border-[var(--line-hairline)] hover:bg-[var(--bg-canvas)]"
                      >
                        <span className="truncate font-medium text-[var(--ink-primary)]">
                          {dn.label}
                        </span>
                        {dn.layer && (
                          <span className="shrink-0 rounded bg-[var(--bg-tint)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]">
                            {LAYER_META[dn.layer].shortLabel}
                          </span>
                        )}
                      </button>
                      <Link
                        href={docHref(dn.id)}
                        className="shrink-0 rounded p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-blue-600"
                        title="打开阅读"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : selectedNode && selectedNode.kind === 'tag' ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded border border-pink-200 bg-pink-50 px-2 py-0.5 text-xs font-medium text-pink-700">
                <Tag className="h-3 w-3" />
                <span>标签引力枢纽</span>
              </span>
              <span className="font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
                {taggedDocsList.length} 篇关联
              </span>
            </div>

            <h3 className="mt-3 font-mono text-base font-semibold text-[var(--ink-primary)]">
              {selectedNode.label}
            </h3>
            <p className="mt-1 text-xs text-[var(--ink-secondary)]">
              共享该 Frontmatter 标签的知识星球会受标签引力聚拢成星团。
            </p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => canvasRef.current?.focusNode(selectedNode.id, 1.38, 320)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>居中定位该标签</span>
              </button>
            </div>

            <div className="mt-5 min-h-0 flex-1 overflow-y-auto border-t border-[var(--line-hairline)] pt-4">
              <div className="mb-2 text-xs font-semibold text-[var(--ink-secondary)]">
                所属知识星球（{taggedDocsList.length}）
              </div>
              <ul className="space-y-1.5 text-xs">
                {taggedDocsList.map((dn) => (
                  <li key={dn.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => focusAndHighlightNode(dn.id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left hover:border-[var(--line-hairline)] hover:bg-[var(--bg-canvas)]"
                    >
                      <span className="truncate font-medium text-[var(--ink-primary)]">
                        {dn.label}
                      </span>
                      {dn.layer && (
                        <span className="shrink-0 rounded bg-[var(--bg-tint)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]">
                          {LAYER_META[dn.layer].shortLabel}
                        </span>
                      )}
                    </button>
                    <Link
                      href={docHref(dn.id)}
                      className="shrink-0 rounded p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-blue-600"
                      title="打开阅读"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
                <Orbit className="h-4 w-4 text-blue-600" />
                <span>星球关系图操作指南</span>
              </div>
              <ul className="space-y-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                <li>• <strong>拖动任意星球</strong>：相邻星团呈真实弹簧物理联动。</li>
                <li>• <strong>滚轮缩放</strong>：以指针为中心缩放，放大后逐级渐显笔记标题。</li>
                <li>• <strong>悬停 / 单击星球</strong>：点亮一跳聚光灯与对应语义连线色彩。</li>
                <li>• <strong>双击星球</strong>：直接跳转对应 Markdown 笔记阅读与自测。</li>
              </ul>

              {topHubNodes.length > 0 && (
                <div className="border-t border-[var(--line-hairline)] pt-4">
                  <div className="mb-2 text-xs font-semibold text-[var(--ink-secondary)]">
                    核心枢纽星球（点击飞跃直达）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {topHubNodes.map((hub) => (
                      <button
                        key={hub.id}
                        type="button"
                        onClick={() => focusAndHighlightNode(hub.id, 1.4)}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-left text-[11px] font-medium text-[var(--ink-primary)] transition hover:border-blue-300 hover:bg-blue-50/50"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: hub.color }}
                        />
                        <span className="truncate">{hub.label}</span>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--ink-secondary)] tabular-nums">
                          {hub.degree}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-[var(--line-hairline)] pt-3 text-[11px] text-[var(--ink-secondary)]">
              提示：点击右上角「图谱设置」可开启标签引力节点或调节 Obsidian 物理斥力与弹力。
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
