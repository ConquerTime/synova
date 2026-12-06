'use client';

import { useEffect, useRef } from 'react';
import { headingId, slugifyHeading } from '@/lib/kb/heading-anchors';
import {
  buildReadingProgress,
  clearReadingProgress,
  COMPLETED_DOC_RATIO,
  computeRestoreScrollTop,
  loadReadingProgress,
  MIN_RESTORE_DOC_RATIO,
  saveReadingProgress,
} from '@/lib/kb/reading-progress';
import type {
  HeadingSnapshot,
  ReadingProgress,
  ScrollSnapshot,
} from '@/lib/kb/reading-progress';

const SAVE_THROTTLE_MS = 300;
const RESTORE_RETRY_DELAYS = [0, 120, 320, 700];
// 与 rehypeHeadingIds 的标题计数范围保持一致；进度本身只跟踪 H2/H3。
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

interface RefLike<T> {
  readonly current: T | null;
}

function readSnapshot(
  container: HTMLElement | null,
  root: HTMLElement
): ScrollSnapshot {
  const scrollTop = container ? container.scrollTop : window.scrollY;
  const viewportHeight = container ? container.clientHeight : window.innerHeight;
  const scrollHeight = container
    ? container.scrollHeight
    : document.documentElement.scrollHeight;
  const containerTop = container ? container.getBoundingClientRect().top : 0;

  const counts = new Map<string, number>();
  const headings: HeadingSnapshot[] = [];
  const elements = root.querySelectorAll<HTMLElement>(HEADING_SELECTOR);

  for (const element of Array.from(elements)) {
    const text = (element.textContent ?? '').trim();
    const base = slugifyHeading(text);
    const occurrence = counts.get(base) ?? 0;
    counts.set(base, occurrence + 1);

    if (element.tagName !== 'H2' && element.tagName !== 'H3') continue;

    const top = container
      ? element.getBoundingClientRect().top - containerTop + scrollTop
      : element.getBoundingClientRect().top + window.scrollY;
    headings.push({
      index: headings.length,
      text,
      occurrence,
      slug: element.id || headingId(text, occurrence),
      top,
    });
  }

  return { headings, scrollTop, viewportHeight, scrollHeight };
}

function hasExplicitAnchor(root: HTMLElement): boolean {
  const hash = window.location.hash;
  if (hash.length <= 1) return false;
  let id = hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // 保留原始 hash
  }
  const target = document.getElementById(id);
  return Boolean(target && root.contains(target));
}

/**
 * 在原文阅读时记录滚动进度，并在重新打开文档 / 切回原文模式时静默恢复。
 *
 * - `scrollContainerRef` 为空时使用 window 滚动（/doc 全屏页）；
 *   传入时使用内层滚动容器（/explore 内联面板）。
 * - 只在 `enabled` 为 true（原文模式且内容可见）时写入。
 */
