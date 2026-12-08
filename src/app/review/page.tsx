'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Circle,
  EyeOff,
  Flame,
  Flag,
  Rocket,
  Route,
  Sparkles,
  X,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { AiRecallPanel } from '@/components/AiRecallPanel';
import { OutlineRecallMode } from '@/components/OutlineRecallMode';
import { MermaidRecallMode } from '@/components/MermaidRecallMode';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { WeakSpotReviewSection } from '@/components/review/WeakSpotReviewSection';
import { docHref, LAYER_META, MASTERY_META } from '@/lib/kb/ui-meta';
import { reconcilePalaceWeakSpots, reconcileWeakSpots } from '@/lib/kb/weak-spots';
import {
  buildRouteQueue,
  computeRouteProgress,
  getRouteProgress,
  resolveQueueCursor,
  isRouteDocCompleted,
  shouldAdvanceQueue,
} from '@/lib/kb/reading-route';
import { useRouteProgress } from '@/components/doc/useRouteProgress';
import type { FsrsRatingKey, KbDocDetail } from '@/lib/kb/types';

type ReviewTab = 'due' | 'sprint' | 'map' | 'weak-spots';

export default function ReviewPage() {
  const {
    corpus,
    loading,
    rateDoc,
    markWeakSpot,
    resolveWeakSpot,
    cleanupWeakSpots,
  } = useKb();
  const [tab, setTab] = useState<ReviewTab>('due');

  // Sprint builder controls
  const [selectedDomain, setSelectedDomain] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>('none');
  const [activeSprintIds, setActiveSprintIds] = useState<string[] | null>(null);

  // Map route builder
  const [selectedMapId, setSelectedMapId] = useState<string>('none');
  const [activeMapId, setActiveMapId] = useState<string | null>(null);
  const { state: routeState, markCompleted: markRouteDocCompleted } =
    useRouteProgress();

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [ratingPending, setRatingPending] = useState(false);
  const ratingPendingRef = useRef(false);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const queueTokenRef = useRef(0);
  const selectDocId = useCallback((docId: string | null) => {
    queueTokenRef.current += 1;
    setSelectedDocId(docId);
  }, []);

  // 深链 `?tab=weak-spots` 在客户端挂载后生效，避免静态页强制 CSR bailout。
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'weak-spots') {
      setTab('weak-spots');
      setSelectedDocId(null);
    }
  }, []);
  const [previewMode, setPreviewMode] = useState<'outline' | 'read'>('outline');
  const [currentDetail, setCurrentDetail] = useState<KbDocDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reviewAiOpen, setReviewAiOpen] = useState(false);

  const spaceDocs = useMemo(
    () => (corpus?.docs ?? []).filter((d) => d.layer === 'spaces'),
    [corpus]
  );

  const domains = useMemo(
    () => Array.from(new Set((corpus?.docs ?? []).map((d) => d.domain))).sort(),
    [corpus]
  );

  const tags = useMemo(() => {
    const s = new Set<string>();
    for (const d of corpus?.docs ?? []) {
      for (const t of d.tags) s.add(t);
    }
    return Array.from(s).sort();
  }, [corpus]);

  const routes = corpus?.routes;

  const activeMapRoute = useMemo(() => {
    if (!activeMapId || !routes) return null;
    return routes.find((route) => route.id === activeMapId) ?? null;
  }, [activeMapId, routes]);

  const mapQueueIds = useMemo(
    () => (activeMapRoute ? buildRouteQueue(activeMapRoute) : []),
    [activeMapRoute]
  );

  const selectedMapRoute = useMemo(() => {
    if (!selectedMapId || selectedMapId === 'none' || !routes) return null;
    return routes.find((route) => route.id === selectedMapId) ?? null;
  }, [selectedMapId, routes]);

  const activeMapProgress = useMemo(
    () => (activeMapRoute ? getRouteProgress(routeState, activeMapRoute.id) : null),
    [activeMapRoute, routeState]
  );

  const activeMapProgressSummary =
    activeMapRoute && activeMapProgress
      ? computeRouteProgress(activeMapRoute, activeMapProgress)
      : null;

  const mapRouteComplete =
    tab === 'map' &&
    !!activeMapRoute &&
    !!activeMapProgressSummary &&
    activeMapProgressSummary.total > 0 &&
    activeMapProgressSummary.completed >= activeMapProgressSummary.total;

  const queueIds = useMemo(() => {
    if (!corpus) return [];
    if (tab === 'due') return corpus.dueIds;
    if (tab === 'map') return mapQueueIds;
    if (tab === 'weak-spots') return [];
    return activeSprintIds ?? [];
  }, [corpus, tab, activeSprintIds, mapQueueIds]);

  const cursor = useMemo(
    () =>
      resolveQueueCursor(
        queueIds,
        selectedDocId,
        tab === 'map' && activeMapProgress
          ? (docId) => isRouteDocCompleted(activeMapProgress, docId)
          : undefined
      ),
    [queueIds, selectedDocId, tab, activeMapProgress]
  );

  const activeDocId = queueIds[cursor] ?? null;

  // If the anchored document disappears from the queue, re-anchor to the
  // fallback position instead of silently jumping back when it reappears.
  useEffect(() => {
    if (!selectedDocId || queueIds.length === 0) return;
    if (queueIds.includes(selectedDocId)) return;
    const fallbackId = queueIds[cursor] ?? null;
    if (fallbackId) selectDocId(fallbackId);
  }, [queueIds, selectedDocId, cursor, selectDocId]);

  // 路线断点的跨标签刷新由 route-progress-store 统一拥有（storage/focus），
  // 页面不再自接监听。

  useEffect(() => {
    if (!activeDocId) {
      setCurrentDetail(null);
      return;
    }
    setReviewAiOpen(false);
    let cancelled = false;
    setDetailLoading(true);
    fetch(`/api/doc?id=${encodeURIComponent(activeDocId)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { doc: KbDocDetail } | null) => {
        if (!cancelled) {
          setCurrentDetail(payload?.doc ?? null);
          setDetailLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDocId]);

  const existingDocIds = useMemo(
    () => new Set((corpus?.docs ?? []).map((d) => d.id)),
    [corpus]
  );

  if (loading || !corpus) {
    return (
      <div className="p-8 text-sm text-[var(--ink-secondary)]">
        正在加载复习中心…
      </div>
    );
  }

  const docsMap = new Map(corpus.docs.map((d) => [d.id, d]));
  const currentMastery = currentDetail
    ? (corpus.reviewState.docs[currentDetail.id]?.mastery ?? 'untested')
    : 'untested';
  const currentWeakSpots = currentDetail
    ? corpus.reviewState.docs[currentDetail.id]?.weakSpots
    : undefined;
  const currentWeakMatches = currentDetail
    ? [
        ...reconcileWeakSpots(
          currentDetail.headingGroups,
          currentDetail.mermaidBlocks,
          currentWeakSpots
        ).matched,
        ...reconcilePalaceWeakSpots(
          currentDetail.palaceBlocks,
          currentWeakSpots
        ).matched,
      ]
    : [];
  const currentActiveWeakCount = currentWeakMatches.length;
  const currentH2WeakCount = currentWeakMatches.filter(
    (item) => item.kind === 'h2'
  ).length;
  const currentMermaidWeakCount = currentWeakMatches.filter(
    (item) => item.kind === 'mermaid'
  ).length;
  const currentWeakAnchorIds = new Set(
    currentWeakMatches
      .filter((item) => item.kind === 'h2')
      .map((item) => item.anchorId)
  );

  const buildSprint = () => {
    if (selectedSpaceId !== 'none') {
      const spaceDoc = docsMap.get(selectedSpaceId);
      const ids = (spaceDoc?.outboundIds ?? []).filter((id) => docsMap.has(id));
      const nextIds = ids.length > 0 ? ids : spaceDoc ? [spaceDoc.id] : [];
      setActiveSprintIds(nextIds);
      selectDocId(nextIds[0] ?? null);
      return;
    }

    const matched = corpus.docs
      .filter((d) => {
        if (selectedDomain !== 'all' && d.domain !== selectedDomain) return false;
        if (selectedTag !== 'all' && !d.tags.includes(selectedTag)) return false;
        return d.layer !== 'spaces';
      })
      .map((d) => d.id);
    setActiveSprintIds(matched);
    selectDocId(matched[0] ?? null);
  };

  const buildMapQueue = () => {
    if (selectedMapId === 'none') return;
    const route = routes?.find((candidate) => candidate.id === selectedMapId);
    setActiveMapId(selectedMapId);
    selectDocId(route ? (buildRouteQueue(route)[0] ?? null) : null);
  };

  const handleRateAndNext = async (rating: FsrsRatingKey) => {
    const ratedDocId = activeDocId;
    if (!ratedDocId || ratingPendingRef.current) return;
    const ratedIndex = cursor;
    const ratedTab = tab;
    const ratedQueueLength = queueIds.length;
    const ratedToken = queueTokenRef.current;
    ratingPendingRef.current = true;
    setRatingPending(true);

    try {
      await rateDoc(ratedDocId, rating);

      if (ratedTab === 'map') {
        if (activeMapRoute) {
          markRouteDocCompleted(activeMapRoute.id, ratedDocId, true);
        }
        if (
          shouldAdvanceQueue(
            { token: ratedToken, tab: ratedTab, index: ratedIndex },
            {
              token: queueTokenRef.current,
              tab: tabRef.current,
              queueLength: ratedQueueLength,
            }
          )
        ) {
          selectDocId(queueIds[ratedIndex + 1]);
        }
        return;
      }

      if (
        ratedTab === 'sprint' &&
        shouldAdvanceQueue(
          { token: ratedToken, tab: ratedTab, index: ratedIndex },
          {
            token: queueTokenRef.current,
            tab: tabRef.current,
            queueLength: ratedQueueLength,
          }
        )
      ) {
        selectDocId(queueIds[ratedIndex + 1]);
      } else if (
        ratedTab === 'due' &&
        tabRef.current === ratedTab &&
        queueTokenRef.current === ratedToken
      ) {
        // dueIds updates automatically when rated good/hard/easy
        selectDocId(null);
      }
    } finally {
      ratingPendingRef.current = false;
      setRatingPending(false);
    }
  };

  const emptyTitle =
    tab === 'due'
      ? '今日到期队列已清零'
      : tab === 'map'
        ? activeMapRoute
          ? '该路线暂无可复习文档'
          : '选择一张主题地图并生成队列'
        : '点击上方按钮打包一个专题冲刺队列';

  const emptyDescription =
    tab === 'due'
      ? '你可以切换到「专题冲刺组队」或「按地图复习」随时加练，或去「知识网络」挑选尚未自测的笔记。'
      : tab === 'map'
        ? '路线成员来自 wiki/_maps 的「阅读路线」；断链与空节不会进入队列。'
        : '支持直接从 spaces/ 冲刺文档自动抓取所有关联的 Wiki 与 Self 节点。';

  return (
    <div className="mx-auto max-w-7xl px-6 py-6">
      <header className="mb-6 flex flex-col justify-between gap-4 border-b border-[var(--line-hairline)] pb-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--ink-primary)]">
            复习中心与专题冲刺
          </h1>
          <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
            日常按 FSRS 到期队列刷记忆；考前可按主题冲刺包或主题地图路线一键组队过一遍；卡壳弱点则用「弱点补漏」定时清障。
          </p>
        </div>

        <div
          role="tablist"
          aria-label="复习队列来源"
          className="inline-flex rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-1 text-xs font-medium"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'due'}
            onClick={() => {
              setTab('due');
              selectDocId(corpus.dueIds[0] ?? null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
              tab === 'due'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <BookOpenCheck className="h-3.5 w-3.5" />
            <span>今日到期队列（{corpus.dueIds.length}）</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'sprint'}
            onClick={() => {
              setTab('sprint');
              selectDocId(activeSprintIds?.[0] ?? null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
              tab === 'sprint'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            <span>专题冲刺组队</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'map'}
            onClick={() => {
              setTab('map');
              selectDocId(mapQueueIds[0] ?? null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
              tab === 'map'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Route className="h-3.5 w-3.5" />
            <span>按地图复习（{routes?.length ?? 0}）</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'weak-spots'}
            onClick={() => {
              setTab('weak-spots');
              selectDocId(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
              tab === 'weak-spots'
                ? 'bg-red-600 text-white'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            <span>弱点补漏（{corpus.weakSpots.activeCount}）</span>
          </button>
        </div>
      </header>

      {tab === 'sprint' && (
        <div className="mb-6 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                从 Spaces 冲刺包导入
              </label>
              <select
                value={selectedSpaceId}
                onChange={(e) => setSelectedSpaceId(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="none">自定义领域 / 标签筛选</option>
                {spaceDocs.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                知识领域 (Domain)
              </label>
              <select
                disabled={selectedSpaceId !== 'none'}
                value={selectedDomain}
                onChange={(e) => setSelectedDomain(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 font-mono text-xs disabled:opacity-50"
              >
                <option value="all">全部领域</option>
                {domains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                标签 (Tag)
              </label>
              <select
                disabled={selectedSpaceId !== 'none'}
                value={selectedTag}
                onChange={(e) => setSelectedTag(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 font-mono text-xs disabled:opacity-50"
              >
                <option value="all">全部标签</option>
                {tags.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={buildSprint}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                <Rocket className="h-3.5 w-3.5" />
                <span>打包冲刺队列</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'map' && (
        <div className="mb-6 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label
              htmlFor="review-map-select"
              className="shrink-0 text-xs font-medium text-[var(--ink-secondary)]"
            >
              选择主题地图
            </label>
            <select
              id="review-map-select"
              value={selectedMapId}
              onChange={(e) => setSelectedMapId(e.target.value)}
              disabled={!routes || routes.length === 0}
              className="w-full min-w-0 flex-1 rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs disabled:opacity-50"
            >
              <option value="none">请选择一张主题地图</option>
              {(routes ?? []).map((route) => (
                <option key={route.id} value={route.id}>
                  {route.title}（{buildRouteQueue(route).length} 篇）
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={buildMapQueue}
              disabled={selectedMapId === 'none'}
              className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              <Route className="h-3.5 w-3.5" />
              <span>按地图生成队列</span>
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--ink-secondary)]">
            按地图「阅读路线」的顺序复习全部有效成员，不看到期日；
            <strong className="text-[var(--ink-primary)]">
              评分仍会影响 FSRS 排期
            </strong>
            ，并同步标记路线完成。
          </p>

          {selectedMapId === 'none' && activeMapRoute && (
            <p className="mt-2 text-[11px] text-amber-700">
              下拉已回到占位状态，当前仍在使用「{activeMapRoute.title}」；重新选择地图并点击「按地图生成队列」可切换。
            </p>
          )}

          {selectedMapId !== 'none' && selectedMapId !== activeMapId && (
            <p className="mt-2 text-[11px] text-amber-700">
              已选择「{selectedMapRoute?.title ?? selectedMapId}」，但尚未生成队列
              {activeMapRoute
                ? `；当前仍在使用「${activeMapRoute.title}」`
                : ''}
              。
            </p>
          )}

          {(!routes || routes.length === 0) && (
            <p className="mt-2 text-[11px] text-amber-700">
              暂无可用的主题地图：请在 wiki/_maps/ 的地图中添加 ## 阅读路线。
            </p>
          )}
        </div>
      )}

      {tab === 'weak-spots' ? (
        <WeakSpotReviewSection />
      ) : queueIds.length === 0 ? (
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-8 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
          <h2 className="mt-3 text-base font-semibold text-[var(--ink-primary)]">
            {emptyTitle}
          </h2>
          <p className="mt-1 text-xs text-[var(--ink-secondary)]">
            {emptyDescription}
          </p>
        </div>
      ) : (
        <>
          {mapRouteComplete &&
            activeMapRoute &&
            cursor === queueIds.length - 1 && (
              <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>路线已完成</span>
                </div>
                <p className="mt-1 text-xs text-emerald-800/80">
                  已完成 {activeMapProgressSummary?.completed}/
                  {activeMapProgressSummary?.total} 篇。可以回到地图，或从第一篇重新过一遍。
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    href={docHref(activeMapRoute.mapDocId)}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    回到地图
                  </Link>
                  <button
                    type="button"
                    onClick={() => selectDocId(queueIds[0] ?? null)}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800"
                  >
                    重新开始（第一篇）
                  </button>
                </div>
              </div>
            )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Queue Sidebar */}
          <aside className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-3 lg:col-span-4">
            <div className="mb-2 flex items-center justify-between gap-2 px-1 text-xs font-semibold text-[var(--ink-secondary)]">
              <span
                className="min-w-0 truncate"
                title={
                  tab === 'map' && activeMapRoute
                    ? activeMapRoute.title
                    : undefined
                }
              >
                {tab === 'map' && activeMapRoute
                  ? activeMapRoute.title
                  : `当前队列（${cursor + 1} / ${queueIds.length}）`}
              </span>
              {tab === 'map' && activeMapProgressSummary && (
                <span className="shrink-0 font-mono text-[10px] font-normal">
                  路线完成 {activeMapProgressSummary.completed}/
                  {activeMapProgressSummary.total}
                </span>
              )}
            </div>
            <ul className="space-y-1">
              {queueIds.map((id, idx) => {
                const doc = docsMap.get(id);
                if (!doc) return null;
                const mastery = corpus.reviewState.docs[id]?.mastery ?? 'untested';
                const active = idx === cursor;
                const routeCompleted =
                  tab === 'map' && activeMapProgress
                    ? isRouteDocCompleted(activeMapProgress, id)
                    : false;
                return (
                  <li key={id}>
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      aria-label={`${doc.title}，${LAYER_META[doc.layer].shortLabel}${
                        tab === 'map'
                          ? routeCompleted
                            ? '，已完成'
                            : '，未完成'
                          : ''
                      }`}
                      onClick={() => selectDocId(queueIds[idx])}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                        active
                          ? 'bg-blue-50 font-semibold text-blue-900'
                          : 'hover:bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {tab === 'map' ? (
                          routeCompleted ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <Circle className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                          )
                        ) : (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: MASTERY_META[mastery].dotColor,
                            }}
                          />
                        )}
                        <span className="truncate">{doc.title}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--ink-secondary)]">
                        {LAYER_META[doc.layer].shortLabel}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Active Recall Runner */}
          <section className="space-y-4 lg:col-span-8">
            {detailLoading || !currentDetail ? (
              <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-xs text-[var(--ink-secondary)]">
                正在加载题目内容…
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-5 py-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      {tab === 'map' && activeMapRoute && (
                        <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800">
                          路线复习 · {cursor + 1}/{queueIds.length}
                        </span>
                      )}
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                          LAYER_META[currentDetail.layer].badgeClass
                        }`}
                      >
                        {LAYER_META[currentDetail.layer].shortLabel}
                      </span>
                      {tab === 'map' && (
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${MASTERY_META[currentMastery].badgeClass}`}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: MASTERY_META[currentMastery].dotColor,
                            }}
                          />
                          {MASTERY_META[currentMastery].label}
                        </span>
                      )}
                      <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                        {currentDetail.title}
                      </h2>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewMode((m) => (m === 'outline' ? 'read' : 'outline'))
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                    >
                      <EyeOff className="h-3.5 w-3.5" />
                      <span>{previewMode === 'outline' ? '切到原文' : '切到大纲盲讲'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewAiOpen(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2.5 py-1 font-medium text-violet-800 hover:bg-violet-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>原地 AI 追问</span>
                    </button>
                    <Link
                      href={
                        tab === 'map' && activeMapRoute
                          ? `${docHref(currentDetail.id)}?panel=ai&route=${encodeURIComponent(activeMapRoute.id)}`
                          : `${docHref(currentDetail.id)}?panel=ai`
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2.5 py-1 font-medium text-violet-800 hover:bg-violet-100"
                    >
                      <span>打开完整阅读与 AI 抽测</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>

                {previewMode === 'outline' ? (
                  <div className="space-y-4">
                    {(currentH2WeakCount > 0 ||
                      currentMermaidWeakCount === 0) && (
                      <OutlineRecallMode
                        key={`${currentDetail.id}-outline`}
                        groups={currentDetail.headingGroups}
                        weakSpots={currentWeakSpots}
                        currentRelPath={currentDetail.relPath}
                        existingDocIds={existingDocIds}
                        defaultOnlyWeak={currentActiveWeakCount > 0}
                        onToggleWeakSpot={(group, activeMatch) => {
                          if (activeMatch) {
                            void resolveWeakSpot(
                              currentDetail.id,
                              activeMatch.key,
                              'manual'
                            );
                            return;
                          }
                          void markWeakSpot(currentDetail.id, {
                            key: group.key,
                            kind: 'h2',
                            anchorId: group.anchorId,
                            titleSnapshot: group.heading,
                          });
                        }}
                        onCleanupDrifted={(keys) =>
                          void cleanupWeakSpots(currentDetail.id, keys)
                        }
                      />
                    )}
                    {currentMermaidWeakCount > 0 && (
                      <MermaidRecallMode
                        key={`${currentDetail.id}-mermaid`}
                        blocks={currentDetail.mermaidBlocks}
                        sections={currentDetail.sections}
                        weakSpots={currentWeakSpots}
                        currentRelPath={currentDetail.relPath}
                        existingDocIds={existingDocIds}
                        defaultOnlyWeak
                        onToggleWeakSpot={(block, activeMatch) => {
                          if (activeMatch) {
                            void resolveWeakSpot(
                              currentDetail.id,
                              activeMatch.key,
                              'manual'
                            );
                            return;
                          }
                          void markWeakSpot(currentDetail.id, {
                            key: block.weakSpotKey,
                            kind: 'mermaid',
                            anchorId: block.parentH2AnchorId,
                            titleSnapshot: block.heading,
                            fingerprint: block.fingerprint,
                          });
                        }}
                        onCleanupDrifted={(keys) =>
                          void cleanupWeakSpots(currentDetail.id, keys)
                        }
                      />
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6">
                    <MarkdownRenderer
                      markdown={currentDetail.bodyMarkdown}
                      currentRelPath={currentDetail.relPath}
                      existingDocIds={existingDocIds}
                      weakAnchorIds={currentWeakAnchorIds}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-5 py-3 text-xs">
                  <span className="text-[var(--ink-secondary)]">
                    {currentActiveWeakCount > 0 ? (
                      <>
                        本篇有{' '}
                        <strong className="text-amber-800">
                          {currentActiveWeakCount} 个未消红卡壳点
                        </strong>
                        ，建议先选「模糊」；选「讲得清 / 很稳」不会自动清除卡壳标记：
                      </>
                    ) : tab === 'map' ? (
                      '评分仍会影响 FSRS 排期，并将本篇标记为路线完成：'
                    ) : (
                      '完成本篇回忆，打卡进入下一篇：'
                    )}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: 'again', label: '没记住 · 重来', cls: 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100' },
                        { key: 'hard', label: '模糊 · 过两天', cls: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100' },
                        { key: 'good', label: '讲得清 · 正常排期', cls: 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100' },
                        { key: 'easy', label: '很稳 · 拉长间隔', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' },
                      ] as const
                    ).map((btn) => {
                      const suggested =
                        currentActiveWeakCount > 0 && btn.key === 'hard';
                      return (
                        <button
                          key={btn.key}
                          type="button"
                          onClick={() => void handleRateAndNext(btn.key)}
                          disabled={ratingPending}
                          className={`rounded-lg border px-3 py-1.5 font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${btn.cls} ${
                            suggested ? 'ring-2 ring-amber-300 ring-offset-1' : ''
                          }`}
                        >
                          {btn.label}
                          {suggested && (
                            <span className="ml-1 rounded bg-amber-200/80 px-1 py-px text-[9px] font-semibold text-amber-900">
                              建议
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
        </>
      )}

      {reviewAiOpen && currentDetail && tab !== 'weak-spots' && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="关闭 AI 追问抽屉"
            onClick={() => setReviewAiOpen(false)}
            className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]"
          />
          <aside className="relative flex h-full w-full max-w-md flex-col border-l border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--line-hairline)] px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--ink-primary)]">
                  原地 AI 追问
                </div>
                <div className="truncate text-[11px] text-[var(--ink-secondary)]">
                  {currentDetail.title}
                  {currentActiveWeakCount > 0
                    ? ` · 聚焦 ${currentActiveWeakCount} 个卡壳点`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewAiOpen(false)}
                className="rounded-md border border-[var(--line-hairline)] bg-white p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <AiRecallPanel
                doc={currentDetail}
                focusWeakSpotKeys={currentWeakMatches.map((item) => item.currentKey)}
              />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
