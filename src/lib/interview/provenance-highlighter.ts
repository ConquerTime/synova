/**
 * A/B/C/D 口径匹配。运行时 catalog 由 KB 的 Interview profile 提供；
 * 公开代码不内置任何示例或真实项目数据。
 */

import type { ProjectSlug, ProvenanceEntry } from './types';

/**
 * 运行时不再内置任何真实或示例口径数据；catalog 由 KB 的 Interview profile 提供。
 * 空 catalog 是合法的“未配置”状态。
 */
let activeCatalog: ProvenanceEntry[] = [];
let activeCatalogVersion = 0;
const catalogListeners = new Set<() => void>();

/** UI 侧在 corpus 加载后注入当前 KB profile 的 catalog。 */
export function setProvenanceCatalog(catalog: ProvenanceEntry[]): void {
  activeCatalog = catalog;
  activeCatalogVersion += 1;
  for (const listener of catalogListeners) listener();
}

export function subscribeProvenanceCatalog(listener: () => void): () => void {
  catalogListeners.add(listener);
  return () => {
    catalogListeners.delete(listener);
  };
}

export function getProvenanceCatalogVersion(): number {
  return activeCatalogVersion;
}

export interface ProvenanceMatch {
  start: number;
  end: number;
  text: string;
  entry: ProvenanceEntry;
}

/**
 * Finds non-overlapping A/B/C/D provenance matches in text, preferring project-specific
 * rules first and longest pattern match on ties.
 */
export function findProvenanceMatches(
  text: string,
  projectSlug: ProjectSlug = 'global',
  catalog: ProvenanceEntry[] = activeCatalog
): ProvenanceMatch[] {
  if (!text || catalog.length === 0) return [];
  const candidates = catalog
    .filter(
      (item) =>
        projectSlug === 'global' ||
        item.projectSlug === projectSlug ||
        item.projectSlug === 'global'
    )
    .sort((a, b) => {
      const aExact = a.projectSlug === projectSlug ? 1 : 0;
      const bExact = b.projectSlug === projectSlug ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.pattern.length - a.pattern.length;
    });

  const occupied: Array<{ start: number; end: number }> = [];
  const matches: ProvenanceMatch[] = [];

  for (const entry of candidates) {
    let searchFrom = 0;
    while (searchFrom < text.length) {
      const idx = text.indexOf(entry.pattern, searchFrom);
      if (idx === -1) break;
      const start = idx;
      const end = idx + entry.pattern.length;
      const overlaps = occupied.some((r) => !(end <= r.start || start >= r.end));
      if (!overlaps) {
        occupied.push({ start, end });
        matches.push({ start, end, text: entry.pattern, entry });
      }
      searchFrom = end;
    }
  }

  return matches.sort((a, b) => a.start - b.start);
}