export function useReadingProgress({
  docId,
  enabled,
  contentRootRef,
  scrollContainerRef,
  onComplete,
}: {
  docId: string;
  enabled: boolean;
  contentRootRef: RefLike<HTMLElement>;
  scrollContainerRef?: RefLike<HTMLElement>;
  /** Called once when this document first crosses the completion threshold. */
  onComplete?: () => void;
}) {
  // Callback identity may change every render; keep it in a ref so the scroll
  // effect is keyed only by document identity and does not re-register.
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  // Completion state lives in refs so a late-arriving callback (route corpus
  // loading after the user already reached the bottom) can still fire once.
  const completedNotifiedRef = useRef(false);
  const lastRatioRef = useRef(0);
  const lastRatioDocIdRef = useRef<string | null>(null);

  // A document switch invalidates the previous document's ratio; without this
  // guard a late callback could mark the newly opened document complete.
  useEffect(() => {
    completedNotifiedRef.current = false;
    lastRatioRef.current = 0;
    lastRatioDocIdRef.current = null;
  }, [docId]);

  useEffect(() => {
    if (!enabled) return;
    const root = contentRootRef.current;
    if (!root) return;

    const container = scrollContainerRef?.current ?? null;
    const scrollHost: HTMLElement | Window = container ?? window;

    let disposed = false;
    let saveTimer: number | null = null;
    let lastProgress: ReadingProgress | null = null;
    let restoring = false;
    let cancelRestore = () => {};

    if (lastRatioDocIdRef.current !== docId) {
      completedNotifiedRef.current = false;
      lastRatioRef.current = 0;
    }

    const flush = () => {
      if (lastProgress) saveReadingProgress(docId, lastProgress);
    };

    const flushNow = () => {
      if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      flush();
    };

    const scheduleSave = () => {
      if (saveTimer !== null) return;
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        flush();
      }, SAVE_THROTTLE_MS);
    };

    const handleScroll = () => {
      if (disposed || restoring) return;
      const progress = buildReadingProgress(readSnapshot(container, root));
      if (!progress) return;
      lastProgress = progress;
      lastRatioDocIdRef.current = docId;
      lastRatioRef.current = progress.docRatio;
      scheduleSave();
      if (
        !completedNotifiedRef.current &&
        progress.docRatio >= COMPLETED_DOC_RATIO &&
        onCompleteRef.current
      ) {
        completedNotifiedRef.current = true;
        onCompleteRef.current();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };

    const handleBeforeUnload = () => flushNow();

    const resetToTop = () => {
      if (container) {
        container.scrollTop = 0;
      } else {
        window.scrollTo(0, 0);
      }
    };

    const stored = loadReadingProgress(docId);
    const completed = Boolean(stored && stored.docRatio >= COMPLETED_DOC_RATIO);
    if (completed) clearReadingProgress(docId);

    // 显式 #标题 锚点交给浏览器原生跳转，既不恢复也不重置，避免互相覆盖。
    const explicitAnchor = hasExplicitAnchor(root);
    const shouldRestore =
      Boolean(stored) &&
      !completed &&
      (stored?.docRatio ?? 0) >= MIN_RESTORE_DOC_RATIO &&
      !explicitAnchor;

    if (shouldRestore && stored) {
      const timers: number[] = [];
      restoring = true;

      const stopRestore = () => {
        restoring = false;
        for (const timer of timers) window.clearTimeout(timer);
        window.removeEventListener('wheel', stopRestore, true);
        window.removeEventListener('touchmove', stopRestore, true);
        window.removeEventListener('keydown', stopRestore, true);
      };
      cancelRestore = stopRestore;
      window.addEventListener('wheel', stopRestore, true);
      window.addEventListener('touchmove', stopRestore, true);
      window.addEventListener('keydown', stopRestore, true);

      for (const delay of RESTORE_RETRY_DELAYS) {
        timers.push(
          window.setTimeout(() => {
            if (disposed || !restoring) return;
            const scrollTop = computeRestoreScrollTop(
              stored,
              readSnapshot(container, root)
            );
            if (scrollTop === null) return;
            if (container) {
              container.scrollTop = scrollTop;
            } else {
              window.scrollTo(0, scrollTop);
            }
            if (delay === RESTORE_RETRY_DELAYS[RESTORE_RETRY_DELAYS.length - 1]) {
              stopRestore();
            }
          }, delay)
        );
      }
    } else if (!explicitAnchor) {
      resetToTop();
    }

    scrollHost.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      disposed = true;
      cancelRestore();
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      scrollHost.removeEventListener('scroll', handleScroll);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flush();
    };
  }, [docId, enabled, contentRootRef, scrollContainerRef]);

  // `onComplete` can arrive after the user has already reached the bottom
  // (e.g. a direct ?route= open before corpus.routes resolves). Re-check when
  // the callback becomes available instead of latching completion without it.
  useEffect(() => {
    if (!onComplete || completedNotifiedRef.current) return;
    if (lastRatioDocIdRef.current !== docId) return;
    if (lastRatioRef.current >= COMPLETED_DOC_RATIO) {
      completedNotifiedRef.current = true;
      onComplete();
    }
  }, [onComplete, docId]);
}