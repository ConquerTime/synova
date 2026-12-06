export const NAV_COLLAPSED_STORAGE_KEY = 'second-brain-nav-collapsed-v1';

export const NAV_COLLAPSED_STORED_VALUE = '1';

export const NAV_EXPANDED_STORED_VALUE = '0';

export const NAV_RAIL_DESKTOP_MIN_WIDTH = 768;

export interface NavCollapsedReadStorage {
  getItem(key: string): string | null;
}

export interface NavCollapsedWriteStorage {
  setItem(key: string, value: string): void;
}

export interface NavRailShortcutInput {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  targetTagName?: string | null;
  targetIsContentEditable?: boolean | null;
  viewportWidth: number;
}

const FOCUS_FILTERED_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Only the exact collapsed stored value means collapsed. */
export function parseNavCollapsed(raw: string | null | undefined): boolean {
  return raw === NAV_COLLAPSED_STORED_VALUE;
}

/**
 * Build the parser-blocking inline script that marks <html> before first paint.
 * The storage key and stored values come from the same constants parseNavCollapsed uses.
 */
export function buildNavCollapsedBootstrapScript(): string {
  const storageKey = JSON.stringify(NAV_COLLAPSED_STORAGE_KEY);
  const collapsed = JSON.stringify(NAV_COLLAPSED_STORED_VALUE);
  const expanded = JSON.stringify(NAV_EXPANDED_STORED_VALUE);
  return `(function(){try{document.documentElement.dataset.navCollapsed=window.localStorage.getItem(${storageKey})===${collapsed}?${collapsed}:${expanded};}catch(error){document.documentElement.dataset.navCollapsed=${expanded};}})();`;
}

/** Read persisted collapse state; a missing, broken, or inaccessible store means expanded. */
export function readNavCollapsed(
  storage: NavCollapsedReadStorage | null | undefined
): boolean {
  try {
    return parseNavCollapsed(storage?.getItem(NAV_COLLAPSED_STORAGE_KEY) ?? null);
  } catch {
    return false;
  }
}

/** Persist collapse state; storage failures are swallowed and never block rendering. */
export function persistNavCollapsed(
  storage: NavCollapsedWriteStorage | null | undefined,
  collapsed: boolean
): void {
  try {
    storage?.setItem(
      NAV_COLLAPSED_STORAGE_KEY,
      collapsed ? NAV_COLLAPSED_STORED_VALUE : NAV_EXPANDED_STORED_VALUE
    );
  } catch {
    // Storage unavailable: keep the UI responsive and fall back to expanded.
  }
}

/**
 * Decide whether a keydown should toggle the desktop navigation rail.
 * Matches Cmd/Ctrl+B without Alt/Shift, outside text-entry targets, at md+ width.
 */
export function shouldToggleNavRail(input: NavRailShortcutInput): boolean {
  if (!input.metaKey && !input.ctrlKey) {
    return false;
  }
  if (input.altKey || input.shiftKey) {
    return false;
  }
  if (input.repeat) {
    return false;
  }
  if (input.key.toLowerCase() !== 'b') {
    return false;
  }
  if (input.viewportWidth < NAV_RAIL_DESKTOP_MIN_WIDTH) {
    return false;
  }
  if (input.targetIsContentEditable) {
    return false;
  }
  const tagName = input.targetTagName?.toUpperCase();
  if (tagName && FOCUS_FILTERED_TAGS.has(tagName)) {
    return false;
  }
  return true;
}