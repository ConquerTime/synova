'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Moon,
  Orbit,
  Sun,
} from 'lucide-react';
import { useKb } from './KbProvider';
import { PlanetCanvas } from './PlanetCanvas';
import {
  buildPlanetGraphData,
  DEFAULT_PLANET_CONFIG,
  type PlanetGraphConfig,
  type PlanetTheme,
} from '@/lib/kb/planet-graph';
import { docHref } from '@/lib/kb/ui-meta';

interface LocalPlanetGraphProps {
  docId: string;
  onNavigateDoc?: (docId: string) => void;
}

const ALL_EDGE_KINDS = {
  source: true,
  prereq: true,
  related: true,
  mention: true,
} as const;

export function LocalPlanetGraph({ docId, onNavigateDoc }: LocalPlanetGraphProps) {
  const { corpus } = useKb();
  const router = useRouter();

  const [expanded, setExpanded] = useState(true);
  const [hops, setHops] = useState<1 | 2>(1);
  const [theme, setTheme] = useState<PlanetTheme>('paper');

  const localConfig = useMemo<PlanetGraphConfig>(
    () => ({
      ...DEFAULT_PLANET_CONFIG,
      theme,
      showStarfield: theme === 'cosmos',
      showTags: false,
      showOrphans: true,
      nodeSizeScale: 0.4,
      linkThickness: 0.95,
      textFadeThreshold: 0.55,
      centerForce: 0.14,
      repelForce: 150,
      linkForce: 0.55,
      linkDistance: 64,
    }),
    [theme]
  );

  const graphData = useMemo(() => {
    if (!corpus) return null;
    return buildPlanetGraphData({
      docs: corpus.graphDocs ?? corpus.docs,
      edges: corpus.edges,
      reviewState: corpus.reviewState,
      enabledEdgeKinds: ALL_EDGE_KINDS,
      focusHops: hops,
      centerId: docId,
      showTags: false,
      showOrphans: true,
      colorBy: 'layer',
      theme,
      nodeSizeScale: localConfig.nodeSizeScale,
      timelapseOrder: 'mtime',
    });
  }, [corpus, hops, docId, theme, localConfig.nodeSizeScale]);

  const neighborCount = graphData ? Math.max(0, graphData.docCount - 1) : 0;
  const isCosmos = theme === 'cosmos';

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)]">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-1.5 border-b border-[var(--line-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 items-center gap-1.5 font-semibold text-[var(--ink-primary)] hover:text-blue-700"
        >
          <Orbit className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span className="truncate">局部星球图</span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <div className="inline-flex rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-0.5 text-[10px] font-medium">
            {([1, 2] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHops(h)}
                className={`rounded px-1.5 py-0.5 transition ${
                  hops === h
                    ? 'bg-blue-600 text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {h} 跳
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'cosmos' ? 'paper' : 'cosmos'))}
            className="rounded border border-[var(--line-hairline)] bg-white p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
            title={isCosmos ? '切换浅色局部星图' : '切换深空局部星图'}
          >
            {isCosmos ? (
              <Sun className="h-3 w-3 text-amber-500" />
            ) : (
              <Moon className="h-3 w-3 text-indigo-600" />
            )}
          </button>

          <Link
            href={`/explore?view=galaxy&focus=${encodeURIComponent(docId)}`}
            className="inline-flex items-center gap-0.5 rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-700 hover:bg-blue-50"
            title="在全景星球图谱中聚焦打开"
          >
            <span>全景</span>
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {expanded && (
        <>
          <div className="relative h-[220px] w-full">
            {graphData && graphData.nodes.length > 0 ? (
              <PlanetCanvas
                nodes={graphData.nodes}
                links={graphData.links}
                config={localConfig}
                selectedId={docId}
                centerNodeId={docId}
                compact
                autoFitTrigger={`${docId}|${hops}`}
                onSelectNode={(nodeId) => {
                  if (nodeId && nodeId !== docId) {
                    if (onNavigateDoc) onNavigateDoc(nodeId);
                    else router.push(docHref(nodeId));
                  }
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-[11px] text-[var(--ink-secondary)]">
                正在构建局部星图…
              </div>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--line-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[10px] text-[var(--ink-secondary)]">
            <span>
              {neighborCount > 0
                ? `${neighborCount} 个相邻星球 · 点击直达 · 拖拽可联动`
                : '暂无相邻关联 · 可点击右上角在全星系中探索'}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
