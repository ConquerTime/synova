import { palaceRoomWeakSpotKey } from '../../../cli/src/lib/palace/schema.js';
import { docHref } from './ui-meta';
import { parsePalaceView } from './palace';
import { buildStudyHref } from './study-mode';
import type {
  DocLearningStatus,
  DocPalaceEntry,
  PalaceBrief,
  PalaceRoom,
  PalaceView,
  WeakSpotRecord,
} from './types';

/**
 * 领域总宫殿与大厅的纯视图规则。
 *
 * 房间徽标、能否钻入、领域合计、面包屑地址都在这里先算好；
 * 组件只渲染结果，测试也断言同一套结果，不检查 SVG。
 */

export const PALACE_ROOM_STATUS_LABELS: Record<DocLearningStatus, string> = {
  not_started: '未学',
  in_progress: '在学',
  learned: '已学',
  archived: '跳过',
};

export interface PalaceTargetState {
  learning: DocLearningStatus;
  due: boolean;
  activeWeakCount: number;
  hasPalace: boolean;
}

export type PalaceTargetStates = Record<string, PalaceTargetState | undefined>;

export interface BuildPalaceTargetStatesInput {
  docs?: ReadonlyArray<{ id: string }> | null;
  entries?: ReadonlyArray<DocPalaceEntry> | null;
  dueIds?: readonly string[] | null;
  learningState?: {
    docs?: Record<string, { status?: DocLearningStatus } | undefined>;
  } | null;
  reviewState?: {
    docs?: Record<
      string,
      { weakSpots?: Record<string, WeakSpotRecord> } | undefined
    >;
  } | null;
}

const DEFAULT_TARGET_STATE: PalaceTargetState = {
  learning: 'not_started',
  due: false,
  activeWeakCount: 0,
  hasPalace: false,
};

export function countActiveWeakSpots(
  weakSpots: Record<string, WeakSpotRecord> | undefined
): number {
  if (!weakSpots) return 0;
  let count = 0;
  for (const record of Object.values(weakSpots)) {
    if (record.status === 'active') count += 1;
  }
  return count;
}

/** 一次把目标笔记的学习态、到期、活跃卡壳与是否含宫殿算成查表结果。 */
export function buildPalaceTargetStates(
  input: BuildPalaceTargetStatesInput
): PalaceTargetStates {
  const ids = new Set<string>();
  for (const doc of input.docs ?? []) ids.add(doc.id);
  for (const entry of input.entries ?? []) ids.add(entry.docId);

  const palaceDocIds = new Set((input.entries ?? []).map((entry) => entry.docId));
  const dueIds = new Set(input.dueIds ?? []);
  const states: PalaceTargetStates = {};
  for (const id of ids) {
    states[id] = {
      learning: input.learningState?.docs?.[id]?.status ?? 'not_started',
      due: dueIds.has(id),
      activeWeakCount: countActiveWeakSpots(
        input.reviewState?.docs?.[id]?.weakSpots
      ),
      hasPalace: palaceDocIds.has(id),
    };
  }
  return states;
}

export interface PalaceRoomBadge {
  kind: 'resolved' | 'broken';
  targetId: string | null;
  rawTarget: string;
  learning: DocLearningStatus | null;
  learningLabel: string | null;
  due: boolean;
  weakCount: number;
  canRead: boolean;
  canDrill: boolean;
}

/**
 * 单个房间的 docRef 徽标。没有 docRef 返回 null，保持 Phase 1 的单篇房间。
 * 断链房间只有占位徽标，不提供阅读或钻入动作。
 */
export function palaceRoomBadge(
  palaceId: string,
  room: Pick<PalaceRoom, 'id' | 'docRef'>,
  entry: DocPalaceEntry | null | undefined,
  states: PalaceTargetStates | null | undefined
): PalaceRoomBadge | null {
  const rawTarget = room.docRef?.trim();
  if (!rawTarget) return null;

  // 索引还没加载到宫殿摘要时不猜断链，避免首屏闪一下就变绿。
  if (!entry) return null;

  const brief = entry.palaces
    .find((palace) => palace.id === palaceId)
    ?.rooms.find((candidate) => candidate.id === room.id);
  const targetId = brief?.docRefTargetId ?? null;
  if (!targetId) {
    return {
      kind: 'broken',
      targetId: null,
      rawTarget,
      learning: null,
      learningLabel: null,
      due: false,
      weakCount: 0,
      canRead: false,
      canDrill: false,
    };
  }

  const state = states?.[targetId] ?? DEFAULT_TARGET_STATE;
  return {
    kind: 'resolved',
    targetId,
    rawTarget,
    learning: state.learning,
    learningLabel: PALACE_ROOM_STATUS_LABELS[state.learning],
    due: state.due,
    weakCount: state.activeWeakCount,
    canRead: true,
    canDrill: state.hasPalace,
  };
}

