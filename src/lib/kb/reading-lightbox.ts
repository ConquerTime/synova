/**
 * 原文阅读图片 / Mermaid 放大弹窗的纯状态规则。
 *
 * React 组件只负责把点击事件和手势换算成这里的调用，不重复实现打开载荷、
 * 图注、链接分类、缩放夹紧和 Escape 优先级。
 */
import { resolveClientRelativeDocId } from './markdown-link';

export const MIN_LIGHTBOX_ZOOM = 1;
export const MAX_LIGHTBOX_ZOOM = 4;

export type LightboxSource =
  | {
      kind: 'image';
      /** 正文已经解析好的图片地址（/api/kb-asset、外链或 data URI）。 */
      src: string;
      alt?: string | null;
      title?: string | null;
      linkHref?: string | null;
    }
  | {
      kind: 'mermaid';
      /** 页面上已经绘制完成的 SVG 字符串，弹窗不重新调用 Mermaid。 */
      svg: string;
      alt?: string | null;
      title?: string | null;
      linkHref?: string | null;
    };

export type LightboxLink =
  | { kind: 'external'; href: string }
  | { kind: 'internal'; docId: string };

export interface LightboxSession {
  source: LightboxSource;
  caption: string | null;
  link: LightboxLink | null;
  zoom: number;
  pan: { x: number; y: number };
}

export interface LightboxOpenContext {
  currentRelPath: string;
  existingDocIds: ReadonlySet<string>;
}

function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed ? trimmed : null;
}

export function clampLightboxZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_LIGHTBOX_ZOOM;
  return Math.min(MAX_LIGHTBOX_ZOOM, Math.max(MIN_LIGHTBOX_ZOOM, zoom));
}

/**
 * 图片四周的链接：http(s) 视为外链；能用正文同一套相对地址解析到现有文档的
 * 视为站内链接；其余（锚点、未知文档、mailto 等）不提供“打开链接”。
 */
export function classifyLightboxLink(
  rawHref: string | null | undefined,
  currentRelPath: string,
  existingDocIds: ReadonlySet<string>
): LightboxLink | null {
  const href = rawHref?.trim() ?? '';
  if (!href) return null;
  if (/^https?:\/\//i.test(href)) return { kind: 'external', href };
  const docId = resolveClientRelativeDocId(currentRelPath, href);
  if (docId && existingDocIds.has(docId)) return { kind: 'internal', docId };
  return null;
}

/**
 * 生成一次放大会话；渲染中（空 SVG）和失败兜底（没有 SVG 字符串）拒绝打开。
 */
export function openLightbox(
  source: LightboxSource,
  context: LightboxOpenContext
): LightboxSession | null {
  const address =
    source.kind === 'image' ? source.src.trim() : source.svg.trim();
  if (!address) return null;
  const normalizedSource: LightboxSource =
    source.kind === 'image'
      ? { ...source, src: address }
      : { ...source, svg: address };

  return {
    source: normalizedSource,
    caption: trimmedOrNull(source.alt) ?? trimmedOrNull(source.title),
    link: classifyLightboxLink(
      source.linkHref,
      context.currentRelPath,
      context.existingDocIds
    ),
    zoom: MIN_LIGHTBOX_ZOOM,
    pan: { x: 0, y: 0 },
  };
}

/** 按钮、滚轮和捏合都把增量折进同一处夹紧。 */
export function zoomLightbox(session: LightboxSession, delta: number): LightboxSession {
  return { ...session, zoom: clampLightboxZoom(session.zoom + delta) };
}

/** 捏合等按绝对倍率缩放的手势走这里，同样夹紧。 */
export function setLightboxZoom(
  session: LightboxSession,
  zoom: number
): LightboxSession {
  return { ...session, zoom: clampLightboxZoom(zoom) };
}

/** 拖动只改偏移，不碰缩放。 */
export function panLightbox(
  session: LightboxSession,
  dx: number,
  dy: number
): LightboxSession {
  return { ...session, pan: { x: session.pan.x + dx, y: session.pan.y + dy } };
}

/** 重置按钮：回到贴合视口，并清空平移。 */
export function resetLightboxView(session: LightboxSession): LightboxSession {
  return { ...session, zoom: MIN_LIGHTBOX_ZOOM, pan: { x: 0, y: 0 } };
}

/** 双击图片等同重置。 */
export function handleLightboxDoubleClick(session: LightboxSession): LightboxSession {
  return resetLightboxView(session);
}

/**
 * Escape 的纯优先级：会话打开时由弹窗消费，不把关闭信号传给全屏阅读；
 * 会话关闭时交回给原来的全屏 Escape 行为。
 */
export function resolveLightboxEscape(
  session: LightboxSession | null
): 'close-lightbox' | 'pass-through' {
  return session ? 'close-lightbox' : 'pass-through';
}