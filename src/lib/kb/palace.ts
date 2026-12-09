import {
  isPalaceFenceLanguage,
  palaceRoomFingerprint,
  palaceRoomWeakSpotKey,
  parsePalaceFence,
} from '../../../cli/src/lib/palace/schema.js';
import type {
  FsrsRatingKey,
  Palace,
  PalaceBlock,
  PalaceFenceLanguage,
  PalaceLayout,
  PalaceRoom,
  PalaceScene,
  PalaceView,
  WeakSpotMarkInput,
  WeakSpotRecord,
} from './types';

/**
 * 宫殿围栏的客户端/服务端共用纯逻辑：
 * 围栏扫描、视图回退、入口卡计数、只刷模糊筛选与评分建议。
 * 几何计算在 `palace-geometry.ts`，弱点对账在 `weak-spots.ts`。
 */

export const PALACE_VIEWS: readonly PalaceView[] = ['explore', 'journey', 'quiz'];

export function parsePalaceView(raw: string | null | undefined): PalaceView {
  return (PALACE_VIEWS as readonly string[]).includes(raw ?? '')
    ? (raw as PalaceView)
    : 'explore';
}

const LAYOUT_LABELS: Record<PalaceLayout, string> = {
  stack: '多层剖面',
  wings: '双翼',
  hub: '围合庭院',
  pipeline: '流水线',
};

export function palaceLayoutLabel(layout: PalaceLayout): string {
  return LAYOUT_LABELS[layout] ?? layout;
}

const SCENE_LABELS: Record<PalaceScene, string> = {
  scale: '天平',
  elevator: '升降机',
  buckets: '吊桶',
  compressor: '压缩机',
  disk: '磁盘',
  factory: '工厂',
  vault: '金库',
  gate: '闸门',
  bookshelf: '书架',
  glassroom: '玻璃房',
  conveyor: '传送带',
  radar: '雷达',
  magnifier: '放大镜',
  lab: '实验室',
  ledger: '账本',
  shield: '盾牌',
};

export function palaceSceneLabel(scene: PalaceScene | string | undefined): string {
  if (!scene) return '';
  return SCENE_LABELS[scene as PalaceScene] ?? String(scene);
}

interface OpenFence {
  char: string;
  length: number;
  language: string;
  isPalace: boolean;
}

const FENCE_LINE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)?\s*$/;

/**
 * 扫描所有 ```palace / ```palace-json 围栏。
 * 使用围栏标记长度配对，因此更长的外层代码示例里出现的宫殿围栏不会被误收。
 */
export function extractPalaceBlocks(markdown: string): PalaceBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: PalaceBlock[] = [];
  let open: OpenFence | null = null;
  let buffer: string[] = [];

  const flush = (raw: string, language: string, errors?: string[]) => {
    const trimmed = raw.trim();
    const parsed = errors ? null : parsePalaceFence(trimmed);
    blocks.push({
      id: `palace-${blocks.length + 1}`,
      index: blocks.length,
      language: (language as PalaceFenceLanguage) || 'palace',
      raw: trimmed,
      palace: parsed?.ok ? (parsed.palace as Palace) : null,
      errors: errors ?? parsed?.errors ?? [],
    });
  };

  for (const line of lines) {
    const match = line.match(FENCE_LINE);
    if (!open) {
      if (!match) continue;
      const marker = match[1];
      const language = (match[2] ?? '').toLowerCase();
      open = {
        char: marker[0],
        length: marker.length,
        language,
        isPalace: isPalaceFenceLanguage(language),
      };
      buffer = [];
      continue;
    }

    const closes =
      match !== null &&
      match[1][0] === open.char &&
      match[1].length >= open.length &&
      (match[2] ?? '').trim() === '';
    if (closes) {
      if (open.isPalace) flush(buffer.join('\n'), open.language);
      open = null;
      buffer = [];
      continue;
    }

    if (open.isPalace) buffer.push(line);
  }

  if (open?.isPalace) {
    flush(buffer.join('\n'), open.language, ['宫殿围栏未闭合']);
  }

  return blocks;
}

export function validPalaceBlocks(blocks: readonly PalaceBlock[]): PalaceBlock[] {
  return blocks.filter((block) => block.palace !== null);
}

export function defaultPalaceBlock(
  blocks: readonly PalaceBlock[]
): PalaceBlock | null {
  return blocks.find((block) => block.palace !== null) ?? null;
}

export function palaceRoomTitle(room: PalaceRoom): string {
  return `${room.locusName} · ${room.techTitle}`;
}

