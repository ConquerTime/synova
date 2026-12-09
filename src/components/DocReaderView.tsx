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
  ListChecks,
  MessageSquarePlus,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { useKb } from './KbProvider';
import { DocReaderBody } from './doc/DocReaderBody';
import type { PalaceRoomCaptureRequest } from './palace/PalaceMode';
import { DocReviewBar } from './doc/DocReviewBar';
import { DocStudyModeBar } from './doc/DocStudyModeBar';
import { DocOutlineCard } from './doc/DocOutlineCard';
import { DocFloatingOutline } from './doc/DocFloatingOutline';
import { DocRouteBar } from './doc/DocRouteBar';
import { DocPlanBar } from './doc/DocPlanBar';
import { StandaloneBar } from './doc/StandaloneBar';
import { resolveDocHeaderMode } from '@/lib/kb/doc-header-mode';
import { selectStandaloneDocs } from '@/lib/kb/learning-model';
import { DocRouteStartCard } from './doc/DocRouteStartCard';
import { HtmlDocPreview } from './doc/HtmlDocPreview';
import { useDocDetail } from './doc/useDocDetail';
import { useDocOutline } from './doc/useDocOutline';
import { resolveDocDetailPhase } from '@/lib/kb/doc-detail-phase';
import { useReadingProgress } from './doc/useReadingProgress';
import { normalizeStudyMode, parseStudyMode } from '@/lib/kb/study-mode';
import { parsePalaceView } from '@/lib/kb/palace';
import {
  buildPalaceDrillHref,
  buildPalaceReturnHref,
  buildPalaceTargetStates,
  parsePalaceBreadcrumb,
  parsePalaceId,
  type PalaceDrillSource,
} from '@/lib/kb/palace-domain';
import {
  buildRouteHref,
  buildRouteView,
  getRouteProgress,
  parseRouteId,
  validRouteMembers,
} from '@/lib/kb/reading-route';
import { parsePlanId } from '@/lib/kb/study-plan';
import { derivePlanProgressFor } from '@/lib/kb/plan-view';
import { learningModel } from '@/lib/kb/learning-model';
import { useRouteProgress } from './doc/useRouteProgress';
import { ContextDrawer } from './ContextDrawer';
import { AiRecallPanel } from './AiRecallPanel';
import { FormatCheckModal } from './FormatCheckModal';
import { RevisionCaptureDialog } from './revision/RevisionCaptureDialog';
import { countActiveItemsForDoc } from '@/lib/kb/revision-queue/drawer';
import {
  buildSelectionAnchor,
  normalizeAnchorMatchText,
  normalizeSelectionQuote,
  resolveAnchorLocation,
} from '@/lib/kb/revision-queue/anchors';
import type { RevisionAiSnapshot, RevisionAnchor, RevisionKind } from '@/lib/kb/revision-queue/types';
import {
  computeFloatingOutlineBottomOffset,
  DOC_OUTLINE_NARROW_MEDIA_QUERY,
  isOutlinePanelVisible,
  loadOutlineOpen,
  persistOutlineOpen,
  resolveDocEscapeAction,
  resolveOutlinePresentation,
  shouldAutoCloseFloatingOutline,
} from '@/lib/kb/doc-outline';
import {
  isDocFullscreenActive,
  loadDocFullscreen,
  persistDocFullscreen,
} from '@/lib/kb/doc-fullscreen';
import {
  loadRightPanelOpen,
  persistRightPanelOpen,
  resolveInitialRightPanelOpen,
  resolveRightPanelModeChange,
  resolveRightPanelToggle,
} from '@/lib/kb/doc-right-panel';
import { resolveDocReaderChrome } from '@/lib/kb/doc-reader-chrome';
import { reconcilePalaceWeakSpots, reconcileWeakSpots } from '@/lib/kb/weak-spots';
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
  PalaceView,
  StudyMode,
  WeakSpotMarkInput,
} from '@/lib/kb/types';

type RightPanel = 'context' | 'ai';

/**
 * 悬浮大纲的会话内跨文档展开记忆：
 * 留在模块级内存而非 sessionStorage/localStorage，SPA 切文档时保留，整页刷新自然重置为 false。
 */
let rememberedFloatingOutlineOpen = false;

function findNearestHeading(root: Element, node: Node | null): HTMLElement | null {
  const headings = Array.from(root.querySelectorAll<HTMLElement>('h2'));
  let current: HTMLElement | null = null;
  for (const heading of headings) {
    const position = heading.compareDocumentPosition(node ?? heading);
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) current = heading;
  }
  return current;
}

/** H2s carry an inline capture button; strip it before storing/compare heading text. */
function headingLabel(heading: HTMLElement): string {
  const clone = heading.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button').forEach((button) => button.remove());
  return clone.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Plain prose text without the inline 「记录修订项」 capture-button labels. */
function readableProseText(prose: Element): string {
  const raw = (prose as HTMLElement).innerText ?? prose.textContent ?? '';
  return raw
    .split('记录修订项')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function locateTextOffset(
  nodes: Array<{ node: Node; start: number; length: number }>,
  index: number,
  preferPrevious: boolean
): { node: Node; offset: number } | null {
  for (let i = 0; i < nodes.length; i += 1) {
    const entry = nodes[i];
    const end = entry.start + entry.length;
    if (index > entry.start && index < end) {
      return { node: entry.node, offset: index - entry.start };
    }
    if (index === entry.start) {
      return { node: entry.node, offset: 0 };
    }
    if (index === end && (preferPrevious || i === nodes.length - 1)) {
      return { node: entry.node, offset: entry.length };
    }
  }
  return null;
}

const PROSE_BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'BLOCKQUOTE',
  'PRE',
  'TD',
  'TH',
  'DIV',
  'SECTION',
]);

function blockAncestor(node: Node | null): Element | null {
  let element = node instanceof Element ? node : node?.parentElement ?? null;
  while (element) {
    if (PROSE_BLOCK_TAGS.has(element.tagName)) return element;
    element = element.parentElement;
  }
  return null;
}