export interface PalaceDomainTotals {
  /** 解析成功且未归档的目标数，也是已学的分母（与学习计划一致）。 */
  resolved: number;
  learned: number;
  /** 归档笔记算跳过：不计入未学，也不计入已学分母。 */
  skipped: number;
  due: number;
  weakCount: number;
  broken: number;
}

/** 领域卡片与房间徽标共用同一份目标状态。 */
export function palaceDomainTotals(
  palace: PalaceBrief,
  states: PalaceTargetStates | null | undefined
): PalaceDomainTotals {
  const totals: PalaceDomainTotals = {
    resolved: 0,
    learned: 0,
    skipped: 0,
    due: 0,
    weakCount: 0,
    broken: 0,
  };

  for (const room of palace.rooms) {
    if (!room.docRef) continue;
    if (!room.docRefTargetId) {
      totals.broken += 1;
      continue;
    }
    const state = states?.[room.docRefTargetId] ?? DEFAULT_TARGET_STATE;
    // 归档即跳过：房间徽标仍显示「跳过」，但不进已学分母，也不计到期/卡壳。
    if (state.learning === 'archived') {
      totals.skipped += 1;
      continue;
    }
    totals.resolved += 1;
    if (state.learning === 'learned') totals.learned += 1;
    if (state.due) totals.due += 1;
    totals.weakCount += state.activeWeakCount;
  }

  return totals;
}

export interface PalaceBreadcrumb {
  fromDocId: string;
  fromView: PalaceView;
  fromPalaceId: string | null;
}

/** 钻入时的来源：领域总宫殿所在文档、当前视图与选中的宫殿。 */
export interface PalaceDrillSource {
  docId: string;
  view: PalaceView;
  palaceId: string | null;
}

/**
 * 面包屑只放在地址栏：从领域总宫殿钻入子文档时，带上来源文档、视图和宫殿 id。
 */
export function buildPalaceDrillHref(
  targetDocId: string,
  source: PalaceDrillSource,
  options?: { view?: PalaceView }
): string {
  const params = new URLSearchParams();
  params.set('mode', 'palace');
  params.set('view', options?.view ?? 'explore');
  params.set('from', source.docId);
  params.set('fromView', source.view);
  if (source.palaceId) params.set('fromPalace', source.palaceId);
  return `${docHref(targetDocId)}?${params.toString()}`;
}

export function parsePalaceId(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  return value ? value : null;
}

export function parsePalaceBreadcrumb(
  params: { get(name: string): string | null } | null | undefined
): PalaceBreadcrumb | null {
  const fromDocId = params?.get('from')?.trim();
  if (!fromDocId) return null;
  return {
    fromDocId,
    fromView: parsePalaceView(params?.get('fromView')),
    fromPalaceId: parsePalaceId(params?.get('fromPalace')),
  };
}

/** 返回地址回到离开时的总宫殿与视图，并恢复选中的宫殿。 */
export function buildPalaceReturnHref(breadcrumb: PalaceBreadcrumb): string {
  const params = new URLSearchParams();
  params.set('mode', 'palace');
  params.set('view', breadcrumb.fromView);
  if (breadcrumb.fromPalaceId) params.set('palace', breadcrumb.fromPalaceId);
  return `${docHref(breadcrumb.fromDocId)}?${params.toString()}`;
}

export type PalaceHallFilter = 'all' | 'fuzzy' | 'due';

export interface PalaceHallDomainCard {
  docId: string;
  title: string;
  domain: string;
  href: string;
  palaceId: string;
  palaceTitle: string;
  roomCount: number;
  totals: PalaceDomainTotals;
}

export interface PalaceHallSingleCard {
  docId: string;
  title: string;
  domain: string;
  href: string;
  palaceId: string;
  palaceTitle: string;
  roomCount: number;
  fuzzyRoomCount: number;
  due: boolean;
  activeWeakCount: number;
}

export interface PalaceHallGroup {
  domain: string;
  notes: PalaceHallSingleCard[];
}

