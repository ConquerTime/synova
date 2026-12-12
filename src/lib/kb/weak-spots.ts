import { palaceRoomWeakSpotKey } from '../../../cli/src/lib/palace/schema.js';
import type {
  DriftedWeakSpotItem,
  HeadingGroup,
  KbDocDetail,
  MermaidBlock,
  PalaceBlock,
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
  return groups.find((group) => group.key === record.key) ?? null;
}

function fallbackHeadingGroup(
  record: WeakSpotRecord,
  groups: HeadingGroup[],
  claimed: ReadonlySet<string>
): HeadingGroup | null {
  const candidates = groups.filter(
    (group) => group.heading === record.titleSnapshot
  );
  if (candidates.length !== 1) return null;
  return claimed.has(candidates[0].key) ? null : candidates[0];
}

function exactMermaidBlock(
  record: WeakSpotRecord,
  blocks: MermaidBlock[]
): MermaidBlock | null {
  return blocks.find((block) => block.weakSpotKey === record.key) ?? null;
}

/** Tier A：精确 key 且内容指纹一致。 */
function exactMermaidBlockWithFingerprint(
  record: WeakSpotRecord,
  blocks: MermaidBlock[]
): MermaidBlock | null {
  if (!record.fingerprint) return null;
  const exact = exactMermaidBlock(record, blocks);
  if (!exact) return null;
  return exact.fingerprint === record.fingerprint ? exact : null;
}

/** Tier B：旧内容指纹在文档中唯一存在（插入/删除更早图导致 localIndex 平移）。 */
function uniqueMermaidBlockByFingerprint(
  record: WeakSpotRecord,
  blocks: MermaidBlock[]
): MermaidBlock | null {
  if (!record.fingerprint) return null;
  const matches = blocks.filter(
    (block) => block.fingerprint === record.fingerprint
  );
  return matches.length === 1 ? matches[0] : null;
}

function toHeadingMatch(
  record: WeakSpotRecord,
  group: HeadingGroup
): MatchedWeakSpot {
  return {
    key: record.key,
    currentKey: group.key,
    kind: 'h2',
    anchorId: group.anchorId,
    title: group.heading,
    titleSnapshot: record.titleSnapshot,
    stuckCount: record.stuckCount,
    markedAt: record.markedAt,
    lastTestedAt: record.lastTestedAt,
  };
}

function toMermaidMatch(
  record: WeakSpotRecord,
  block: MermaidBlock
): MatchedWeakSpot {
  return {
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
  };
}

/**
 * Reconciles stored active weak spots against the document's current structure:
 * exact key → unique title snapshot (h2) / content fingerprint (mermaid) → drifted.
 *
 * 分级匹配避免多个旧记录绑定到同一目标，并让内容指纹优先于裸 exact key：
 * H2 exact → Mermaid key+指纹 → Mermaid 唯一指纹 → Mermaid 裸 exact → H2 唯一标题快照。
 * 仍失配的条目进入 drifted，不会静默覆盖。
 */