function palaceRoomKeys(palace: Palace): Set<string> {
  return new Set(
    palace.rooms.map((room) => palaceRoomWeakSpotKey(palace.id, room.id))
  );
}

/** 当前宫殿仍活跃的「模糊」房间 id，按宫殿房间声明顺序。 */
export function activePalaceRoomIds(
  palace: Palace,
  weakSpots: Record<string, WeakSpotRecord> | undefined
): string[] {
  if (!weakSpots) return [];
  const activeKeys = new Set(
    Object.values(weakSpots)
      .filter(
        (record) => record.kind === 'palace-room' && record.status === 'active'
      )
      .map((record) => record.key)
  );
  return palace.rooms
    .filter((room) =>
      activeKeys.has(palaceRoomWeakSpotKey(palace.id, room.id))
    )
    .map((room) => room.id);
}

export function countActivePalaceRooms(
  palace: Palace,
  weakSpots: Record<string, WeakSpotRecord> | undefined
): number {
  if (!weakSpots) return 0;
  const keys = palaceRoomKeys(palace);
  let count = 0;
  for (const record of Object.values(weakSpots)) {
    if (
      record.kind === 'palace-room' &&
      record.status === 'active' &&
      keys.has(record.key)
    ) {
      count += 1;
    }
  }
  return count;
}

export interface PalaceEntrySummary {
  title: string;
  layout: PalaceLayout;
  layoutLabel: string;
  roomCount: number;
  activeFuzzyCount: number;
}

export function palaceEntrySummary(
  palace: Palace,
  weakSpots: Record<string, WeakSpotRecord> | undefined
): PalaceEntrySummary {
  return {
    title: palace.title,
    layout: palace.layout,
    layoutLabel: palaceLayoutLabel(palace.layout),
    roomCount: palace.rooms.length,
    activeFuzzyCount: countActivePalaceRooms(palace, weakSpots),
  };
}

/** 遮挡盲讲的房间清单；只刷模糊时只保留当前宫殿的活跃宫殿房间。 */
export function selectQuizRoomIds(
  palace: Palace,
  weakSpots: Record<string, WeakSpotRecord> | undefined,
  onlyWeak: boolean
): string[] {
  const all = palace.rooms.map((room) => room.id);
  if (!onlyWeak) return all;
  const active = new Set(activePalaceRoomIds(palace, weakSpots));
  return all.filter((roomId) => active.has(roomId));
}

export function palaceRoomWeakSpotInput(
  palace: Palace,
  room: PalaceRoom,
  incrementActive = false
): WeakSpotMarkInput {
  return {
    key: palaceRoomWeakSpotKey(palace.id, room.id),
    kind: 'palace-room',
    anchorId: palaceRoomWeakSpotKey(palace.id, room.id),
    titleSnapshot: palaceRoomTitle(room),
    fingerprint: palaceRoomFingerprint(room.points),
    ...(incrementActive ? { incrementActive } : {}),
  };
}

/**
 * 房间面板「提疑问 / 记修订」使用的锚点：仍是现有 selection 锚点，
 * 摘录是房间的地点名与概念标题，`headingId` 携带 `palace:<palaceId>:<roomId>`。
 */
export function palaceRoomCaptureAnchor(
  palace: Palace,
  room: PalaceRoom
): { kind: 'selection'; quote: string; headingId: string } {
  return {
    kind: 'selection',
    quote: palaceRoomTitle(room),
    headingId: palaceRoomWeakSpotKey(palace.id, room.id),
  };
}

/** 本轮「秒记 / 模糊」占比给出的建议档位；写入仍由读者手动确认。 */
export function suggestPalaceGrade(
  clean: number,
  fuzzy: number
): FsrsRatingKey {
  const total = clean + fuzzy;
  if (total <= 0) return 'good';
  if (fuzzy === 0) return 'easy';
  const ratio = clean / total;
  if (ratio >= 0.75) return 'good';
  if (ratio >= 0.4) return 'hard';
  return 'again';
}

/** 从任意弱点键反查当前文档中的宫殿房间（复习弱点切片使用）。 */
export function findPalaceRoomByWeakSpotKey(
  blocks: readonly PalaceBlock[],
  key: string
): { palace: Palace; room: PalaceRoom } | null {
  for (const block of blocks) {
    if (!block.palace) continue;
    for (const room of block.palace.rooms) {
      if (palaceRoomWeakSpotKey(block.palace.id, room.id) === key) {
        return { palace: block.palace, room };
      }
    }
  }
  return null;
}