export interface PalaceHallView {
  domains: PalaceHallDomainCard[];
  singleGroups: PalaceHallGroup[];
  counts: {
    domains: number;
    /** 当前筛选下的单篇卡片数。 */
    singles: number;
    allSingles: number;
    fuzzySingles: number;
    dueSingles: number;
  };
  /** 一篇宫殿都没有时为 true，页面据此显示说明而不是空白报错。 */
  empty: boolean;
}

export interface BuildPalaceHallInput {
  entries?: ReadonlyArray<DocPalaceEntry> | null;
  states?: PalaceTargetStates | null;
  reviewDocs?: Record<
    string,
    { weakSpots?: Record<string, WeakSpotRecord> } | undefined
  > | null;
  filter?: PalaceHallFilter;
}

function countFuzzyPalaceRooms(
  palace: PalaceBrief,
  weakSpots: Record<string, WeakSpotRecord> | undefined
): number {
  if (!weakSpots) return 0;
  const roomKeys = new Set(
    palace.rooms.map((room) => palaceRoomWeakSpotKey(palace.id, room.id))
  );
  let count = 0;
  for (const record of Object.values(weakSpots)) {
    if (
      record.kind === 'palace-room' &&
      record.status === 'active' &&
      roomKeys.has(record.key)
    ) {
      count += 1;
    }
  }
  return count;
}

/**
 * 内化台「记忆宫殿」大厅：领域总宫殿与单篇精读宫殿分区，
 * 一篇笔记只出一张卡；筛选与合计都消费房间徽标同一套状态。
 */
export function buildPalaceHall(input: BuildPalaceHallInput): PalaceHallView {
  const states = input.states ?? {};
  const reviewDocs = input.reviewDocs ?? {};
  const filter = input.filter ?? 'all';

  const domains: PalaceHallDomainCard[] = [];
  const singles: PalaceHallSingleCard[] = [];
  const seen = new Set<string>();

  for (const entry of input.entries ?? []) {
    if (seen.has(entry.docId)) continue;
    const palace = entry.palaces[0];
    if (!palace) continue;
    seen.add(entry.docId);

    const hasDocRef = palace.rooms.some((room) => Boolean(room.docRef));
    if (hasDocRef) {
      domains.push({
        docId: entry.docId,
        title: entry.title,
        domain: entry.domain,
        href: buildStudyHref(entry.docId, 'palace', { view: 'explore' }),
        palaceId: palace.id,
        palaceTitle: palace.title,
        roomCount: palace.rooms.length,
        totals: palaceDomainTotals(palace, states),
      });
      continue;
    }

    const state = states[entry.docId] ?? DEFAULT_TARGET_STATE;
    const weakSpots = reviewDocs[entry.docId]?.weakSpots;
    singles.push({
      docId: entry.docId,
      title: entry.title,
      domain: entry.domain,
      href: buildStudyHref(entry.docId, 'palace', { view: 'quiz' }),
      palaceId: palace.id,
      palaceTitle: palace.title,
      roomCount: palace.rooms.length,
      // 「有模糊房间」按整篇笔记判断：同一篇的每一座宫殿都算。
      fuzzyRoomCount: entry.palaces.reduce(
        (sum, candidate) => sum + countFuzzyPalaceRooms(candidate, weakSpots),
        0
      ),
      due: state.due,
      activeWeakCount: state.activeWeakCount,
    });
  }

  domains.sort(
    (a, b) => a.domain.localeCompare(b.domain) || a.title.localeCompare(b.title)
  );

  const allSingles = singles.length;
  const fuzzySingles = singles.filter((note) => note.fuzzyRoomCount > 0).length;
  const dueSingles = singles.filter(
    (note) => note.due || note.activeWeakCount > 0
  ).length;
  const filtered = singles.filter((note) => {
    if (filter === 'fuzzy') return note.fuzzyRoomCount > 0;
    if (filter === 'due') return note.due || note.activeWeakCount > 0;
    return true;
  });

  const groupsByDomain = new Map<string, PalaceHallSingleCard[]>();
  for (const note of filtered) {
    const group = groupsByDomain.get(note.domain) ?? [];
    group.push(note);
    groupsByDomain.set(note.domain, group);
  }
  const singleGroups: PalaceHallGroup[] = [...groupsByDomain.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, notes]) => ({
      domain,
      notes: notes.sort((a, b) => a.title.localeCompare(b.title)),
    }));

  return {
    domains,
    singleGroups,
    counts: {
      domains: domains.length,
      singles: filtered.length,
      allSingles,
      fuzzySingles,
      dueSingles,
    },
    empty: domains.length === 0 && allSingles === 0,
  };
}