export function reconcileWeakSpots(
  groups: HeadingGroup[],
  blocks: MermaidBlock[],
  weakSpots: WeakSpotMap
): ReconcileResult {
  const matched: MatchedWeakSpot[] = [];
  const drifted: DriftedWeakSpot[] = [];
  if (!weakSpots) return { matched, drifted };

  const records = Object.values(weakSpots).filter(
    (record) =>
      record.status === 'active' &&
      (record.kind === 'h2' || record.kind === 'mermaid')
  );
  const matchedByKey = new Map<string, MatchedWeakSpot>();
  const claimed = new Set<string>();

  const assign = (record: WeakSpotRecord, match: MatchedWeakSpot) => {
    matchedByKey.set(record.key, match);
    claimed.add(match.currentKey);
  };

  // Tier 1: H2 exact key；Mermaid 精确 key 且内容指纹一致。
  for (const record of records) {
    if (record.kind === 'h2') {
      const group = matchHeadingGroup(record, groups);
      if (group && !claimed.has(group.key)) {
        assign(record, toHeadingMatch(record, group));
      }
      continue;
    }
    const block = exactMermaidBlockWithFingerprint(record, blocks);
    if (block && !claimed.has(block.weakSpotKey)) {
      assign(record, toMermaidMatch(record, block));
    }
  }

  // Tier 2: Mermaid 旧指纹在文档中唯一存在——先于裸精确 key 分配，
  // 避免已删除图留下的旧记录抢走平移到同一 localIndex 的存活图。
  for (const record of records) {
    if (record.kind !== 'mermaid' || matchedByKey.has(record.key)) continue;
    const block = uniqueMermaidBlockByFingerprint(record, blocks);
    if (block && !claimed.has(block.weakSpotKey)) {
      assign(record, toMermaidMatch(record, block));
    }
  }

  // Tier 3: Mermaid 裸精确 key（无指纹或旧指纹已不存在时的原位编辑）。
  for (const record of records) {
    if (record.kind !== 'mermaid' || matchedByKey.has(record.key)) continue;
    const block = exactMermaidBlock(record, blocks);
    if (block && !claimed.has(block.weakSpotKey)) {
      assign(record, toMermaidMatch(record, block));
    }
  }

  // Tier 4: H2 唯一标题快照回退。
  for (const record of records) {
    if (record.kind !== 'h2' || matchedByKey.has(record.key)) continue;
    const group = fallbackHeadingGroup(record, groups, claimed);
    if (group) assign(record, toHeadingMatch(record, group));
  }

  for (const record of records) {
    const match = matchedByKey.get(record.key);
    if (match) {
      matched.push(match);
      continue;
    }
    drifted.push({
      key: record.key,
      kind: record.kind,
      titleSnapshot: record.titleSnapshot,
      stuckCount: record.stuckCount,
      markedAt: record.markedAt,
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

/**
 * 对账宫殿房间弱点：键由 `palace:<palaceId>:<roomId>` 唯一决定，
 * 因此房间改名或改要点只要 id 不变就仍然命中；不再存在的房间进入 drift。
 */
export function reconcilePalaceWeakSpots(
  blocks: readonly PalaceBlock[],
  weakSpots: WeakSpotMap
): ReconcileResult {
  const matched: MatchedWeakSpot[] = [];
  const drifted: DriftedWeakSpot[] = [];
  if (!weakSpots) return { matched, drifted };

  const roomsByKey = new Map<
    string,
    { palaceId: string; locusName: string; techTitle: string }
  >();
  for (const block of blocks) {
    if (!block.palace) continue;
    for (const room of block.palace.rooms) {
      const key = palaceRoomWeakSpotKey(block.palace.id, room.id);
      if (!roomsByKey.has(key)) {
        roomsByKey.set(key, {
          palaceId: block.palace.id,
          locusName: room.locusName,
          techTitle: room.techTitle,
        });
      }
    }
  }

  for (const record of Object.values(weakSpots)) {
    if (record.kind !== 'palace-room' || record.status !== 'active') continue;
    const room = roomsByKey.get(record.key);
    if (!room) {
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
      currentKey: record.key,
      kind: 'palace-room',
      anchorId: record.key,
      title: `${room.locusName} · ${room.techTitle}`,
      titleSnapshot: record.titleSnapshot,
      fingerprint: record.fingerprint,
      stuckCount: record.stuckCount,
      markedAt: record.markedAt,
      lastTestedAt: record.lastTestedAt,
    });
  }

  return { matched, drifted };
}

/**
 * 按 UI key 查找对账后的弱点：优先当前文档结构 key（currentKey），
 * 也接受存储 key（回退匹配后二者可能不同）。未命中返回 null。
 */
export function findMatchedWeakSpot(
  matches: readonly MatchedWeakSpot[],
  key: string
): MatchedWeakSpot | null {
  return (
    matches.find((item) => item.currentKey === key || item.key === key) ?? null
  );
}

export interface WeakSpotFocusInput {
  headingGroups: HeadingGroup[];
  mermaidBlocks: MermaidBlock[];
  /** reconcileWeakSpots 对账出的活跃弱点。 */
  matches: MatchedWeakSpot[];
  /** 外部定向聚焦 key（如 /review 抽屉传入）；优先于自动聚焦。 */
  providedKeys?: string[];
  /** 用户手动进入/退出聚焦的覆盖值；null 表示按默认规则。 */
  override: boolean | null;
  /** 用户在聚焦态下勾选的 key 子集；null 表示用默认集合。 */
  selected: string[] | null;
}

export interface WeakSpotFocusState {
  focusMode: boolean;
  /** 过滤掉不在当前文档结构中的 key 后的有效聚焦集合。 */
  effectiveFocusKeys: string[];
  /** 映射回存储 key 的聚焦集合，touch/resolve 等写操作必须使用它。 */
  storedFocusKeys: string[];
  /** 本次请求应携带的聚焦 key；非聚焦或无有效 key 时为 undefined。 */
  requestFocusKeys: string[] | undefined;
}

/**
 * 弱点聚焦态推导：provided 优先于自动聚焦，override 优先于默认开关，
 * 所有 key 必须存在于当前文档结构（H2 分组或 Mermaid 图块）才有效。
 */
export function resolveWeakSpotFocus(input: WeakSpotFocusInput): WeakSpotFocusState {
  const { headingGroups, mermaidBlocks, matches, providedKeys, override, selected } = input;
  const providedFocusKeys = (providedKeys ?? []).filter(Boolean);
  const validFocusKeys = new Set([
    ...headingGroups.map((group) => group.key),
    ...mermaidBlocks.map((block) => block.weakSpotKey),
  ]);
  const autoFocusKeys = matches.map((match) => match.currentKey);
  const defaultFocusKeys = (
    providedFocusKeys.length > 0 ? providedFocusKeys : autoFocusKeys
  ).filter((key) => validFocusKeys.has(key));
  const effectiveFocusKeys = (selected ?? defaultFocusKeys).filter((key) =>
    validFocusKeys.has(key)
  );
  const focusMode =
    override ?? (providedFocusKeys.length > 0 || matches.length > 0);
  return {
    focusMode,
    effectiveFocusKeys,
    storedFocusKeys: resolveStoredWeakSpotKeys(matches, effectiveFocusKeys),
    requestFocusKeys:
      focusMode && effectiveFocusKeys.length > 0 ? effectiveFocusKeys : undefined,
  };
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
  'id' | 'kind' | 'headingGroups' | 'mermaidBlocks' | 'palaceBlocks'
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
    const palaceResult = reconcilePalaceWeakSpots(doc.palaceBlocks, weakSpots);
    if (result.matched.length > 0 || palaceResult.matched.length > 0) {
      docIds.add(doc.id);
    }
    for (const match of result.matched) {
      spots.push({ docId: doc.id, ...match });
    }
    for (const match of palaceResult.matched) {
      spots.push({ docId: doc.id, ...match });
    }
    for (const drift of result.drifted) {
      drifted.push({ docId: doc.id, ...drift });
    }
    for (const drift of palaceResult.drifted) {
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