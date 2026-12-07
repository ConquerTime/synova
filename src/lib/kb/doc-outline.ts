/**
 * 原文阅读大纲：标题筛选、当前章节判定、呈现形态决策、偏移计算与开关偏好存储。
 *
 * 大纲条目直接来自渲染后的 DOM 标题（由 rehypeHeadingIds 注入稳定 id），
 * 不用 doc.sections 渲染：其 sec-N 不可用于定位，且解析时会跳过「关联知识」节。
 */

import type { StudyMode } from './types';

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
  /** 相对滚动容器顶部的像素位置（window 滚动时即 getBoundingClientRect().top） */
  top: number;
}

export type OutlinePresentation = 'none' | 'sidebar' | 'floating';
export type DocEscapeAction =
  | 'close-floating-outline'
  | 'exit-fullscreen'
  | 'none';

export const DOC_OUTLINE_STORAGE_KEY = 'second-brain-doc-outline-open-v1';
/** 与 DocReaderView 的 lg:grid-cols-12 / lg:col-span-4 折行断点（1024px）严格一致。 */
export const DOC_OUTLINE_NARROW_MEDIA_QUERY = '(max-width: 1023px)';
/** 跳转后让标题顶部留在顶部栏下方的呼吸间距 */
export const OUTLINE_SCROLL_PADDING = 16;
/** 与阅读进度的 2px 容差一致，吸收平滑滚动落点的亚像素误差 */
export const OUTLINE_ACTIVE_TOLERANCE = 2;
/** 窄屏非全屏下 footer 高度尚未测量完成时的兜底高度 */
export const FLOATING_OUTLINE_DEFAULT_FOOTER_HEIGHT = 72;
/** 悬浮大纲与视口边缘 / 底部复习栏之间的呼吸间距 */
export const FLOATING_OUTLINE_EDGE_GAP = 16;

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

/** 决定大纲呈现形态：宽屏非全屏走右栏内嵌，全屏或窄屏走右下角悬浮，其余场景不渲染。 */
export function resolveOutlinePresentation({
  isHtml,
  effectiveMode,
  hasOutline,
  fullscreenActive,
  isNarrow,
}: {
  isHtml: boolean;
  effectiveMode: StudyMode;
  hasOutline: boolean;
  fullscreenActive: boolean;
  isNarrow: boolean;
}): OutlinePresentation {
  if (isHtml || effectiveMode !== 'read' || !hasOutline) return 'none';
  if (fullscreenActive || isNarrow) return 'floating';
  return 'sidebar';
}

/** 仅在大纲面板实际展开可见时为 true，用于按需挂载滚动与 resize 监听。 */
export function isOutlinePanelVisible({
  presentation,
  sidebarOpen,
  floatingOpen,
}: {
  presentation: OutlinePresentation;
  sidebarOpen: boolean;
  floatingOpen: boolean;
}): boolean {
  if (presentation === 'sidebar') return sidebarOpen;
  if (presentation === 'floating') return floatingOpen;
  return false;
}

/** 窄屏（无论是否全屏）悬浮大纲按临时浮层语义自动收起；宽屏全屏按常驻面板保留。 */
export function shouldAutoCloseFloatingOutline(isNarrow: boolean): boolean {
  return isNarrow;
}

/** Esc 优先级：悬浮大纲展开时优先收起大纲，其次才退出全屏。 */
export function resolveDocEscapeAction({
  presentation,
  floatingOpen,
  fullscreenActive,
}: {
  presentation: OutlinePresentation;
  floatingOpen: boolean;
  fullscreenActive: boolean;
}): DocEscapeAction {
  if (presentation === 'floating' && floatingOpen) {
    return 'close-floating-outline';
  }
  if (fullscreenActive) return 'exit-fullscreen';
  return 'none';
}

/** 计算当前章节判定的阈值（顶部遮挡栏高度 + 呼吸间距 + 容差）。 */
export function computeOutlineThreshold(
  topBarHeight: number,
  padding = OUTLINE_SCROLL_PADDING,
  tolerance = OUTLINE_ACTIVE_TOLERANCE
): number {
  return Math.max(0, topBarHeight) + padding + tolerance;
}

/** 计算标题相对滚动容器顶部的位置（window 滚动时 containerTop 为 0）。 */
export function computeOutlineRelativeTop({
  elementTop,
  containerTop = 0,
}: {
  elementTop: number;
  containerTop?: number;
}): number {
  return elementTop - containerTop;
}

/** 计算点击目录项后滚动容器应滚动到的目标 scrollTop。 */
export function computeOutlineScrollTarget({
  elementTop,
  containerTop = 0,
  currentScrollTop,
  topBarHeight,
  padding = OUTLINE_SCROLL_PADDING,
}: {
  elementTop: number;
  containerTop?: number;
  currentScrollTop: number;
  topBarHeight: number;
  padding?: number;
}): number {
  const relativeTop = computeOutlineRelativeTop({ elementTop, containerTop });
  const offset = Math.max(0, topBarHeight) + padding;
  return Math.max(0, relativeTop + currentScrollTop - offset);
}

/** 计算悬浮大纲容器距视口底部的像素偏移：全屏贴底，窄屏非全屏抬高至吸底复习栏上方。 */
export function computeFloatingOutlineBottomOffset({
  fullscreenActive,
  measuredFooterHeight,
  fallbackFooterHeight = FLOATING_OUTLINE_DEFAULT_FOOTER_HEIGHT,
  gap = FLOATING_OUTLINE_EDGE_GAP,
}: {
  fullscreenActive: boolean;
  measuredFooterHeight: number | null;
  fallbackFooterHeight?: number;
  gap?: number;
}): number {
  if (fullscreenActive) return gap;
  const footerHeight =
    measuredFooterHeight !== null && measuredFooterHeight > 0
      ? measuredFooterHeight
      : fallbackFooterHeight;
  return Math.ceil(footerHeight) + gap;
}