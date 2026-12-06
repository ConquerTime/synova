/**
 * 全屏阅读原文：会话级开关偏好存储与生效判定。
 *
 * 全屏是临时专注态：sessionStorage 会话内粘性（站内切文档与刷新保持，
 * 关标签页消失），不写 .kb/，也不用 localStorage。
 */
import type { StudyMode } from './types';

export const DOC_FULLSCREEN_STORAGE_KEY = 'second-brain-doc-fullscreen-v1';

/** 全屏只在原文阅读模式生效；盲讲/挖空等学习模式强制互斥。 */
export function isDocFullscreenActive(
  sessionFullscreen: boolean,
  mode: StudyMode
): boolean {
  return sessionFullscreen && mode === 'read';
}

export function loadDocFullscreen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(DOC_FULLSCREEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function persistDocFullscreen(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DOC_FULLSCREEN_STORAGE_KEY, String(active));
  } catch {
    // sessionStorage 不可用时静默降级为临时态
  }
}