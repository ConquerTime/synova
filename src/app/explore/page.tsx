'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FolderTree, LayoutGrid, Network, Orbit } from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { KnowledgeGraph } from '@/components/KnowledgeGraph';
import { PlanetGraphView } from '@/components/PlanetGraphView';
import { CoverageMatrix } from '@/components/CoverageMatrix';
import { DirectoryView } from '@/components/DirectoryView';
import {
  buildExploreHref,
  parseExploreDocId,
  parseExploreView,
  type ExploreView,
} from '@/lib/kb/explore-url';
import {
  ALL_LAYERS,
  docHref,
  LAYER_META,
  parseLayerParam,
  toggleLayerSelection,
} from '@/lib/kb/ui-meta';
import type { KbLayer, MasteryLevel } from '@/lib/kb/types';

type ViewMode = ExploreView;

function ExploreContent() {
  const { corpus, loading } = useKb();
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlView = parseExploreView(searchParams.get('view'));
  const focusDocId = parseExploreDocId(searchParams.get('focus'));
  const activeDocId = parseExploreDocId(searchParams.get('doc'));

  const [view, setView] = useState<ViewMode>(urlView);
  const [selectedLayers, setSelectedLayers] = useState<KbLayer[]>(() =>
    parseLayerParam(searchParams.get('layer'))
  );
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [masteryFilter, setMasteryFilter] = useState<MasteryLevel | 'all'>('all');
  const [practiceOverride, setPracticeOverride] = useState<boolean | null>(null);

  useEffect(() => {
    setView((prev) => (prev === urlView ? prev : urlView));
  }, [urlView]);

  const changeView = useCallback(
    (next: ViewMode) => {
      setView(next);
      router.replace(buildExploreHref(searchParams, { view: next }), {
        scroll: false,
      });
    },
    [router, searchParams]
  );

  const handleDocChange = useCallback(
    (docId: string | null) => {
      router.replace(
        buildExploreHref(searchParams, {
          view: 'tree',
          docId,
          focusId: null,
        }),
        { scroll: false }
      );
    },
    [router, searchParams]
  );

  const showPractice =
    practiceOverride ?? (view !== 'graph' && view !== 'galaxy');

  const domains = useMemo(() => {
    if (!corpus) return [];
    return Array.from(new Set(corpus.docs.map((d) => d.domain))).sort();
  }, [corpus]);

  const filteredDocs = useMemo(() => {
    if (!corpus) return [];
    const pool = view === 'tree' ? corpus.docs : (corpus.graphDocs ?? corpus.docs);
    return pool.filter((d) => {
      if (
        !showPractice &&
        (d.relPath.startsWith('self/practice/') ||
          d.relPath.startsWith('self/journal/hello-agents-submissions/'))
      ) {
        return false;
      }
      if (selectedLayers.length > 0 && !selectedLayers.includes(d.layer)) return false;
      if (domainFilter !== 'all' && d.domain !== domainFilter) return false;
      if (masteryFilter !== 'all') {
        const m = corpus.reviewState.docs[d.id]?.mastery ?? 'untested';
        if (m !== masteryFilter) return false;
      }
      return true;
    });
  }, [corpus, view, showPractice, selectedLayers, domainFilter, masteryFilter]);

  if (loading || !corpus) {
    return (
      <div className="p-8 text-sm text-[var(--ink-secondary)]">
        正在加载知识网络…
      </div>
    );
  }

  return (
    <div
      className={`mx-auto px-6 py-6 ${
        view === 'graph' || view === 'galaxy' || view === 'tree'
          ? 'max-w-[1520px]'
          : 'max-w-7xl'
      } ${
        view === 'tree'
          ? 'lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden'
          : ''
      }`}
    >
      <header className="mb-5 flex shrink-0 flex-col justify-between gap-4 border-b border-[var(--line-hairline)] pb-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--ink-primary)]">
            知识网络与全景浏览
          </h1>
          <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
            {view === 'galaxy'
              ? 'Obsidian 风格物理力导向星图：星球大小映射连接度，支持拖拽联动、滚轮缩放渐显标题、标签引力聚类、生长回放与双击阅读'
              : view === 'graph'
                ? '知识流向：Sources（原始输入）→ Wiki（整理专题）→ Self（个人实战）→ Spaces（场景冲刺）（可在「布局配置」中自由切换模式、方向与间距）'
                : view === 'tree'
                  ? '树状目录工作台：单击文件即在右侧阅读正文，支持概要 / 脉络 / AI 抽测与关键词过滤（双击或 Enter 全屏）'
                  : '从左至右追溯：Sources（原始输入）→ Wiki（整理专题）→ Self（个人实战）→ Spaces（场景冲刺）'}
          </p>
        </div>

        {/* View Switcher */}
        <div className="inline-flex min-w-max shrink-0 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-1 text-xs font-medium">
          {(
            [
              { id: 'galaxy', label: '星球图谱', icon: Orbit },
              { id: 'graph', label: '语义子图', icon: Network },
              { id: 'matrix', label: '覆盖矩阵', icon: LayoutGrid },
              { id: 'tree', label: '目录与路径', icon: FolderTree },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => changeView(tab.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 transition ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Filter Bar */}
      <div className="mb-5 flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[var(--ink-secondary)]">层级：</span>
          <button
            type="button"
            aria-pressed={selectedLayers.length === 0}
            onClick={() => setSelectedLayers([])}
            className={`rounded-md border px-2 py-1 font-medium transition ${
              selectedLayers.length === 0
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-slate-300 hover:text-[var(--ink-primary)]'
            }`}
          >
            全部
          </button>
          {ALL_LAYERS.map((layer) => {
            const active = selectedLayers.includes(layer);
            const meta = LAYER_META[layer];
            return (
              <button
                key={layer}
                type="button"
                aria-pressed={active}
                title="支持多选；再次点击取消选中"
                onClick={() =>
                  setSelectedLayers((prev) => toggleLayerSelection(prev, layer))
                }
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-medium transition ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-slate-300 hover:text-[var(--ink-primary)]'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: active ? '#ffffff' : meta.barColor,
                  }}
                />
                <span>{meta.shortLabel}</span>
              </button>
            );
          })}
          {selectedLayers.length > 0 && (
            <span className="ml-0.5 text-[11px] text-[var(--ink-secondary)]">
              已选 {selectedLayers.length} 项
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[var(--ink-secondary)]">领域：</span>
          <select
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            className="rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 font-mono text-xs text-[var(--ink-primary)]"
          >
            <option value="all">全部领域</option>
            {domains.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[var(--ink-secondary)]">掌握度：</span>
          <select
            value={masteryFilter}
            onChange={(e) => setMasteryFilter(e.target.value as MasteryLevel | 'all')}
            className="rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-xs text-[var(--ink-primary)]"
          >
            <option value="all">全部</option>
            <option value="untested">未自测</option>
            <option value="gap">需重学</option>
            <option value="partial">有印象</option>
            <option value="strong">已稳固</option>
          </select>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--ink-primary)] select-none hover:bg-[var(--bg-tint)]">
          <input
            type="checkbox"
            checked={showPractice}
            onChange={(e) => setPracticeOverride(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-blue-600"
          />
          <span>含细粒度练习日志</span>
        </label>
      </div>

      {view === 'galaxy' && (
        <PlanetGraphView
          docs={filteredDocs}
          edges={corpus.edges}
          initialFocusId={focusDocId}
          onNavigateDoc={(id) => router.push(docHref(id))}
        />
      )}
      {view === 'graph' && (
        <KnowledgeGraph
          docs={filteredDocs}
          edges={corpus.edges}
          onNavigateDoc={(id) => router.push(docHref(id))}
        />
      )}
      {view === 'matrix' && (
        <CoverageMatrix
          rows={corpus.domainCoverage}
          reviewState={corpus.reviewState}
        />
      )}
      {view === 'tree' && (
        <DirectoryView
          docs={filteredDocs}
          allDocs={corpus.docs}
          reviewState={corpus.reviewState}
          hasExternalFilter={
            selectedLayers.length > 0 ||
            domainFilter !== 'all' ||
            masteryFilter !== 'all'
          }
          initialFocusId={focusDocId}
          activeDocId={activeDocId}
          onDocChange={handleDocChange}
        />
      )}
    </div>
  );
}

export default function ExplorePage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-sm text-[var(--ink-secondary)]">
          正在加载知识网络…
        </div>
      }
    >
      <ExploreContent />
    </Suspense>
  );
}
