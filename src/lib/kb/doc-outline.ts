/**
 * 原文阅读右侧大纲：标题筛选、当前章节判定与开关偏好存储。
 *
 * 大纲条目直接来自渲染后的 DOM 标题（由 rehypeHeadingIds 注入稳定 id），
 * 不用 doc.sections 渲染：其 sec-N 不可用于定位，且解析时会跳过「关联知识」节。
 */

export interface OutlineHeadingLike {
  id: string;
  text: string;
  level: number;
}

export interface DocOutlineItem {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface OutlinePosition {
  id: string;
  /** 相对视口顶部的像素位置（getBoundingClientRect().top） */
  top: number;
}

export const DOC_OUTLINE_STORAGE_KEY = 'second-brain-doc-outline-open-v1';

/** 与 parser 的章节提取口径一致：自动关联区不进入大纲。 */
const SKIPPED_HEADINGS = new Set(['关联知识']);

/** 只保留可导航的 H2/H3，并跳过自动关联区。 */
export function toOutlineItems(
  headings: OutlineHeadingLike[]
): DocOutlineItem[] {
  const items: DocOutlineItem[] = [];
  for (const heading of headings) {
    if (heading.level !== 2 && heading.level !== 3) continue;
    const text = heading.text.trim();
    if (!heading.id || !text || SKIPPED_HEADINGS.has(text)) continue;
    items.push({ id: heading.id, text, level: heading.level });
  }
  return items;
}

/**
 * 当前章节：最后一个已越过阈值（sticky header 底部）的 H2/H3。
 * 第一条标题尚未到达阈值时返回 null，与阅读进度的判定口径一致。
 */
export function findActiveOutlineId(
  positions: OutlinePosition[],
  threshold: number
): string | null {
  let activeId: string | null = null;
  for (const position of positions) {
    if (position.top <= threshold) activeId = position.id;
  }
  return activeId;
}

export function loadOutlineOpen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DOC_OUTLINE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function persistOutlineOpen(open: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOC_OUTLINE_STORAGE_KEY, String(open));
  } catch {
    // localStorage 不可用时静默降级
  }
}