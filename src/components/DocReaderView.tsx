'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileCode2,
  FolderOpen,
  ListTree,
  Maximize2,
  Minimize2,
  Network,
  FileCheck2,
} from 'lucide-react';
import { useKb } from './KbProvider';
import { DocReaderBody } from './doc/DocReaderBody';
import { DocReviewBar } from './doc/DocReviewBar';
import { DocStudyModeBar } from './doc/DocStudyModeBar';
import { DocOutlineCard } from './doc/DocOutlineCard';
import { DocRouteBar } from './doc/DocRouteBar';
import { DocRouteStartCard } from './doc/DocRouteStartCard';
import { HtmlDocPreview } from './doc/HtmlDocPreview';
import { useDocDetail } from './doc/useDocDetail';
import { useDocOutline } from './doc/useDocOutline';
import { useReadingProgress } from './doc/useReadingProgress';
import { normalizeStudyMode, parseStudyMode } from '@/lib/kb/study-mode';
import {
  buildRouteHref,
  computeRouteProgress,
  getRouteProgress,
  loadReadingRouteState,
  parseRouteId,
  saveRouteDocCompleted,
  saveRouteLastDoc,
  setRouteDocCompleted,
  setRouteLastDoc,
  validRouteMembers,
} from '@/lib/kb/reading-route';
import type { ReadingRouteState } from '@/lib/kb/reading-route';
import { ContextDrawer } from './ContextDrawer';
import { AiRecallPanel } from './AiRecallPanel';
import { FormatCheckModal } from './FormatCheckModal';
import { loadOutlineOpen, persistOutlineOpen } from '@/lib/kb/doc-outline';
import {
  isDocFullscreenActive,
  loadDocFullscreen,
  persistDocFullscreen,
} from '@/lib/kb/doc-fullscreen';
import {
  buildLocalOpenUri,
  docHref,
  LAYER_META,
  MASTERY_META,
  OPEN_MODE_META,
} from '@/lib/kb/ui-meta';
import type {
  DocStatus,
  FsrsRatingKey,
  LocalOpenMode,
  StudyMode,
} from '@/lib/kb/types';

type RightPanel = 'context' | 'ai';