function findQuoteRange(root: Element, quote: string): Range | null {
  const normalizedQuote = normalizeAnchorMatchText(quote);
  if (!normalizedQuote) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(textNode) {
      return textNode.parentElement?.closest('button')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Array<{ node: Node; start: number; length: number }> = [];
  let combined = '';
  let lastBlock: Element | null = null;
  let node = walker.nextNode();
  while (node) {
    const value = node.nodeValue ?? '';
    const block = blockAncestor(node);
    if (combined && block && lastBlock && block !== lastBlock) combined += ' ';
    lastBlock = block;
    nodes.push({ node, start: combined.length, length: value.length });
    combined += value;
    node = walker.nextNode();
  }

  // Formatted quotes (e.g. text split by **bold** or links) live across
  // multiple text nodes; match the concatenated text and map offsets back.
  const exact = combined.indexOf(quote);
  if (exact >= 0) {
    const start = locateTextOffset(nodes, exact, false);
    const end = locateTextOffset(nodes, exact + quote.length, true);
    if (start && end) {
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      return range;
    }
  }

  for (const entry of nodes) {
    const value = entry.node.nodeValue ?? '';
    if (normalizeAnchorMatchText(value) === normalizedQuote) {
      const range = document.createRange();
      range.selectNodeContents(entry.node);
      return range;
    }
  }
  return null;
}

function highlightRevisionRange(range: Range): void {
  const win = window as unknown as {
    Highlight?: new (range: Range) => unknown;
    CSS?: { highlights?: Map<string, unknown> };
  };
  if (!win.Highlight || !win.CSS?.highlights) return;
  win.CSS.highlights.set('revision-anchor', new win.Highlight(range));
}

function clearRevisionHighlight(): void {
  const win = window as unknown as { CSS?: { highlights?: Map<string, unknown> } };
  win.CSS?.highlights?.delete('revision-anchor');
}

export function DocReaderView({ docId }: { docId: string }) {
  const {
    corpus,
    rateDoc,
    setDocStatus,
    markWeakSpot: markWeakSpotApi,
    resolveWeakSpot: resolveWeakSpotApi,
    cleanupWeakSpots: cleanupWeakSpotsApi,
    openLocalFile,
    openMode,
    setOpenMode,
    refreshCorpus,
    revisionQueue,
    createRevisionItem,
    openQueueDrawer,
    learningState,
    updateDocLearning,
    updatePlanProgress,
  } = useKb();
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlMode: StudyMode = parseStudyMode(searchParams.get('mode'));
  const urlPalaceView: PalaceView = parsePalaceView(searchParams.get('view'));
  const urlPalaceId = parsePalaceId(searchParams.get('palace'));
  const palaceBreadcrumbInfo = parsePalaceBreadcrumb(searchParams);
  const initialPanel: RightPanel =
    searchParams.get('panel') === 'ai' ? 'ai' : 'context';

  // `?plan=` 优先于 `?route=`：有效计划模式下只渲染 DocPlanBar，不双栏叠放。
  const planIdFromUrl = parsePlanId(
    searchParams.get('plan'),
    corpus?.plans?.map((plan) => plan.id)
  );
  const activePlan = useMemo(
    () =>
      planIdFromUrl
        ? (corpus?.plans ?? []).find((plan) => plan.id === planIdFromUrl) ?? null
        : null,
    [planIdFromUrl, corpus]
  );
  const planProgress = useMemo(
    () =>
      activePlan
        ? derivePlanProgressFor(activePlan, {
            learningState: learningState ?? corpus?.learningState,
            reviewState: corpus?.reviewState,
            dueIds: corpus?.dueIds,
            weakSpots: corpus?.weakSpots,
          })
        : null,
    [activePlan, learningState, corpus]
  );
  const standaloneDocIds = useMemo(() => {
    if (!corpus?.docs) return new Set<string>();
    return new Set(
      selectStandaloneDocs({
        docs: corpus.docs,
        plans: corpus.plans ?? [],
        learningState: learningState ?? corpus.learningState,
        reviewState: corpus.reviewState,
      }).map((doc) => doc.id)
    );
  }, [corpus, learningState]);
  const routeId = activePlan
    ? null
    : parseRouteId(
        searchParams.get('route'),
        corpus?.routes?.map((route) => route.id)
      );

  const { data, error, settled, refresh } = useDocDetail(docId);

  const palaceTargetStates = useMemo(
    () =>
      buildPalaceTargetStates({
        docs: corpus?.docs,
        entries: corpus?.palaces,
        dueIds: corpus?.dueIds,
        learningState: learningState ?? corpus?.learningState,
        reviewState: corpus?.reviewState,
      }),
    [corpus, learningState]
  );

  const currentPalaceEntry = useMemo(
    () => corpus?.palaces?.find((entry) => entry.docId === docId) ?? null,
    [corpus, docId]
  );

  const palaceBreadcrumb = useMemo(() => {
    if (!palaceBreadcrumbInfo) return null;
    const sourceTitle = corpus?.docs?.find(
      (candidate) => candidate.id === palaceBreadcrumbInfo.fromDocId
    )?.title;
    return {
      href: buildPalaceReturnHref(palaceBreadcrumbInfo),
      label: sourceTitle ?? '领域总宫殿',
    };
  }, [palaceBreadcrumbInfo, corpus]);
  const phase = resolveDocDetailPhase({
    docId,
    hasData: Boolean(data),
    settled,
    error,
  });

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

  const {
    state: routeState,
    setLastDoc: setRouteLastDoc,
    markCompleted: markRouteDocCompleted,
  } = useRouteProgress();
  const [routeOpen, setRouteOpen] = useState(false);

  const handleReadingComplete = useCallback(() => {
    if (!activeRoute || !currentDocId) return;
    markRouteDocCompleted(activeRoute.id, currentDocId, true);
  }, [activeRoute, currentDocId, markRouteDocCompleted]);

  const handleSetRouteCompleted = useCallback(
    (targetDocId: string, completed: boolean) => {
      if (!activeRoute) return;
      markRouteDocCompleted(activeRoute.id, targetDocId, completed);
    },
    [activeRoute, markRouteDocCompleted]
  );

  useEffect(() => {
    // Keyed by the route id string, not the route object: a corpus refresh
    // rebuilds the object and must not rewrite another tab's resume point.
    if (!activeRouteId || !currentDocId) return;
    setRouteLastDoc(activeRouteId, currentDocId);
  }, [activeRouteId, currentDocId, setRouteLastDoc]);

  // 进入计划内文档时自动记录 lastDocId；只在确实变化时写回，避免重置循环。
  useEffect(() => {
    if (!activePlan || !currentDocId) return;
    if (!planProgress?.docs[currentDocId]) return;
    const currentLast = learningModel.getPlanProgress(
      learningState ?? corpus?.learningState ?? null,
      activePlan.id
    ).lastDocId;
    if (currentLast === currentDocId) return;
    void updatePlanProgress({
      action: 'set-last-doc',
      planId: activePlan.id,
      docId: currentDocId,
    }).catch(() => {
      // 记录续读点失败不阻塞阅读；下次进入会重试。
    });
  }, [activePlan, currentDocId, planProgress, learningState, corpus, updatePlanProgress]);

  const goToRouteDoc = useCallback(
    (targetDocId: string) => {
      if (!activeRoute) return;
      router.push(buildRouteHref(targetDocId, activeRoute.id));
    },
    [activeRoute, router]
  );

  const activeRouteView = useMemo(
    () =>
      activeRoute
        ? buildRouteView(
            activeRoute,
            getRouteProgress(routeState, activeRoute.id),
            currentDocId
          )
        : null,
    [activeRoute, routeState, currentDocId]
  );
  const prevDocId = activeRouteView?.prev?.docId ?? null;
  const nextDocId = activeRouteView?.next?.docId ?? null;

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

  const handleOpenPalace = useCallback(
    (palaceId: string, view: PalaceView) => {
      setPalaceInitialId(palaceId);
      setPalaceView(view);
      setStudyMode('palace');
      // 深链与路线/计划引导共存：只改写 mode/view，保留其它查询参数。
      const params = new URLSearchParams(window.location.search);
      params.set('mode', 'palace');
      params.set('view', view);
      params.set('palace', palaceId);
      router.replace(`${window.location.pathname}?${params.toString()}`);
    },
    [router]
  );

  const handleOpenPalaceDoc = useCallback(
    (targetDocId: string) => {
      router.push(docHref(targetDocId));
    },
    [router]
  );

  const handleDrillPalaceDoc = useCallback(
    (targetDocId: string, source: PalaceDrillSource) => {
      router.push(buildPalaceDrillHref(targetDocId, source));
    },
    [router]
  );

  const handlePalaceViewChange = useCallback(
    (view: PalaceView) => {
      setPalaceView(view);
      const params = new URLSearchParams(window.location.search);
      params.set('mode', 'palace');
      params.set('view', view);
      router.replace(`${window.location.pathname}?${params.toString()}`);
    },
    [router]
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
  const [palaceView, setPalaceView] = useState<PalaceView>(urlPalaceView);
  const [palaceInitialId, setPalaceInitialId] = useState<string | null>(
    urlPalaceId
  );
  const [rightPanel, setRightPanel] = useState<RightPanel>(initialPanel);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [copiedUri, setCopiedUri] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [planBusy, setPlanBusy] = useState(false);
  const [standaloneBusy, setStandaloneBusy] = useState(false);
  const [ratingNotice, setRatingNotice] = useState('');
  const [formatCheckOpen, setFormatCheckOpen] = useState(false);
  const [captureDraft, setCaptureDraft] = useState<{
    anchor: RevisionAnchor;
    defaultNote?: string;
    aiSnapshot?: RevisionAiSnapshot | null;
    title?: string;
    lockedKind?: RevisionKind;
  } | null>(null);
  const [selectionBar, setSelectionBar] = useState<{
    top: number;
    left: number;
    anchor: RevisionAnchor;
  } | null>(null);
  const [anchorNotice, setAnchorNotice] = useState('');
  const revisionParam = searchParams.get('revision');
  const handledRevisionRef = useRef<string | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [floatingOutlineOpen, setFloatingOutlineOpen] = useState(false);
  const [viewportHydrated, setViewportHydrated] = useState(false);
  const [footerHeight, setFooterHeight] = useState<number | null>(null);
  const [fullscreenRouteBarHeight, setFullscreenRouteBarHeight] = useState(0);
  const [docHeaderHeight, setDocHeaderHeight] = useState(0);
  const articleRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const fullscreenRouteBarRef = useRef<HTMLDivElement>(null);
  const outlineButtonRef = useRef<HTMLButtonElement>(null);
  const readerScrollRef = useRef<HTMLDivElement>(null);
  // 上一次就绪后的学习模式，用于判定进出宫殿的过渡（挂载初值由初始化 effect 处理）。
  const prevEffectiveModeRef = useRef<StudyMode | null>(null);

  const updateFloatingOutlineOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setFloatingOutlineOpen((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        rememberedFloatingOutlineOpen = resolved;
        return resolved;
      });
    },
    []
  );

  const closeFloatingOutline = useCallback(() => {
    updateFloatingOutlineOpen(false);
  }, [updateFloatingOutlineOpen]);

  const toggleFloatingOutline = useCallback(() => {
    updateFloatingOutlineOpen((prev) => !prev);
  }, [updateFloatingOutlineOpen]);

  const isHtml = data?.doc.kind === 'html';

  // 顶栏互斥模式在数据就绪前即可确定：孤点集合本身已排除已学完/已归档，
  // 全屏栏高度测量与渲染共用同一份裁决，避免计划栏/孤点栏被漏测。
  const isStandaloneEligible = Boolean(
    !isHtml && currentDocId && standaloneDocIds.has(currentDocId)
  );
  const docHeaderMode = resolveDocHeaderMode({
    hasActivePlan: Boolean(activePlan && planProgress),
    hasActiveRoute: Boolean(activeRouteView),
    isStandaloneEligible,
  });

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
  const floatingMode = fullscreenActive || isNarrow;
  // 界面 chrome 单一裁决：正文行宽、大纲与收起控件的落点。
  const chrome = resolveDocReaderChrome({
    mode: effectiveMode,
    isHtml,
    fullscreen: fullscreenActive,
    rightPanelOpen,
  });
  // 展开图标与右栏卡片首行同高（sticky top-28 + 卡片内边距 1rem = 8rem）；
  // 顶栏换行变高时下移，避免图标藏在顶栏后面。
  const panelToggleTop = Math.max(128, docHeaderHeight + 16);
  const outlinePresentation = resolveOutlinePresentation({
    isHtml,
    effectiveMode,
    hasOutline,
    fullscreenActive,
    isNarrow,
  });
  const outlineVisible = isOutlinePanelVisible({
    presentation: outlinePresentation,
    // 右栏收起时大纲随之不可见，展开后恢复原开关状态。
    sidebarOpen: outlineOpen && rightPanelOpen,
    floatingOpen: floatingOutlineOpen,
  });
  const outline = useDocOutline({
    enabled: outlineVisible,
    docId,
    content: data?.doc.bodyMarkdown ?? '',
    contentRootRef: articleRef,
    headerRef: fullscreenActive ? fullscreenRouteBarRef : headerRef,
    scrollContainerRef: fullscreenActive ? readerScrollRef : undefined,
  });

  useEffect(() => {
    setFormatCheckOpen(false);
  }, [docId]);

  // 返回按钮走浏览器历史；只有在确有上一页时才可用（单页打开时 length <= 1）。
  useEffect(() => {
    setCanGoBack(window.history.length > 1);
  }, [docId]);

  useEffect(() => {
    const initialFullscreen = loadDocFullscreen();
    const mediaQuery = window.matchMedia(DOC_OUTLINE_NARROW_MEDIA_QUERY);
    const initialNarrow = mediaQuery.matches;

    setOutlineOpen(loadOutlineOpen());
    // 宫殿深链/刷新初始收起；其它模式恢复右栏持久化偏好（默认展开）。
    setRightPanelOpen(
      resolveInitialRightPanelOpen({
        mode: effectiveMode,
        persistedOpen: loadRightPanelOpen(),
      })
    );
    setFullscreen(initialFullscreen);
    setIsNarrow(initialNarrow);
    if (initialFullscreen || initialNarrow) {
      setFloatingOutlineOpen(rememberedFloatingOutlineOpen);
    } else {
      rememberedFloatingOutlineOpen = false;
      setFloatingOutlineOpen(false);
    }
    setViewportHydrated(true);

    const handleChange = (event: MediaQueryListEvent) => {
      setIsNarrow(event.matches);
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  // 仅在 hydration 完成后处于非悬浮态时清零跨文档记忆，避免切文档 remount 竞态误收起。
  useEffect(() => {
    if (!viewportHydrated) return;
    if (!floatingMode) {
      rememberedFloatingOutlineOpen = false;
      setFloatingOutlineOpen(false);
    }
  }, [viewportHydrated, floatingMode]);

  // 学习模式与全屏互斥：切到盲讲/挖空时强制退出并清掉会话偏好。
  useEffect(() => {
    if (fullscreen && effectiveMode !== 'read') {
      setFullscreen(false);
      persistDocFullscreen(false);
    }
  }, [fullscreen, effectiveMode]);

  // 收起后的展开图标锚在阅读区可见范围顶部：窄屏顶栏会换行变高，需跟随测量。
  useEffect(() => {
    if (chrome.panelToggle !== 'floating' || fullscreenActive) return;
    const header = headerRef.current;
    if (!header) return;
    const measure = () => {
      setDocHeaderHeight(header.getBoundingClientRect().height);
    };
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(header);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [chrome.panelToggle, fullscreenActive, data]);

  // 窄屏非全屏下动态测量吸底复习栏高度，确保悬浮大纲在其换行时也不重叠。
  useEffect(() => {
    if (outlinePresentation !== 'floating' || fullscreenActive) return;
    const footer = footerRef.current;
    if (!footer) return;
    const measure = () => {
      const height = footer.getBoundingClientRect().height;
      setFooterHeight(height > 0 ? height : null);
    };
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(footer);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [outlinePresentation, fullscreenActive]);

  // 全屏下测量顶部紧凑栏高度（计划 / 路线 / 孤点），避免悬浮大纲遮挡。
  useEffect(() => {
    if (
      outlinePresentation !== 'floating' ||
      !fullscreenActive ||
      docHeaderMode === 'none'
    ) {
      setFullscreenRouteBarHeight(0);
      return;
    }
    const bar = fullscreenRouteBarRef.current;
    if (!bar) {
      setFullscreenRouteBarHeight(0);
      return;
    }
    const measure = () => {
      setFullscreenRouteBarHeight(Math.ceil(bar.getBoundingClientRect().height));
    };
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(bar);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [outlinePresentation, fullscreenActive, docHeaderMode]);

  useEffect(() => {
    const action = resolveDocEscapeAction({
      presentation: outlinePresentation,
      floatingOpen: floatingOutlineOpen,
      fullscreenActive,
    });
    if (action === 'none') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (action === 'close-floating-outline') {
        event.preventDefault();
        updateFloatingOutlineOpen(false);
        return;
      }
      setFullscreen(false);
      persistDocFullscreen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    outlinePresentation,
    floatingOutlineOpen,
    fullscreenActive,
    updateFloatingOutlineOpen,
  ]);

  // The URL's ?mode= is authoritative when navigation changes it (deep link,
  // back/forward); user clicks only change local state until the URL changes.
  useEffect(() => {
    setStudyMode(urlMode);
  }, [urlMode]);

  useEffect(() => {
    setPalaceView(urlPalaceView);
  }, [urlPalaceView]);

  // 返回地址与深链里的 `?palace=` 恢复同一座总宫殿。
  useEffect(() => {
    setPalaceInitialId(urlPalaceId);
  }, [urlPalaceId]);

  useEffect(() => {
    if (!data) return;
    const normalized = normalizeStudyMode(data.doc, studyMode);
    if (normalized !== studyMode) setStudyMode(normalized);
  }, [data, studyMode]);

  // 进出宫殿的显隐过渡：进入强制收起；离开还原进入前的持久化状态。
  // 殿内手动操作不回写持久化，所以持久化值始终是进入前的状态。
  useEffect(() => {
    const previous = prevEffectiveModeRef.current;
    prevEffectiveModeRef.current = effectiveMode;
    if (!data || previous === null) return;
    const decision = resolveRightPanelModeChange({
      prevMode: previous,
      nextMode: effectiveMode,
      persistedOpen: loadRightPanelOpen(),
    });
    if (decision) setRightPanelOpen(decision.open);
  }, [data, effectiveMode]);

  const existingDocIds = useMemo(
    () => new Set((corpus?.docs ?? []).map((doc) => doc.id)),
    [corpus]
  );

  // Markdown selection → floating capture bar (HTML previews are whole-doc only).
  useEffect(() => {
    if (!data || isHtml || effectiveMode !== 'read') {
      setSelectionBar(null);
      return;
    }
    const handleSelection = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        setSelectionBar(null);
        return;
      }
      const range = selection.getRangeAt(0);
      const prose = articleRef.current?.querySelector('.md-prose');
      if (!prose || !prose.contains(range.commonAncestorContainer)) {
        setSelectionBar(null);
        return;
      }
      const crossesCaptureControl = Array.from(prose.querySelectorAll('button')).some((button) => {
        try {
          return range.intersectsNode(button);
        } catch {
          return false;
        }
      });
      const quote = normalizeSelectionQuote(selection.toString(), crossesCaptureControl);
      if (quote.length < 2 || quote.length > 1000) {
        setSelectionBar(null);
        return;
      }
      const heading = findNearestHeading(prose, range.startContainer);
      const rect = range.getBoundingClientRect();
      const left = Math.min(
        Math.max(12, window.innerWidth - 160),
        Math.max(12, rect.left + rect.width / 2 - 60)
      );
      const top = Math.max(12, Math.min(window.innerHeight - 60, rect.top - 44));
      const headingText = heading ? headingLabel(heading) : '';
      const plainText = readableProseText(prose);
      setSelectionBar({
        top,
        left,
        anchor: buildSelectionAnchor({
          quote,
          heading: headingText || undefined,
          headingId: heading?.id || undefined,
          plainText,
        }),
      });
    };
    document.addEventListener('mouseup', handleSelection);
    document.addEventListener('keyup', handleSelection);
    return () => {
      document.removeEventListener('mouseup', handleSelection);
      document.removeEventListener('keyup', handleSelection);
    };
  }, [data, isHtml, effectiveMode]);

  useEffect(() => {
    handledRevisionRef.current = null;
    setAnchorNotice('');
    setSelectionBar(null);
    clearRevisionHighlight();
  }, [docId]);

  useEffect(() => {
    clearRevisionHighlight();
  }, [revisionParam]);

  // Follow a drawer anchor deep link (?revision=<id>) after the doc and queue load.
  useEffect(() => {
    if (!revisionParam || !data) return;
    if (handledRevisionRef.current === revisionParam) return;
    const item = revisionQueue?.items.find((candidate) => candidate.id === revisionParam);
    if (!item) return;
    if (item.relPath !== data.doc.relPath) {
      handledRevisionRef.current = revisionParam;
      return;
    }

    if (isHtml) {
      handledRevisionRef.current = revisionParam;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setAnchorNotice('已定位到 HTML 资料顶部：HTML 原始资料仅支持整篇捕获与定位。');
      return;
    }

    // A drawer jump from 大纲盲讲 / Mermaid 盲讲 must land in read mode instead
    // of being swallowed: drop ?mode from the URL, switch mode, then retry.
    if (effectiveMode !== 'read') {
      const params = new URLSearchParams(window.location.search);
      params.delete('mode');
      const query = params.toString();
      router.replace(`${window.location.pathname}${query ? `?${query}` : ''}`);
      setStudyMode('read');
      return;
    }

    const prose = articleRef.current?.querySelector('.md-prose');
    if (!prose) return;
    handledRevisionRef.current = revisionParam;
    const headings = Array.from(prose.querySelectorAll<HTMLElement>('h2, h3')).map((heading) => ({
      id: heading.id,
      text: headingLabel(heading),
    }));
    const plainText = readableProseText(prose);
    const resolution = resolveAnchorLocation(item.anchor, headings, plainText);

    let target: HTMLElement | null = null;
    if (resolution.mode === 'selection' && item.anchor.quote) {
      const range = findQuoteRange(prose, item.anchor.quote);
      if (range) {
        highlightRevisionRange(range);
        target = range.startContainer.parentElement;
      }
    }
    if (!target && resolution.headingId) {
      target = document.getElementById(resolution.headingId);
    }
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (resolution.drifted) {
      setAnchorNotice(
        resolution.mode === 'section'
          ? '原位置已变动，已定位到所属小节。'
          : '原位置已变动，已定位到文档顶部。'
      );
    } else {
      setAnchorNotice('');
    }
  }, [revisionParam, data, revisionQueue, isHtml, effectiveMode, router]);

  const handleCaptureSection = useCallback((heading: string, headingId?: string) => {
    setCaptureDraft({
      anchor: { kind: 'section', heading, ...(headingId ? { headingId } : {}) },
      title: `小节「${heading}」`,
    });
  }, []);

  const handleCapturePalaceRoom = useCallback((request: PalaceRoomCaptureRequest) => {
    setCaptureDraft({
      anchor: {
        kind: 'selection',
        quote: request.quote,
        headingId: request.headingId,
      },
      lockedKind: request.kind,
      title: request.kind === 'question' ? '房间提疑问' : '房间记修订',
    });
  }, []);

  const handleAiCapture = useCallback(
    async (snapshot: RevisionAiSnapshot, note: string) => {
      const targetDoc = data?.doc;
      if (!targetDoc) return;
      try {
        const result = await createRevisionItem({
          channel: 'ai-recall',
          relPath: targetDoc.relPath,
          anchor: { kind: 'document' },
          note,
          aiSnapshot: snapshot,
        });
        setAnchorNotice(result.deduped ? '该修订项已在队列中' : '已沉淀为修订项');
        openQueueDrawer({ relPath: targetDoc.relPath });
        window.setTimeout(() => setAnchorNotice(''), 3000);
      } catch (err) {
        setAnchorNotice(err instanceof Error ? err.message : '沉淀修订项失败');
      }
    },
    [data, createRevisionItem, openQueueDrawer]
  );

  if (phase === 'loading' || phase === 'idle') {
    return (
      <div className="p-8 text-sm text-[var(--ink-secondary)]">
        正在加载《{docId}》…
      </div>
    );
  }

  if (phase === 'error') {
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

  // ready 阶段必有正文；这里只做类型收窄。
  if (!data) return null;

  const { doc, neighbors, brokenLinks, reviewRecord } = data;
  const standaloneLearningStatus = learningModel.deriveDocLearningStatus(
    doc.id,
    learningState ?? corpus?.learningState,
    corpus?.reviewState
  );
  const activeRevisionCount = countActiveItemsForDoc(revisionQueue?.items ?? [], doc.relPath);
  const layerMeta = LAYER_META[doc.layer];
  const mastery = reviewRecord?.mastery ?? 'untested';
  const masteryMeta = MASTERY_META[mastery];
  const activePanel: RightPanel = isHtml ? 'context' : rightPanel;
  const activeOpenUri = buildLocalOpenUri(openMode, doc.fileUri);
  const exploreHref = `/explore?${new URLSearchParams({
    view: 'tree',
    doc: doc.id,
  }).toString()}`;

  // 右栏手动收起/展开：非宫殿模式写入持久化，宫殿内只改会话态。
  const applyRightPanelOpen = (open: boolean) => {
    const decision = resolveRightPanelToggle({ mode: effectiveMode, nextOpen: open });
    setRightPanelOpen(decision.open);
    if (decision.persist) persistRightPanelOpen(decision.open);
  };

  const handleToggleRightPanel = () => {
    applyRightPanelOpen(!rightPanelOpen);
  };

  const handleGoBack = () => {
    if (!canGoBack) return;
    router.back();
  };

  // 右栏收起时切换「脉络 / AI 抽测」自动展开并切换面板。
  const handleSelectRightPanel = (panel: RightPanel) => {
    setRightPanel(panel);
    if (!rightPanelOpen) applyRightPanelOpen(true);
  };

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

  const flashRatingNotice = (message: string) => {
    setRatingNotice(message);
    window.setTimeout(() => setRatingNotice(''), 3000);
  };

  const handleMarkWeakSpot = async (input: WeakSpotMarkInput) => {
    try {
      await markWeakSpotApi(doc.id, input);
      await refresh();
      flashRatingNotice('已标记卡壳弱点');
    } catch (err) {
      flashRatingNotice(err instanceof Error ? err.message : '标记卡壳失败');
    }
  };

  const handleResolveWeakSpot = async (key: string) => {
    try {
      await resolveWeakSpotApi(doc.id, key, 'manual');
      await refresh();
      flashRatingNotice('已确认掌握并消红');
    } catch (err) {
      flashRatingNotice(err instanceof Error ? err.message : '消红失败');
    }
  };

  const handleCleanupWeakSpots = async (keys: string[]) => {
    try {
      await cleanupWeakSpotsApi(doc.id, keys);
      await refresh();
      flashRatingNotice(`已清理 ${keys.length} 条漂移卡壳项`);
    } catch (err) {
      flashRatingNotice(err instanceof Error ? err.message : '清理卡壳项失败');
    }
  };

  const handleMarkPlanLearned = async () => {
    if (!activePlan) return;
    setPlanBusy(true);
    try {
      const result = await updateDocLearning({
        docId: doc.id,
        status: 'learned',
        planId: activePlan.id,
        enrollReview: true,
      });
      await refresh();
      flashRatingNotice(
        result.enrolled ? '已标记学完并加入复习（次日到期）' : '已标记学完（已在复习队列）'
      );
    } catch (err) {
      flashRatingNotice(err instanceof Error ? err.message : '标记学完失败');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleUndoPlanLearned = async () => {
    if (!activePlan) return;
    setPlanBusy(true);
    try {
      await updateDocLearning({
        docId: doc.id,
        status: 'in_progress',
        planId: activePlan.id,
        reviewEnabled: false,
        enrollReview: false,
      });
      await refresh();
      flashRatingNotice('已撤销学完，继续保留在计划中');
    } catch (err) {
      flashRatingNotice(err instanceof Error ? err.message : '撤销学完失败');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleStandaloneMarkLearned = async () => {
    setStandaloneBusy(true);
    try {
      const result = await updateDocLearning({
        docId: doc.id,
        status: 'learned',
        reviewEnabled: true,
        enrollReview: true,
      });
      await refresh();
      flashRatingNotice(
        result.enrolled
          ? '已消化完成并加入定期复习（次日到期）'
          : '已消化完成（已在复习队列）'
      );
    } catch (err) {
      flashRatingNotice(err instanceof Error ? err.message : '完成孤点消化失败');
    } finally {
      setStandaloneBusy(false);
    }
  };

  const handleStandaloneArchive = async () => {
    setStandaloneBusy(true);
    try {
      await updateDocLearning({
        docId: doc.id,
        status: 'archived',
        reviewEnabled: false,
        enrollReview: false,
      });
      await refresh();
      flashRatingNotice('已读完归档，移出孤点队列且不会进入复习');
    } catch (err) {
      flashRatingNotice(err instanceof Error ? err.message : '归档孤点文档失败');
    } finally {
      setStandaloneBusy(false);
    }
  };

  const handleTogglePlanCheckpoint = async (key: string, done: boolean) => {
    if (!activePlan) return;
    setPlanBusy(true);
    try {
      await updatePlanProgress({
        action: 'toggle-checkpoint',
        planId: activePlan.id,
        key,
        done,
      });
    } catch (err) {
      flashRatingNotice(err instanceof Error ? err.message : '更新实践检查点失败');
    } finally {
      setPlanBusy(false);
    }
  };

  const activeWeakSpotCount =
    reconcileWeakSpots(
      doc.headingGroups,
      doc.mermaidBlocks,
      reviewRecord?.weakSpots
    ).matched.length +
    reconcilePalaceWeakSpots(doc.palaceBlocks, reviewRecord?.weakSpots).matched
      .length;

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
              <button
                type="button"
                onClick={handleGoBack}
                disabled={!canGoBack}
                title={canGoBack ? '返回浏览器上一页' : '没有可返回的上一页'}
                className="inline-flex items-center gap-1 rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5 font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>返回</span>
              </button>
              <span className="text-slate-300">/</span>
              <Link
                href={exploreHref}
                title="在知识网络中定位当前文档"
                className="inline-flex items-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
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
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyUri()}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5 text-[10px] hover:bg-[var(--bg-tint)]"
                  title={`复制 ${OPEN_MODE_META[openMode].label} 路径：${activeOpenUri}`}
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
                  定位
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
                    onClick={() => handleSelectRightPanel('context')}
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
                    onClick={() => handleSelectRightPanel('ai')}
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

              {/* 大纲、全屏与收起控件随右栏卡片走，顶栏只保留阅读/学习入口 */}

              {activeRevisionCount > 0 && (
                <button
                  type="button"
                  onClick={() => openQueueDrawer({ relPath: doc.relPath })}
                  title="打开修订队列并只看本篇"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 transition hover:bg-amber-100"
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  <span>本篇 {activeRevisionCount} 条</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setCaptureDraft({
                    anchor: { kind: 'document' },
                    title: isHtml ? '整篇 HTML 资料' : '整篇文档',
                  })
                }
                title={isHtml ? 'HTML 原始资料仅支持整篇捕获，不修改原文' : '为整篇文档记录修订项'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-medium text-violet-800 transition hover:bg-violet-100"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span>记录修订项</span>
              </button>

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

      {anchorNotice ? (
        <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-6 py-2 text-xs text-amber-900">
          <span>{anchorNotice}</span>
          <button
            type="button"
            onClick={() => setAnchorNotice('')}
            className="shrink-0 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] hover:bg-amber-100"
          >
            知道了
          </button>
        </div>
      ) : null}

      {!fullscreenActive && docHeaderMode === 'plan' && activePlan && planProgress ? (
        <DocPlanBar
          plan={activePlan}
          progress={planProgress}
          docId={doc.id}
          reviewRecord={reviewRecord}
          busy={planBusy}
          onMarkLearned={() => void handleMarkPlanLearned()}
          onUndoLearned={() => void handleUndoPlanLearned()}
          onToggleCheckpoint={(key, done) => void handleTogglePlanCheckpoint(key, done)}
        />
      ) : !fullscreenActive && docHeaderMode === 'route' && activeRouteView ? (
        <DocRouteBar
          view={activeRouteView}
          open={routeOpen}
          onToggleOpen={() => setRouteOpen((open) => !open)}
          onNavigate={goToRouteDoc}
          onSetCompleted={handleSetRouteCompleted}
          onBackToMap={() => router.push(docHref(activeRouteView.mapDocId))}
        />
      ) : !fullscreenActive && docHeaderMode === 'standalone' ? (
        <StandaloneBar
          doc={doc}
          status={standaloneLearningStatus}
          busy={standaloneBusy}
          onMarkLearned={() => void handleStandaloneMarkLearned()}
          onArchive={() => void handleStandaloneArchive()}
        />
      ) : null}

      {/* Main Reader + Right Drawer；全屏时同一 DOM 子树切为覆盖层，iframe 不重载 */}
      <div
        ref={readerScrollRef}
        className={
          fullscreenActive
            ? 'doc-fullscreen fixed inset-0 z-50 flex w-full flex-col overflow-y-auto bg-[var(--bg-canvas)]'
            : 'mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 px-6 py-6 lg:grid-cols-12'
        }
      >
        {fullscreenActive && docHeaderMode === 'plan' && activePlan && planProgress ? (
          <div ref={fullscreenRouteBarRef} className="sticky top-0 z-20">
            <DocPlanBar
              plan={activePlan}
              progress={planProgress}
              docId={doc.id}
              reviewRecord={reviewRecord}
              busy={planBusy}
              compact
              onMarkLearned={() => void handleMarkPlanLearned()}
              onUndoLearned={() => void handleUndoPlanLearned()}
              onToggleCheckpoint={(key, done) => void handleTogglePlanCheckpoint(key, done)}
            />
          </div>
        ) : fullscreenActive && docHeaderMode === 'route' && activeRouteView ? (
          <div ref={fullscreenRouteBarRef} className="sticky top-0 z-20">
            <DocRouteBar
              view={activeRouteView}
              open={routeOpen}
              onToggleOpen={() => setRouteOpen((open) => !open)}
              onNavigate={goToRouteDoc}
              onSetCompleted={handleSetRouteCompleted}
              onBackToMap={() => router.push(docHref(activeRouteView.mapDocId))}
              compact
            />
          </div>
        ) : fullscreenActive && docHeaderMode === 'standalone' ? (
          <div ref={fullscreenRouteBarRef} className="sticky top-0 z-20">
            <StandaloneBar
              doc={doc}
              status={standaloneLearningStatus}
              busy={standaloneBusy}
              compact
              onMarkLearned={() => void handleStandaloneMarkLearned()}
              onArchive={() => void handleStandaloneArchive()}
            />
          </div>
        ) : null}

        <article
          ref={articleRef}
          className={`${
            fullscreenActive
              ? isHtml
                ? 'min-w-0 flex-1'
                : 'flex min-w-0 grow shrink-0 flex-col pb-20'
              : chrome.panelToggle === 'card'
              ? 'min-w-0 lg:col-span-8'
              : 'min-w-0 lg:col-span-12'
          }${chrome.proseMeasure === 'full' ? ' doc-prose-full' : ''}`}
        >
          {/* 右栏收起后的展开图标：落在正文右侧留白内，随阅读滚动容器固定在右上角 */}
          {chrome.panelToggle === 'floating' && (
            <div
              className="sticky z-10 flex h-0 justify-end"
              style={{ top: panelToggleTop }}
            >
              <button
                type="button"
                onClick={handleToggleRightPanel}
                aria-label="展开右栏"
                aria-controls="doc-right-panel"
                title="展开右栏"
                className="-mr-2 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] shadow-sm transition hover:bg-[var(--bg-tint)] sm:mr-0"
              >
                <PanelRightOpen className="h-4 w-4" />
              </button>
            </div>
          )}

          {!isHtml && mapRoute && !activePlan && (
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
              onCaptureSection={handleCaptureSection}
              fullscreen={fullscreenActive}
              weakSpots={reviewRecord?.weakSpots}
              onMarkWeakSpot={(input) => void handleMarkWeakSpot(input)}
              onResolveWeakSpot={(key) => void handleResolveWeakSpot(key)}
              onCleanupWeakSpots={(keys) => void handleCleanupWeakSpots(keys)}
              onOpenPalace={handleOpenPalace}
              palaceInitialId={palaceInitialId}
              palaceView={palaceView}
              onPalaceViewChange={handlePalaceViewChange}
              onRate={(rating) => void handleRate(rating)}
              ratingBusy={ratingBusy}
              palaceEntry={currentPalaceEntry}
              palaceTargetStates={palaceTargetStates}
              palaceBreadcrumb={palaceBreadcrumb}
              onOpenPalaceDoc={handleOpenPalaceDoc}
              onDrillPalaceDoc={handleDrillPalaceDoc}
              onCaptureRoom={handleCapturePalaceRoom}
            />
          )}

          {!isHtml && activeRouteView && !activePlan && (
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
                第 {activeRouteView.position} / {activeRouteView.total} 篇 · 已完成{' '}
                {activeRouteView.completed}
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

        <aside
          id="doc-right-panel"
          className={
            chrome.panelToggle === 'card'
              ? 'min-w-0 lg:col-span-4'
              : 'hidden'
          }
        >
          <div className="sticky top-28 min-w-0 overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 lg:max-h-[calc(100vh-12.5rem)] lg:overflow-y-auto">
            {/* 右栏首行：大纲开关与收起都跟着它们控制的卡片走 */}
            {chrome.panelToggle === 'card' && (
              <div className="mb-3 flex items-center justify-between gap-2">
                {chrome.outlineControl === 'card' ? (
                  <button
                    ref={outlineButtonRef}
                    type="button"
                    onClick={() => {
                      if (floatingMode) {
                        toggleFloatingOutline();
                        return;
                      }
                      const next = !outlineOpen;
                      setOutlineOpen(next);
                      persistOutlineOpen(next);
                    }}
                    disabled={!hasOutline}
                    aria-pressed={outlineVisible}
                    aria-controls={outlineVisible ? 'doc-outline-panel' : undefined}
                    title={
                      hasOutline
                        ? outlineVisible
                          ? '隐藏大纲'
                          : '显示大纲'
                        : '本文档没有可导航的标题'
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      outlineVisible
                        ? 'border-blue-200 bg-blue-50 text-blue-700'
                        : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
                    }`}
                  >
                    <ListTree className="h-3.5 w-3.5 text-blue-600" />
                    <span>大纲</span>
                  </button>
                ) : (
                  <span />
                )}
                <div className="ml-auto flex items-center gap-2">
                  {chrome.fullscreenControl === 'card' && (
                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      title="全屏阅读原文（Esc 退出）"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)]"
                    >
                      <Maximize2 className="h-3.5 w-3.5 text-blue-600" />
                      <span>全屏阅读</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleToggleRightPanel}
                    aria-label="收起右栏"
                    aria-controls="doc-right-panel"
                    title="收起右栏"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)]"
                  >
                    <PanelRightClose className="h-3.5 w-3.5" />
                    <span>收起</span>
                  </button>
                </div>
              </div>
            )}
            {outlinePresentation === 'sidebar' && outlineVisible && (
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
              <AiRecallPanel
                doc={doc}
                onCaptureRevision={handleAiCapture}
                onWeakSpotResolved={() => {
                  void refresh();
                }}
              />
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

      {/* 全屏或窄屏右下角悬浮大纲 */}
      {outlinePresentation === 'floating' && (
        <DocFloatingOutline
          open={floatingOutlineOpen}
          items={outline.items}
          activeId={outline.activeId}
          bottomOffset={computeFloatingOutlineBottomOffset({
            fullscreenActive,
            measuredFooterHeight: footerHeight,
          })}
          topReserve={
            fullscreenActive
              ? Math.max(64, fullscreenRouteBarHeight + 16)
              : 72
          }
          autoClose={shouldAutoCloseFloatingOutline(isNarrow)}
          toggleButtonRef={outlineButtonRef}
          onToggle={toggleFloatingOutline}
          onClose={closeFloatingOutline}
          onJump={outline.jumpTo}
        />
      )}

      {/* Bottom Sticky Review Check-in Bar */}
      {!isHtml && (
        <footer
          ref={footerRef}
          className="sticky bottom-0 z-20 border-t border-[var(--line-hairline)] bg-[var(--bg-surface)]/95 px-6 py-3 backdrop-blur"
        >
          <div className="mx-auto max-w-7xl">
            <DocReviewBar
              doc={doc}
              busy={ratingBusy}
              notice={ratingNotice}
              hasActiveWeakSpots={activeWeakSpotCount > 0}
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

      {/* 选区浮条：Markdown 正文划词后 3 秒内记录修订项 */}
      {selectionBar ? (
        <div
          className="fixed z-40"
          style={{ top: selectionBar.top, left: selectionBar.left }}
        >
          <button
            type="button"
            onClick={() => {
              setCaptureDraft({
                anchor: selectionBar.anchor,
                title: '正文选区',
                defaultNote: '',
              });
              setSelectionBar(null);
              window.getSelection()?.removeAllRanges();
            }}
            onMouseDown={(event) => {
              // Keep the DOM selection alive until click fires; otherwise mousedown
              // collapses it and the floating bar can unmount before capture.
              event.preventDefault();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-blue-800 shadow-lg hover:bg-blue-50"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            记录修订项
          </button>
        </div>
      ) : null}

      <RevisionCaptureDialog
        open={Boolean(captureDraft)}
        doc={doc}
        anchor={captureDraft?.anchor ?? { kind: 'document' }}
        planId={activePlan?.id ?? null}
        defaultNote={captureDraft?.defaultNote}
        aiSnapshot={captureDraft?.aiSnapshot ?? null}
        title={captureDraft?.title}
        lockedKind={captureDraft?.lockedKind}
        onClose={() => setCaptureDraft(null)}
      />
    </div>
  );
}