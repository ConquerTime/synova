'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ExternalLink, Maximize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  MAX_LIGHTBOX_ZOOM,
  MIN_LIGHTBOX_ZOOM,
  handleLightboxDoubleClick,
  openLightbox,
  panLightbox,
  resetLightboxView,
  resolveLightboxEscape,
  setLightboxZoom,
  zoomLightbox,
  type LightboxSession,
  type LightboxSource,
} from '@/lib/kb/reading-lightbox';
import { docHref } from '@/lib/kb/ui-meta';

export interface ReadingLightboxController {
  open: (source: LightboxSource) => void;
}

const LightboxContext = createContext<ReadingLightboxController | null>(null);
const ImageLinkContext = createContext<string | null>(null);

/** 原文阅读里的图片/ Mermaid 卡片通过它打开放大弹窗。 */
export function useReadingLightbox(): ReadingLightboxController | null {
  return useContext(LightboxContext);
}

/** 图片被链接包裹时，由 Markdown 的 a 渲染器注入原始 href。 */
export function useImageLinkHref(): string | null {
  return useContext(ImageLinkContext);
}

export function ImageLinkProvider({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return <ImageLinkContext.Provider value={href}>{children}</ImageLinkContext.Provider>;
}

function touchDistance(touches: TouchList): number {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

const TOOLBAR_BUTTON =
  'inline-flex items-center gap-1 rounded-md border border-white/25 bg-black/45 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-black/65 disabled:cursor-not-allowed disabled:opacity-40';

const CORNER_ICON =
  'absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--line-hairline)] bg-white/90 text-[var(--ink-secondary)] shadow-sm transition hover:bg-white hover:text-[var(--ink-primary)]';

export function ReadingLightboxProvider({
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
  children,
}: {
  currentRelPath: string;
  existingDocIds: ReadonlySet<string>;
  onNavigateDoc?: (docId: string) => void;
  children: ReactNode;
}) {
  const router = useRouter();
  const [session, setSession] = useState<LightboxSession | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const touchPanRef = useRef<{ x: number; y: number } | null>(null);
  const latestZoomRef = useRef(MIN_LIGHTBOX_ZOOM);
  const [dragging, setDragging] = useState(false);

  const isOpen = session !== null;
  latestZoomRef.current = session?.zoom ?? MIN_LIGHTBOX_ZOOM;

  const open = useCallback(
    (source: LightboxSource) => {
      const next = openLightbox(source, { currentRelPath, existingDocIds });
      if (next) setSession(next);
    },
    [currentRelPath, existingDocIds]
  );

  const close = useCallback(() => {
    dragRef.current = null;
    pinchRef.current = null;
    touchPanRef.current = null;
    setDragging(false);
    setSession(null);
  }, []);

  const controller = useMemo(() => ({ open }), [open]);

  // 会话打开时冻结正文滚动：正文在普通阅读、全屏覆盖层和侧栏工作台里可能由
  // 不同的滚动容器承担，逐个锁住 content 的滚动祖先，并记下 scrollTop；
  // 关闭时还原样式与阅读位置。
  useEffect(() => {
    if (!isOpen) return;
    type ScrollLock = {
      el: HTMLElement;
      overflowX: string;
      overflowY: string;
      scrollLeft: number;
      scrollTop: number;
    };
    const locks: ScrollLock[] = [];
    const lock = (el: HTMLElement) => {
      const style = el.style;
      locks.push({
        el,
        overflowX: style.overflowX,
        overflowY: style.overflowY,
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
      });
      style.overflowY = 'hidden';
    };

    let ancestor = contentRef.current?.parentElement ?? null;
    while (ancestor && ancestor !== document.body) {
      const overflowY = window.getComputedStyle(ancestor).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') lock(ancestor);
      ancestor = ancestor.parentElement;
    }
    lock(document.body);

    return () => {
      for (const saved of locks) {
        saved.el.style.overflowX = saved.overflowX;
        saved.el.style.overflowY = saved.overflowY;
        if (saved.el.scrollLeft !== saved.scrollLeft) {
          saved.el.scrollLeft = saved.scrollLeft;
        }
        if (saved.el.scrollTop !== saved.scrollTop) {
          saved.el.scrollTop = saved.scrollTop;
        }
      }
    };
  }, [isOpen]);

  // Escape 优先级：捕获阶段消费，全屏阅读的 window 监听收不到这次关闭信号。
  // 翻页键同步拦截，避免焦点在弹窗里时把正文滚动带走。
  useEffect(() => {
    if (!isOpen) return;
    const scrollKeys = new Set([
      'PageDown',
      'PageUp',
      'Home',
      'End',
      'ArrowDown',
      'ArrowUp',
      'ArrowLeft',
      'ArrowRight',
    ]);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (resolveLightboxEscape(session) === 'pass-through') return;
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (!scrollKeys.has(event.key)) return;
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
      event.preventDefault();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, session, close]);

  // 滚轮缩放在弹窗内消费，避免带着正文一起滚动。
  useEffect(() => {
    if (!isOpen) return;
    const overlay = overlayRef.current;
    if (!overlay) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.25 : -0.25;
      setSession((current) => (current ? zoomLightbox(current, delta) : current));
    };
    overlay.addEventListener('wheel', handleWheel, { passive: false });
    return () => overlay.removeEventListener('wheel', handleWheel);
  }, [isOpen]);

  // 触屏：双指捏合按起始倍率缩放，单指拖动平移。
  useEffect(() => {
    if (!isOpen) return;
    const stage = stageRef.current;
    if (!stage) return;
    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        pinchRef.current = {
          distance: touchDistance(event.touches),
          zoom: latestZoomRef.current,
        };
        touchPanRef.current = null;
      } else if (event.touches.length === 1 && latestZoomRef.current > MIN_LIGHTBOX_ZOOM) {
        touchPanRef.current = {
          x: event.touches[0].clientX,
          y: event.touches[0].clientY,
        };
      }
    };
    const handleTouchMove = (event: TouchEvent) => {
      // 任何触摸滚动都留在弹窗里，不能漏给正文容器。
      event.preventDefault();
      if (event.touches.length === 2 && pinchRef.current) {
        const ratio = touchDistance(event.touches) / pinchRef.current.distance;
        const zoom = pinchRef.current.zoom * ratio;
        setSession((current) => (current ? setLightboxZoom(current, zoom) : current));
        return;
      }
      if (event.touches.length === 1 && touchPanRef.current) {
        const touch = event.touches[0];
        const dx = touch.clientX - touchPanRef.current.x;
        const dy = touch.clientY - touchPanRef.current.y;
        touchPanRef.current = { x: touch.clientX, y: touch.clientY };
        setSession((current) => (current ? panLightbox(current, dx, dy) : current));
      }
    };
    const handleTouchEnd = () => {
      pinchRef.current = null;
      touchPanRef.current = null;
    };
    stage.addEventListener('touchstart', handleTouchStart, { passive: true });
    stage.addEventListener('touchmove', handleTouchMove, { passive: false });
    stage.addEventListener('touchend', handleTouchEnd);
    stage.addEventListener('touchcancel', handleTouchEnd);
    return () => {
      stage.removeEventListener('touchstart', handleTouchStart);
      stage.removeEventListener('touchmove', handleTouchMove);
      stage.removeEventListener('touchend', handleTouchEnd);
      stage.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [isOpen]);

  const zoomBy = (delta: number) =>
    setSession((current) => (current ? zoomLightbox(current, delta) : current));
  const reset = () =>
    setSession((current) => (current ? resetLightboxView(current) : current));
  const onDoubleClick = () =>
    setSession((current) => (current ? handleLightboxDoubleClick(current) : current));

  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    if (!session || session.zoom <= MIN_LIGHTBOX_ZOOM || event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    setSession((current) => (current ? panLightbox(current, dx, dy) : current));
  };
  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  };

  const handleOpenLink = () => {
    if (!session?.link) return;
    if (session.link.kind === 'external') return; // 外链由 <a target="_blank"> 自己处理
    const docId = session.link.docId;
    close();
    if (onNavigateDoc) onNavigateDoc(docId);
    else router.push(docHref(docId));
  };

  const modalNode = session ? (
        <div
          ref={overlayRef}
          role="dialog"
          aria-modal="true"
          aria-label="放大查看"
          className="fixed inset-0 z-[100] touch-none overscroll-contain overflow-hidden bg-black/75 text-white"
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap justify-end gap-2 p-4"
            onClick={stop}
          >
            <div className="pointer-events-auto flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => zoomBy(0.5)}
                disabled={session.zoom >= MAX_LIGHTBOX_ZOOM}
                className={TOOLBAR_BUTTON}
                title="放大"
              >
                <ZoomIn className="h-3.5 w-3.5" />
                <span>放大</span>
              </button>
              <button
                type="button"
                onClick={() => zoomBy(-0.5)}
                disabled={session.zoom <= MIN_LIGHTBOX_ZOOM}
                className={TOOLBAR_BUTTON}
                title="缩小"
              >
                <ZoomOut className="h-3.5 w-3.5" />
                <span>缩小</span>
              </button>
              <button type="button" onClick={reset} className={TOOLBAR_BUTTON} title="重置">
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置</span>
              </button>
              {session.link ? (
                session.link.kind === 'external' ? (
                  <a
                    href={session.link.href}
                    target="_blank"
                    rel="noreferrer"
                    className={TOOLBAR_BUTTON}
                    title="在新标签页打开链接"
                    onClick={stop}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>打开链接</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handleOpenLink}
                    className={TOOLBAR_BUTTON}
                    title="在知识库中打开链接文档"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>打开链接</span>
                  </button>
                )
              ) : null}
              <button
                type="button"
                onClick={close}
                autoFocus
                className={TOOLBAR_BUTTON}
                title="关闭（Esc）"
              >
                <X className="h-3.5 w-3.5" />
                <span>关闭</span>
              </button>
            </div>
          </div>

          <div
            ref={stageRef}
            className="flex h-full w-full touch-none items-center justify-center p-4 pt-16 pb-16"
            onClick={(event) => {
              if (event.target === event.currentTarget) close();
            }}
          >
            <div
              className="flex max-h-full max-w-full select-none items-center justify-center rounded-lg bg-white p-2"
              style={{
                transform: `translate(${session.pan.x}px, ${session.pan.y}px) scale(${session.zoom})`,
                transformOrigin: 'center center',
                cursor:
                  session.zoom > MIN_LIGHTBOX_ZOOM
                    ? dragging
                      ? 'grabbing'
                      : 'grab'
                    : 'default',
                touchAction: 'none',
              }}
              onClick={stop}
              onDoubleClick={onDoubleClick}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
            >
              {session.source.kind === 'image' ? (
                // 展示正文已经解析好的地址；外链、本地接口与 data URI 原样复用。
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={session.source.src}
                  alt={session.source.alt ?? ''}
                  draggable={false}
                  className="max-h-[calc(100vh-9rem)] max-w-[92vw] object-contain"
                />
              ) : (
                <div
                  className="reading-lightbox-svg max-h-[calc(100vh-9rem)] w-[min(92vw,1100px)] overflow-hidden [&>svg]:h-auto [&>svg]:max-h-[calc(100vh-9rem)] [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: session.source.svg }}
                />
              )}
            </div>
          </div>

          {session.caption ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/70 to-transparent px-6 pb-4 pt-10 text-center text-sm text-white/90">
              {session.caption}
            </div>
          ) : null}
        </div>
      ) : null;

  return (
    <LightboxContext.Provider value={controller}>
      <div ref={contentRef} className="contents">
        {children}
      </div>
      {modalNode && typeof document !== 'undefined'
        ? createPortal(modalNode, document.body)
        : modalNode}
    </LightboxContext.Provider>
  );
}

/** 图片右上角的放大图标；点击与点击图片等价。 */
export function ImageZoomButton({
  onClick,
  className,
}: {
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label="放大查看"
      title="放大查看"
      onClick={onClick}
      className={className ?? CORNER_ICON}
    >
      <Maximize2 className="h-3.5 w-3.5" />
    </button>
  );
}