/**
 * 原文阅读滚动进度：按「标题锚点 + 节内偏移」记录，整篇百分比只作回退。
 *
 * 数据只写入浏览器 localStorage（设备本地），不进入 Git 跟踪的 .kb/ 侧车。
 * 本模块的纯函数与 DOM 无关，便于单测；localStorage 访问全部包在 try/catch 中。
 */

export interface HeadingSnapshot {
  /** 正文中 H2/H3 的 DOM 顺序 */
  index: number;
  /** 渲染后的标题纯文本 */
  text: string;
  /** 同名标题中的第几个（0 起） */
  occurrence: number;
  /** 渲染时注入的标题 id */
  slug: string;
  /** 标题顶部相对滚动内容起点的像素偏移 */
  top: number;
}

export interface ScrollSnapshot {
  headings: HeadingSnapshot[];
  scrollTop: number;
  viewportHeight: number;
  scrollHeight: number;
}

export interface ReadingProgress {
  headingSlug: string | null;
  headingText: string | null;
  headingOccurrence: number | null;
  headingIndex: number | null;
  /** 当前标题节内偏移 0..1 */
  offsetRatio: number;
  /** 整篇滚动进度 0..1 */
  docRatio: number;
  updatedAt: string;
}

export const MIN_RESTORE_DOC_RATIO = 0.02;
export const COMPLETED_DOC_RATIO = 0.98;
export const READING_PROGRESS_STORAGE_KEY = 'second-brain-reading-progress-v1';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function buildReadingProgress(
  snapshot: ScrollSnapshot,
  now: Date = new Date()
): ReadingProgress | null {
  const maxScroll = snapshot.scrollHeight - snapshot.viewportHeight;
  if (maxScroll <= 0) return null;

  const scrollTop = clamp(snapshot.scrollTop, 0, maxScroll);
  const docRatio = scrollTop / maxScroll;

  let currentPos = -1;
  for (let i = 0; i < snapshot.headings.length; i += 1) {
    if (snapshot.headings[i].top <= scrollTop + 2) currentPos = i;
  }
  const current = currentPos >= 0 ? snapshot.headings[currentPos] : null;

  if (!current) {
    return {
      headingSlug: null,
      headingText: null,
      headingOccurrence: null,
      headingIndex: null,
      offsetRatio: 0,
      docRatio,
      updatedAt: now.toISOString(),
    };
  }

  const next = snapshot.headings[currentPos + 1];
  const sectionEnd = next ? next.top : snapshot.scrollHeight;
  const span = Math.max(1, sectionEnd - current.top);
  const offsetRatio = clamp((scrollTop - current.top) / span, 0, 1);

  return {
    headingSlug: current.slug,
    headingText: current.text,
    headingOccurrence: current.occurrence,
    headingIndex: current.index,
    offsetRatio,
    docRatio,
    updatedAt: now.toISOString(),
  };
}

function matchHeading(
  progress: ReadingProgress,
  headings: HeadingSnapshot[]
): HeadingSnapshot | null {
  if (progress.headingSlug) {
    const bySlug = headings.find((heading) => heading.slug === progress.headingSlug);
    if (bySlug) return bySlug;
  }
  if (progress.headingText !== null) {
    const byText = headings.find(
      (heading) =>
        heading.text === progress.headingText &&
        heading.occurrence === progress.headingOccurrence
    );
    if (byText) return byText;
  }
  if (progress.headingIndex !== null) {
    return headings.find((heading) => heading.index === progress.headingIndex) ?? null;
  }
  return null;
}

/**
 * 返回恢复目标 scrollTop；文档不可滚动时返回 null。
 * 匹配链：标题 slug → 文本 + 同名序号 → 标题顺序 → 整篇百分比。
 */
export function computeRestoreScrollTop(
  progress: ReadingProgress,
  snapshot: ScrollSnapshot
): number | null {
  const maxScroll = snapshot.scrollHeight - snapshot.viewportHeight;
  if (maxScroll <= 0) return null;

  const target = matchHeading(progress, snapshot.headings);
  if (target) {
    const position = snapshot.headings.indexOf(target);
    const next = snapshot.headings[position + 1];
    const sectionEnd = next ? next.top : snapshot.scrollHeight;
    const span = Math.max(1, sectionEnd - target.top);
    return clamp(
      target.top + progress.offsetRatio * span,
      0,
      maxScroll
    );
  }

  return clamp(progress.docRatio * maxScroll, 0, maxScroll);
}

function isReadingProgress(value: unknown): value is ReadingProgress {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.docRatio === 'number' &&
    Number.isFinite(record.docRatio) &&
    typeof record.offsetRatio === 'number' &&
    Number.isFinite(record.offsetRatio)
  );
}

function loadAll(): Record<string, ReadingProgress> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(READING_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const result: Record<string, ReadingProgress> = {};
    for (const [docId, value] of Object.entries(parsed)) {
      if (isReadingProgress(value)) result[docId] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export function loadReadingProgress(docId: string): ReadingProgress | null {
  return loadAll()[docId] ?? null;
}

export function clearReadingProgress(docId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const all = loadAll();
    if (!(docId in all)) return;
    delete all[docId];
    window.localStorage.setItem(READING_PROGRESS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // localStorage 不可用时静默降级
  }
}

export function saveReadingProgress(docId: string, progress: ReadingProgress): void {
  if (typeof window === 'undefined') return;
  try {
    if (progress.docRatio >= COMPLETED_DOC_RATIO) {
      clearReadingProgress(docId);
      return;
    }
    const all = loadAll();
    all[docId] = progress;
    window.localStorage.setItem(READING_PROGRESS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // localStorage 不可用时静默降级
  }
}