export function DocReaderView({ docId }: { docId: string }) {
  const {
    corpus,
    rateDoc,
    setDocStatus,
    openLocalFile,
    openMode,
    setOpenMode,
    refreshCorpus,
  } = useKb();
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlMode: StudyMode = parseStudyMode(searchParams.get('mode'));
  const initialPanel: RightPanel =
    searchParams.get('panel') === 'ai' ? 'ai' : 'context';
  const routeId = parseRouteId(
    searchParams.get('route'),
    corpus?.routes?.map((route) => route.id)
  );

  const { data, loading, error, refresh } = useDocDetail(docId);

  const currentDocId = data?.doc.id ?? null;
  const routes = corpus?.routes;

  const activeRoute = useMemo(() => {
    if (!routeId || !currentDocId || !routes) return null;
    const route = routes.find((candidate) => candidate.id === routeId);
    if (!route) return null;
    return validRouteMembers(route).some((member) => member.docId === currentDocId)
      ? route
      : null;
  }, [routeId, currentDocId, routes]);

  const activeRouteId = activeRoute?.id ?? null;

  const mapRoute = useMemo(() => {
    if (!currentDocId || !routes) return null;
    return routes.find((candidate) => candidate.id === currentDocId) ?? null;
  }, [currentDocId, routes]);

  const [routeState, setRouteState] = useState<ReadingRouteState>(() =>
    loadReadingRouteState()
  );
  const routeStateRef = useRef(routeState);
  routeStateRef.current = routeState;
  const [routeOpen, setRouteOpen] = useState(false);

  const handleReadingComplete = useCallback(() => {
    if (!activeRoute || !currentDocId) return;
    const current = routeStateRef.current;
    const saved = saveRouteDocCompleted(activeRoute.id, currentDocId, true);
    const next = saved
      ? { ...current, [activeRoute.id]: saved }
      : setRouteDocCompleted(current, activeRoute.id, currentDocId, true);
    if (next === current) return;
    routeStateRef.current = next;
    setRouteState(next);
  }, [activeRoute, currentDocId]);

  const handleSetRouteCompleted = useCallback(
    (targetDocId: string, completed: boolean) => {
      if (!activeRoute) return;
      const current = routeStateRef.current;
      const saved = saveRouteDocCompleted(
        activeRoute.id,
        targetDocId,
        completed
      );
      const next = saved
        ? { ...current, [activeRoute.id]: saved }
        : setRouteDocCompleted(current, activeRoute.id, targetDocId, completed);
      if (next === current) return;
      routeStateRef.current = next;
      setRouteState(next);
    },
    [activeRoute]
  );

  useEffect(() => {
    // Keyed by the route id string, not the route object: a corpus refresh
    // rebuilds the object and must not rewrite another tab's resume point.
    if (!activeRouteId || !currentDocId) return;
    const current = routeStateRef.current;
    const saved = saveRouteLastDoc(activeRouteId, currentDocId);
    const next = saved
      ? { ...current, [activeRouteId]: saved }
      : setRouteLastDoc(current, activeRouteId, currentDocId);
    if (next === current) return;
    routeStateRef.current = next;
    setRouteState(next);
  }, [activeRouteId, currentDocId]);

  const goToRouteDoc = useCallback(
    (targetDocId: string) => {
      if (!activeRoute) return;
      router.push(buildRouteHref(targetDocId, activeRoute.id));
    },
    [activeRoute, router]
  );

  const activeValidMembers = useMemo(
    () => (activeRoute ? validRouteMembers(activeRoute) : []),
    [activeRoute]
  );
  const activeIndex = activeValidMembers.findIndex(
    (member) => member.docId === currentDocId
  );
  const prevDocId = activeIndex > 0 ? activeValidMembers[activeIndex - 1].docId : null;
  const nextDocId =
    activeIndex >= 0 && activeIndex < activeValidMembers.length - 1
      ? activeValidMembers[activeIndex + 1].docId
      : null;

  const goPrevRouteDoc = useCallback(() => {
    if (prevDocId) goToRouteDoc(prevDocId);
  }, [prevDocId, goToRouteDoc]);

  const goNextRouteDoc = useCallback(() => {
    if (nextDocId) {
      goToRouteDoc(nextDocId);
      return;
    }
    if (activeRoute) router.push(docHref(activeRoute.mapDocId));
  }, [nextDocId, goToRouteDoc, activeRoute, router]);

  const handleNavigateDoc = useCallback(
    (targetDocId: string) => {
      // On a map page, following one of its route members starts route mode;
      // inside route mode, only members keep the route context.
      const routeContext = activeRoute ?? mapRoute;
      if (
        routeContext &&
        validRouteMembers(routeContext).some(
          (member) => member.docId === targetDocId
        )
      ) {
        router.push(buildRouteHref(targetDocId, routeContext.id));
        return;
      }
      router.push(docHref(targetDocId));
    },
    [activeRoute, mapRoute, router]
  );

  useEffect(() => {
    if (!activeRoute) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        target?.isContentEditable ||
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT'
      ) {
        return;
      }
      if (event.key === '[') {
        event.preventDefault();
        goPrevRouteDoc();
      } else if (event.key === ']') {
        event.preventDefault();
        goNextRouteDoc();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeRoute, goPrevRouteDoc, goNextRouteDoc]);

  const [studyMode, setStudyMode] = useState<StudyMode>(urlMode);
  const [rightPanel, setRightPanel] = useState<RightPanel>(initialPanel);
  const [copiedUri, setCopiedUri] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingNotice, setRatingNotice] = useState('');
  const [formatCheckOpen, setFormatCheckOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const articleRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const readerScrollRef = useRef<HTMLDivElement>(null);

  const isHtml = data?.doc.kind === 'html';

  // Render from the mode the document can actually show, so an unsupported
  // deep link never flashes the empty state before the sync effect runs.
  // HTML raw materials only support the sandboxed preview.
  const effectiveMode: StudyMode = data
    ? isHtml
      ? 'read'
      : normalizeStudyMode(data.doc, studyMode)
    : studyMode;

  const fullscreenActive = isDocFullscreenActive(fullscreen, effectiveMode);

  useReadingProgress({
    docId,
    enabled: !isHtml && effectiveMode === 'read' && data?.doc.id === docId,
    contentRootRef: articleRef,
    // 全屏时滚动容器从 window 切到覆盖层；ref 身份变化触发进度先存后恢复，
    // 进出全屏按标题锚点对齐阅读位置。
    scrollContainerRef: fullscreenActive ? readerScrollRef : undefined,
    onComplete: activeRoute ? handleReadingComplete : undefined,
  });

  const hasOutline = !isHtml && (data?.doc.sections.length ?? 0) > 0;
  const outlineEnabled =
    !isHtml &&
    effectiveMode === 'read' &&
    outlineOpen &&
    hasOutline &&
    !fullscreenActive;
  const outline = useDocOutline({
    enabled: outlineEnabled,
    docId,
    content: data?.doc.bodyMarkdown ?? '',
    contentRootRef: articleRef,
    headerRef,
  });

  useEffect(() => {
    setFormatCheckOpen(false);
  }, [docId]);

useEffect(() => {
    setOutlineOpen(loadOutlineOpen());
  }, []);

  useEffect(() => {
    setFullscreen(loadDocFullscreen());
  }, []);

  // 学习模式与全屏互斥：切到盲讲/挖空时强制退出并清掉会话偏好。
  useEffect(() => {
    if (fullscreen && effectiveMode !== 'read') {
      setFullscreen(false);
      persistDocFullscreen(false);
    }
  }, [fullscreen, effectiveMode]);

  useEffect(() => {
    if (!fullscreenActive) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setFullscreen(false);
      persistDocFullscreen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenActive]);

  // The URL's ?mode= is authoritative when navigation changes it (deep link,
  // back/forward); user clicks only change local state until the URL changes.
  useEffect(() => {
    setStudyMode(urlMode);
  }, [urlMode]);

  useEffect(() => {
    if (!data) return;
    const normalized = normalizeStudyMode(data.doc, studyMode);
    if (normalized !== studyMode) setStudyMode(normalized);
  }, [data, studyMode]);

  const existingDocIds = useMemo(
    () => new Set((corpus?.docs ?? []).map((doc) => doc.id)),
    [corpus]
  );

  if (loading && !data) {
    return (
      <div className="p-8 text-sm text-[var(--ink-secondary)]">
        正在加载《{docId}》…
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
          <div className="font-semibold">无法打开文档：{docId}</div>
          <p className="mt-1 text-xs">{error}</p>
          <Link
            href="/"
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回今日行动台
          </Link>
        </div>
      </div>
    );
  }

  const { doc, neighbors, brokenLinks, reviewRecord } = data;
  const layerMeta = LAYER_META[doc.layer];
  const mastery = reviewRecord?.mastery ?? 'untested';
  const masteryMeta = MASTERY_META[mastery];
  const activePanel: RightPanel = isHtml ? 'context' : rightPanel;
  const activeOpenUri = buildLocalOpenUri(openMode, doc.fileUri);
  const exploreHref = `/explore?${new URLSearchParams({
    view: 'tree',
    doc: doc.id,
  }).toString()}`;

  const handleCopyUri = async () => {
    try {
      await navigator.clipboard.writeText(activeOpenUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const toggleFullscreen = () => {
    const next = !fullscreen;
    setFullscreen(next);
    persistDocFullscreen(next);
  };

  const handleRate = async (rating: FsrsRatingKey) => {
    setRatingBusy(true);
    try {
      await rateDoc(doc.id, rating);
      await refresh();
      setRatingNotice('已记录本次自测并更新 FSRS 排期');
      window.setTimeout(() => setRatingNotice(''), 3000);
    } finally {
      setRatingBusy(false);
    }
  };

  const handleStatusChange = async (status: DocStatus) => {
    await setDocStatus(doc.id, status);
    await refresh();
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top Document Bar */}
      <header
        ref={headerRef}
        className="sticky top-0 z-20 border-b border-[var(--line-hairline)] bg-[var(--bg-surface)]/95 px-6 py-3.5 backdrop-blur"
      >
        <div className="mx-auto flex max-w-7xl flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:flex-nowrap">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
              <Link
                href={exploreHref}
                title="返回知识网络并定位当前文档"
                className="inline-flex items-center gap-1 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>知识网络</span>
              </Link>
              <span className="text-slate-300">/</span>
              <span
                className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${layerMeta.badgeClass}`}
              >
                {layerMeta.shortLabel}
              </span>
              <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                {doc.domain}
              </span>
              {isHtml ? (
                <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                  <FileCode2 className="h-3 w-3" />
                  HTML 原始资料
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${masteryMeta.badgeClass}`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: masteryMeta.dotColor }}
                  />
                  {masteryMeta.label}
                </span>
              )}
            </div>

            <div className="ml-auto flex min-w-0 items-center gap-2 text-[11px] text-[var(--ink-secondary)]">
              <span
                className="hidden min-w-0 max-w-md truncate font-mono lg:inline"
                title={activeOpenUri}
              >
                {activeOpenUri}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyUri()}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5 text-[10px] hover:bg-[var(--bg-tint)]"
                  title={`复制 ${OPEN_MODE_META[openMode].label} 路径`}
                >
                  {copiedUri ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制 URI</span>
                    </>
                  )}
                </button>
                <div className="inline-flex shrink-0 overflow-hidden whitespace-nowrap rounded border border-[var(--line-hairline)] bg-white">
                  <button
                    type="button"
                    onClick={() => void openLocalFile(doc.relPath, { mode: openMode })}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                  >
                    <FolderOpen className="h-3 w-3" />
                    <span>
                      {openMode === 'file'
                        ? '本地打开'
                        : `用 ${OPEN_MODE_META[openMode].shortLabel} 打开`}
                    </span>
                  </button>
                  <select
                    aria-label="切换本地打开方式"
                    value={openMode}
                    onChange={(e) => setOpenMode(e.target.value as LocalOpenMode)}
                    className="border-l border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--ink-secondary)] focus:outline-none"
                  >
                    <option value="file">file://</option>
                    <option value="cursor">Cursor</option>
                    <option value="orca">Orca</option>
                    <option value="vscode">VS Code</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void openLocalFile(doc.relPath, { reveal: true })}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[var(--line-hairline)] bg-white px-2 py-0.5 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
                >
                  Finder
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-[var(--ink-primary)]">
              {doc.title}
            </h1>

            {/* Study Mode & Panel Switcher */}
            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
{!isHtml && (
                <DocStudyModeBar
                  doc={doc}
                  mode={effectiveMode}
                  onChange={setStudyMode}
                />
              )}

              {!isHtml && (
                <div className="inline-flex rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setRightPanel('context')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
                      rightPanel === 'context'
                        ? 'bg-white text-[var(--ink-primary)] shadow-2xs'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    <Network className="h-3.5 w-3.5" />
                    <span>脉络</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanel('ai')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
                      rightPanel === 'ai'
                        ? 'bg-violet-700 text-white shadow-2xs'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    <Brain className="h-3.5 w-3.5" />
                    <span>AI 抽测</span>
                  </button>
                </div>
              )}

              {!isHtml && effectiveMode === 'read' && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !outlineOpen;
                    setOutlineOpen(next);
                    persistOutlineOpen(next);
                  }}
                  disabled={!hasOutline}
                  aria-pressed={outlineEnabled}
                  aria-controls="doc-outline-panel"
                  title={
                    hasOutline
                      ? outlineOpen
                        ? '隐藏大纲'
                        : '显示大纲'
                      : '本文档没有可导航的标题'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    outlineEnabled
                      ? 'border-blue-200 bg-blue-50 text-blue-700'
                      : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
                  }`}
                >
                  <ListTree className="h-3.5 w-3.5 text-blue-600" />
                  <span>大纲</span>
                </button>
              )}

              {effectiveMode === 'read' && (
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-pressed={fullscreenActive}
                  title="全屏阅读原文（Esc 退出）"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)]"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-blue-600" />
                  <span>全屏阅读</span>
                </button>
              )}

              {!isHtml && (
                <button
                  type="button"
                  onClick={() => setFormatCheckOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)]"
                  title="检查加粗语法与代码块转义问题"
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-blue-600" />
                  <span>格式检查</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {!fullscreenActive && activeRoute && (
        <DocRouteBar
          route={activeRoute}
          currentDocId={doc.id}
          progress={getRouteProgress(routeState, activeRoute.id)}
          open={routeOpen}
          onToggleOpen={() => setRouteOpen((open) => !open)}
          onNavigate={goToRouteDoc}
          onSetCompleted={handleSetRouteCompleted}
          onBackToMap={() => router.push(docHref(activeRoute.mapDocId))}
        />
      )}

      {/* Main Reader + Right Drawer；全屏时同一 DOM 子树切为覆盖层，iframe 不重载 */}
      <div
        ref={readerScrollRef}
        className={
          fullscreenActive
            ? 'doc-fullscreen fixed inset-0 z-50 flex w-full flex-col overflow-y-auto bg-[var(--bg-canvas)]'
            : 'mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 px-6 py-6 lg:grid-cols-12'
        }
      >
        {fullscreenActive && activeRoute && (
          <DocRouteBar
            route={activeRoute}
            currentDocId={doc.id}
            progress={getRouteProgress(routeState, activeRoute.id)}
            open={routeOpen}
            onToggleOpen={() => setRouteOpen((open) => !open)}
            onNavigate={goToRouteDoc}
            onSetCompleted={handleSetRouteCompleted}
            onBackToMap={() => router.push(docHref(activeRoute.mapDocId))}
            compact
          />
        )}

        <article
          ref={articleRef}
          className={fullscreenActive ? 'min-w-0 flex-1' : 'min-w-0 lg:col-span-8'}
        >
          {!isHtml && mapRoute && (
            <DocRouteStartCard
              route={mapRoute}
              progress={getRouteProgress(routeState, mapRoute.id)}
            />
          )}

          {isHtml ? (
            <HtmlDocPreview doc={doc} fullscreen={fullscreenActive} />
          ) : (
            <DocReaderBody
              doc={doc}
              mode={effectiveMode}
              existingDocIds={existingDocIds}
              onNavigateDoc={handleNavigateDoc}
              fullscreen={fullscreenActive}
            />
          )}

          {!isHtml && activeRoute && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-xs">
              <button
                type="button"
                onClick={goPrevRouteDoc}
                disabled={!prevDocId}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>上一篇</span>
              </button>
              <span className="text-[var(--ink-secondary)]">
                第 {activeIndex + 1} / {activeValidMembers.length} 篇 · 已完成{' '}
                {computeRouteProgress(
                  activeRoute,
                  getRouteProgress(routeState, activeRoute.id)
                ).completed}
              </span>
              <button
                type="button"
                onClick={goNextRouteDoc}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)]"
              >
                <span>{nextDocId ? '下一篇' : '回到地图'}</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </article>

        <aside className={fullscreenActive ? 'hidden' : 'min-w-0 lg:col-span-4'}>
          <div className="sticky top-28 min-w-0 overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 lg:max-h-[calc(100vh-12.5rem)] lg:overflow-y-auto">
            {!isHtml && outlineEnabled && (
              <DocOutlineCard
                items={outline.items}
                activeId={outline.activeId}
                onJump={outline.jumpTo}
              />
            )}
            {activePanel === 'context' ? (
              <ContextDrawer
                currentDocId={doc.id}
                docKind={doc.kind}
                neighbors={neighbors}
                brokenLinks={brokenLinks}
                reviewRecord={reviewRecord}
                onNavigateDoc={handleNavigateDoc}
              />
            ) : (
              <AiRecallPanel doc={doc} />
            )}
          </div>
        </aside>
      </div>

      {/* 全屏悬浮退出按钮（Esc 同效） */}
      {fullscreenActive && (
        <button
          type="button"
          onClick={toggleFullscreen}
          title="退出全屏阅读（Esc）"
          className="fixed right-4 top-4 z-50 inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)]/90 px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] shadow-sm backdrop-blur transition hover:bg-[var(--bg-tint)]"
        >
          <Minimize2 className="h-3.5 w-3.5" />
          <span>退出全屏</span>
        </button>
      )}

      {/* Bottom Sticky Review Check-in Bar */}
      {!isHtml && (
        <footer className="sticky bottom-0 z-20 border-t border-[var(--line-hairline)] bg-[var(--bg-surface)]/95 px-6 py-3 backdrop-blur">
          <div className="mx-auto max-w-7xl">
            <DocReviewBar
              doc={doc}
              busy={ratingBusy}
              notice={ratingNotice}
              onRate={(rating) => void handleRate(rating)}
              onStatusChange={(status) => void handleStatusChange(status)}
            />
          </div>
        </footer>
      )}

      {!isHtml && (
        <FormatCheckModal
          open={formatCheckOpen}
          docId={doc.id}
          docTitle={doc.title}
          onClose={() => setFormatCheckOpen(false)}
          onFixed={async ({ fixedIssues, fixedLines }) => {
            await refresh();
            void refreshCorpus(
              `已自动修正 ${fixedIssues} 处格式问题（${fixedLines} 行）`
            );
          }}
        />
      )}
    </div>
  );
}