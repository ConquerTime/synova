/**
 * 阅读页右栏：显隐决策与持久化。
 *
 * 右栏显隐是阅读偏好：非宫殿模式的手动收起/展开写入 localStorage；
 * 宫殿模式是沉浸态——进入即收起、殿内操作只改会话态，离开时还原进入前的持久化状态。
 */

import type { StudyMode } from './types';

export const DOC_RIGHT_PANEL_STORAGE_KEY = 'second-brain-doc-right-open-v1';

/** 只认显式的 'false'；键缺失、非法值或读取失败都回退为展开。 */
export function normalizeRightPanelOpen(
  stored: string | null | undefined
): boolean {
  return stored !== 'false';
}

export function loadRightPanelOpen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return normalizeRightPanelOpen(
      window.localStorage.getItem(DOC_RIGHT_PANEL_STORAGE_KEY)
    );
  } catch {
    return true;
  }
}

export function persistRightPanelOpen(open: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOC_RIGHT_PANEL_STORAGE_KEY, String(open));
  } catch {
    // localStorage 不可用时静默降级
  }
}

/** 初始显隐：宫殿深链/刷新初始收起，其它模式取持久化值（默认展开）。 */
export function resolveInitialRightPanelOpen({
  mode,
  persistedOpen,
}: {
  mode: StudyMode;
  persistedOpen: boolean;
}): boolean {
  return mode === 'palace' ? false : persistedOpen;
}

/**
 * 模式切换引发的显隐决策：
 * 进入宫殿强制收起；离开宫殿还原进入前的持久化状态；其它切换不变（返回 null）。
 */
export function resolveRightPanelModeChange({
  prevMode,
  nextMode,
  persistedOpen,
}: {
  prevMode: StudyMode;
  nextMode: StudyMode;
  persistedOpen: boolean;
}): { open: boolean } | null {
  if (prevMode === nextMode) return null;
  if (nextMode === 'palace') return { open: false };
  if (prevMode === 'palace') return { open: persistedOpen };
  return null;
}

/** 手动收起/展开：宫殿内只改会话态，不写持久化。 */
export function resolveRightPanelToggle({
  mode,
  nextOpen,
}: {
  mode: StudyMode;
  nextOpen: boolean;
}): { open: boolean; persist: boolean } {
  return { open: nextOpen, persist: mode !== 'palace' };
}
