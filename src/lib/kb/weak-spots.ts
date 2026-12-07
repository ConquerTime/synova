import type {
  DriftedWeakSpotItem,
  HeadingGroup,
  KbDocDetail,
  MermaidBlock,
  WeakSpotRecord,
  WeakSpotSummary,
  WeakSpotSummaryItem,
} from './types';

export interface MatchedWeakSpot {
  /** 存储中的 key，API 消红/清理以它为准。 */
  key: string;
  /** 当前文档结构中的稳定 key（回退匹配后可能不同于存储 key）。 */
  currentKey: string;
  kind: WeakSpotRecord['kind'];
  anchorId: string;
  title: string;
  titleSnapshot: string;
  fingerprint?: string;
  stuckCount: number;
  markedAt: string;
  lastTestedAt?: string;
}

export interface DriftedWeakSpot {
  key: string;
  kind: WeakSpotRecord['kind'];
  titleSnapshot: string;
  stuckCount: number;
  markedAt: string;
}

export interface ReconcileResult {
  matched: MatchedWeakSpot[];
  drifted: DriftedWeakSpot[];
}

type WeakSpotMap = Record<string, WeakSpotRecord> | undefined;

function matchHeadingGroup(
  record: WeakSpotRecord,
  groups: HeadingGroup[]
): HeadingGroup | null {
  const exact = groups.find((group) => group.key === record.key);
  if (exact) return exact;

  const candidates = groups.filter(
    (group) => group.heading === record.titleSnapshot
  );
  return candidates.length === 1 ? candidates[0] : null;
}

function matchMermaidBlock(
  record: WeakSpotRecord,
  blocks: MermaidBlock[]
): MermaidBlock | null {
  const exact = blocks.find((block) => block.weakSpotKey === record.key);
  if (exact) return exact;

  if (!record.fingerprint) return null;
  const candidates = blocks.filter(
    (block) => block.fingerprint === record.fingerprint
  );
  return candidates.length === 1 ? candidates[0] : null;
}

/**
 * Reconciles stored active weak spots against the document's current structure:
 * exact key → unique title snapshot (h2) / content fingerprint (mermaid) → drifted.
 */
export function reconcileWeakSpots(
  groups: HeadingGroup[],
  blocks: MermaidBlock[],
  weakSpots: WeakSpotMap
): ReconcileResult {
  const matched: MatchedWeakSpot[] = [];
  const drifted: DriftedWeakSpot[] = [];
  if (!weakSpots) return { matched, drifted };

  for (const record of Object.values(weakSpots)) {
    if (record.status !== 'active') continue;

    if (record.kind === 'h2') {
      const group = matchHeadingGroup(record, groups);
      if (!group) {
        drifted.push({
          key: record.key,
          kind: record.kind,
          titleSnapshot: record.titleSnapshot,
          stuckCount: record.stuckCount,
          markedAt: record.markedAt,
        });
        continue;
      }
      matched.push({
        key: record.key,
        currentKey: group.key,
        kind: 'h2',
        anchorId: group.anchorId,
        title: group.heading,
        titleSnapshot: record.titleSnapshot,
        stuckCount: record.stuckCount,
        markedAt: record.markedAt,
        lastTestedAt: record.lastTestedAt,
      });
      continue;
    }

    const block = matchMermaidBlock(record, blocks);
    if (!block) {
      drifted.push({
        key: record.key,
        kind: record.kind,
        titleSnapshot: record.titleSnapshot,
        stuckCount: record.stuckCount,
        markedAt: record.markedAt,
      });
      continue;
    }
    matched.push({
      key: record.key,
      currentKey: block.weakSpotKey,
      kind: 'mermaid',
      anchorId: block.parentH2AnchorId,
      title: block.heading,
      titleSnapshot: record.titleSnapshot,
      fingerprint: block.fingerprint,
      stuckCount: record.stuckCount,
      markedAt: record.markedAt,
      lastTestedAt: record.lastTestedAt,
    });
  }

  return { matched, drifted };
}

/** 只对账标题类弱点，供大纲盲讲过滤与红点使用。 */
export function reconcileHeadingWeakSpots(
  groups: HeadingGroup[],
  weakSpots: WeakSpotMap
): ReconcileResult {
  const scoped = weakSpots
    ? Object.fromEntries(
        Object.entries(weakSpots).filter(([, record]) => record.kind === 'h2')
      )
    : undefined;
  return reconcileWeakSpots(groups, [], scoped);
}

/** 只对账 Mermaid 图块弱点，供图表盲讲过滤使用。 */
export function reconcileMermaidWeakSpots(
  blocks: MermaidBlock[],
  weakSpots: WeakSpotMap
): ReconcileResult {
  const scoped = weakSpots
    ? Object.fromEntries(
        Object.entries(weakSpots).filter(
          ([, record]) => record.kind === 'mermaid'
        )
      )
    : undefined;
  return reconcileWeakSpots([], blocks, scoped);
}

export function hasActiveWeakSpots(weakSpots: WeakSpotMap): boolean {
  if (!weakSpots) return false;
  return Object.values(weakSpots).some((record) => record.status === 'active');
}

/**
 * 将 UI 面向当前文档结构的 key（回退匹配后的 currentKey）映射回存储 key。
 * touch/resolve 等写操作必须使用存储 key，避免改名回退后写错条目。
 */
export function resolveStoredWeakSpotKeys(
  matches: MatchedWeakSpot[],
  keys: string[]
): string[] {
  const storedByKey = new Map<string, string>();
  for (const match of matches) {
    storedByKey.set(match.currentKey, match.key);
    storedByKey.set(match.key, match.key);
  }

  const result: string[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    const stored = storedByKey.get(key) ?? key;
    if (seen.has(stored)) continue;
    seen.add(stored);
    result.push(stored);
  }
  return result;
}

type WeakSpotDocLike = Pick<
  KbDocDetail,
  'id' | 'kind' | 'headingGroups' | 'mermaidBlocks'
>;

/**
 * Derives the light-weight corpus summary served by `GET /api/kb`:
 * matched active spots plus drift counts, without N+1 document requests.
 */
export function buildWeakSpotSummary(
  docs: WeakSpotDocLike[],
  reviewDocs: Record<string, { weakSpots?: Record<string, WeakSpotRecord> } | undefined>
): WeakSpotSummary {
  const spots: WeakSpotSummaryItem[] = [];
  const drifted: DriftedWeakSpotItem[] = [];
  const docIds = new Set<string>();

  for (const doc of docs) {
    if (doc.kind !== 'md') continue;
    const weakSpots = reviewDocs[doc.id]?.weakSpots;
    if (!weakSpots) continue;
    const result = reconcileWeakSpots(
      doc.headingGroups,
      doc.mermaidBlocks,
      weakSpots
    );
    if (result.matched.length > 0) {
      docIds.add(doc.id);
    }
    for (const match of result.matched) {
      spots.push({ docId: doc.id, ...match });
    }
    for (const drift of result.drifted) {
      drifted.push({ docId: doc.id, ...drift });
    }
  }

  return {
    activeCount: spots.length,
    docCount: docIds.size,
    driftedCount: drifted.length,
    spots,
    drifted,
  };
}