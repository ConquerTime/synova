'use client';

import { useCallback, useEffect, useState } from 'react';
import { findActiveOutlineId, toOutlineItems } from '@/lib/kb/doc-outline';
import type {
  DocOutlineItem,
  OutlinePosition,
} from '@/lib/kb/doc-outline';

/** 与 rehypeHeadingIds 的注入范围对齐；大纲只关心 H2/H3。 */
const OUTLINE_HEADING_SELECTOR = 'h2, h3';
/** 跳转后让标题顶部留在 sticky header 下方的呼吸间距 */
const SCROLL_PADDING = 16;

interface RefLike<T> {
  readonly current: T | null;
}

/**
 * 原文阅读的大纲：扫描正文标题、跟踪当前章节，并提供点击跳转。
 * 只在 /doc 全屏页使用（window 滚动）；面板隐藏时不挂载任何监听。
 */
export function useDocOutline({
  enabled,
  docId,
  content,
  contentRootRef,
  headerRef,
}: {
  enabled: boolean;
  docId: string;
  /** 正文 Markdown；变化时重新扫描标题 */
  content: string;
  contentRootRef: RefLike<HTMLElement>;
  headerRef: RefLike<HTMLElement>;
}) {
  const [items, setItems] = useState<DocOutlineItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const headerOffset = useCallback(
    () =>
      (headerRef.current?.getBoundingClientRect().height ?? 0) + SCROLL_PADDING,
    [headerRef]
  );

  const jumpTo = useCallback(
    (id: string) => {
      const element = document.getElementById(id);
      if (!element) return;
      const top =
        element.getBoundingClientRect().top + window.scrollY - headerOffset();
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    },
    [headerOffset]
  );

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setActiveId(null);
      return;
    }
    const root = contentRootRef.current;
    if (!root) return;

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
      const positions: OutlinePosition[] = [];
      for (const item of outlineItems) {
        const element = document.getElementById(item.id);
        if (!element) continue;
        positions.push({
          id: item.id,
          top: element.getBoundingClientRect().top,
        });
      }
      // 与阅读进度的 2px 容差一致，吸收平滑滚动落点的亚像素误差。
      setActiveId(findActiveOutlineId(positions, headerOffset() + 2));
    };

    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(updateActive);
    };

    updateActive();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);

    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [enabled, docId, content, contentRootRef, headerRef, headerOffset]);

  return { items, activeId, jumpTo };
}