'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  computeOutlineRelativeTop,
  computeOutlineScrollTarget,
  computeOutlineThreshold,
  findActiveOutlineId,
  toOutlineItems,
} from '@/lib/kb/doc-outline';
import type {
  DocOutlineItem,
  OutlinePosition,
} from '@/lib/kb/doc-outline';

/** 与 rehypeHeadingIds 的注入范围对齐；大纲只关心 H2/H3。 */
const OUTLINE_HEADING_SELECTOR = 'h2, h3';

interface RefLike<T> {
  readonly current: T | null;
}

/**
 * 原文阅读的大纲：扫描正文标题、跟踪当前章节，并提供点击跳转。
 * - `scrollContainerRef` 为空时使用 window 滚动（非全屏）；
 *   传入时使用内层滚动容器（全屏覆盖层）。
 * - 面板隐藏时不挂载任何滚动或 resize 监听。
 */
export function useDocOutline({
  enabled,
  docId,
  content,
  contentRootRef,
  headerRef,
  scrollContainerRef,
}: {
  enabled: boolean;
  docId: string;
  /** 正文 Markdown；变化时重新扫描标题 */
  content: string;
  contentRootRef: RefLike<HTMLElement>;
  headerRef: RefLike<HTMLElement>;
  scrollContainerRef?: RefLike<HTMLElement>;
}) {
  const [items, setItems] = useState<DocOutlineItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const getTopBarHeight = useCallback(
    () => headerRef.current?.getBoundingClientRect().height ?? 0,
    [headerRef]
  );

  const jumpTo = useCallback(
    (id: string) => {
      const element = document.getElementById(id);
      if (!element) return;
      const container = scrollContainerRef?.current ?? null;
      const top = computeOutlineScrollTarget({
        elementTop: element.getBoundingClientRect().top,
        containerTop: container ? container.getBoundingClientRect().top : 0,
        currentScrollTop: container ? container.scrollTop : window.scrollY,
        topBarHeight: getTopBarHeight(),
      });
      if (container) {
        container.scrollTo({ top, behavior: 'smooth' });
      } else {
        window.scrollTo({ top, behavior: 'smooth' });
      }
    },
    [scrollContainerRef, getTopBarHeight]
  );

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setActiveId(null);
      return;
    }
    const root = contentRootRef.current;
    if (!root) return;

    const container = scrollContainerRef?.current ?? null;
    const scrollHost: HTMLElement | Window = container ?? window;

    const outlineItems = toOutlineItems(
      Array.from(
        root.querySelectorAll<HTMLElement>(OUTLINE_HEADING_SELECTOR)
      ).map((element) => ({
        id: element.id,
        text: element.textContent ?? '',
        level: Number(element.tagName.slice(1)),
      }))
    );
    setItems(outlineItems);
    setActiveId(null);

    let frame: number | null = null;
    const updateActive = () => {
      frame = null;
      const containerTop = container ? container.getBoundingClientRect().top : 0;
      const positions: OutlinePosition[] = [];
      for (const item of outlineItems) {
        const element = document.getElementById(item.id);
        if (!element) continue;
        positions.push({
          id: item.id,
          top: computeOutlineRelativeTop({
            elementTop: element.getBoundingClientRect().top,
            containerTop,
          }),
        });
      }
      setActiveId(
        findActiveOutlineId(positions, computeOutlineThreshold(getTopBarHeight()))
      );
    };

    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(updateActive);
    };

    updateActive();
    scrollHost.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);

    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      scrollHost.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [
    enabled,
    docId,
    content,
    contentRootRef,
    headerRef,
    scrollContainerRef,
    getTopBarHeight,
  ]);

  return { items, activeId, jumpTo };
}