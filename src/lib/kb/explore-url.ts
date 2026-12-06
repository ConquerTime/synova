export type ExploreView = 'galaxy' | 'graph' | 'matrix' | 'tree';

export const EXPLORE_VIEWS: readonly ExploreView[] = [
  'galaxy',
  'graph',
  'matrix',
  'tree',
];

export interface ExploreUrlPatch {
  view?: ExploreView;
  docId?: string | null;
  focusId?: string | null;
}

export function isExploreView(raw: string | null | undefined): raw is ExploreView {
  return raw !== null && raw !== undefined && (EXPLORE_VIEWS as readonly string[]).includes(raw);
}

export function parseExploreView(raw: string | null | undefined): ExploreView {
  return isExploreView(raw) ? raw : 'tree';
}

export function parseExploreDocId(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\.md$/i, '');
}

export function buildExploreHref(
  current: { toString(): string },
  patch: ExploreUrlPatch
): string {
  const next = new URLSearchParams(current.toString());

  if (patch.view) {
    next.set('view', patch.view);
  }

  if (patch.docId !== undefined) {
    if (patch.docId) next.set('doc', patch.docId);
    else next.delete('doc');
  }

  if (patch.focusId !== undefined) {
    if (patch.focusId) next.set('focus', patch.focusId);
    else next.delete('focus');
  }

  const query = next.toString();
  return query ? `/explore?${query}` : '/explore';
}