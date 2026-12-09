/**
 * 阅读页界面决策：正文行宽、大纲/全屏控件落点、右栏收起控件形态。
 *
 * 顶栏只保留阅读/学习入口；「大纲」「全屏阅读」「收起」各自跟着它们控制的
 * 右栏卡片走。这一份纯函数统一裁决，组件只按结果渲染，不在 JSX 里重复判断。
 */

import type { StudyMode } from './types';

/** 正文行宽：右栏展开时保留 74ch 可读行宽，收起或全屏时吃满文章宽度。 */
export type DocProseMeasure = 'measure' | 'full';
/** 大纲控件落点：右栏卡片顶部；HTML、非原文模式或全屏时不出现。 */
export type DocOutlineControl = 'card' | 'none';
/** 全屏阅读控件落点：右栏卡片顶部；非原文模式或全屏时不出现。 */
export type DocFullscreenControl = 'card' | 'none';
/** 收起控件形态：卡片顶部、收起后固定在阅读区右上留白的展开图标，或全屏时不出现。 */
export type DocPanelToggle = 'card' | 'floating' | 'hidden';

export interface DocReaderChrome {
  proseMeasure: DocProseMeasure;
  outlineControl: DocOutlineControl;
  fullscreenControl: DocFullscreenControl;
  panelToggle: DocPanelToggle;
}

/**
 * 旧缓存文档可能缺少可选字段：缺失或 undefined 一律按默认阅读态处理
 * （原文模式、非 HTML、右栏展开），保证仍能裁决出一份可渲染的 chrome。
 */
export function resolveDocReaderChrome(input: {
  mode?: StudyMode | null;
  isHtml?: boolean | null;
  fullscreen?: boolean | null;
  rightPanelOpen?: boolean | null;
}): DocReaderChrome {
  const mode = input.mode ?? 'read';
  const isHtml = input.isHtml === true;
  const fullscreen = input.fullscreen === true;
  const rightPanelOpen = input.rightPanelOpen !== false;

  if (fullscreen) {
    return {
      proseMeasure: 'full',
      outlineControl: 'none',
      fullscreenControl: 'none',
      panelToggle: 'hidden',
    };
  }

  if (!rightPanelOpen) {
    return {
      proseMeasure: 'full',
      outlineControl: 'none',
      fullscreenControl: 'none',
      panelToggle: 'floating',
    };
  }

  return {
    proseMeasure: 'measure',
    outlineControl: isHtml || mode !== 'read' ? 'none' : 'card',
    fullscreenControl: mode === 'read' ? 'card' : 'none',
    panelToggle: 'card',
  };
}
