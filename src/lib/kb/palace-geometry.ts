import type {
  Palace,
  PalaceLayout,
  PalaceLink,
  PalaceRoom,
  PalaceScene,
  PalaceTone,
} from './types';

/**
 * 宫殿蓝图几何（v2 建筑蓝图引擎）：纯函数、无 DOM、无随机。
 * 同一份 Palace 永远得到同样的房间坐标、建筑结构层与正交连线/避让标签位置，
 * 因此 Node 测试可以直接断言坐标而不用浏览器。
 */

export interface PalaceToneStyle {
  name: PalaceTone;
  c: string;
  bg: string;
  bd: string;
  soft: string;
}

export const PALACE_TONE_STYLES: Record<PalaceTone, PalaceToneStyle> = {
  amber: {
    name: 'amber',
    c: '#d97706',
    bg: 'rgba(217, 119, 6, 0.09)',
    bd: 'rgba(217, 119, 6, 0.50)',
    soft: 'rgba(217, 119, 6, 0.16)',
  },
  blue: {
    name: 'blue',
    c: '#2563eb',
    bg: 'rgba(37, 99, 235, 0.09)',
    bd: 'rgba(37, 99, 235, 0.48)',
    soft: 'rgba(37, 99, 235, 0.15)',
  },
  cyan: {
    name: 'cyan',
    c: '#0284c7',
    bg: 'rgba(2, 132, 199, 0.09)',
    bd: 'rgba(2, 132, 199, 0.48)',
    soft: 'rgba(2, 132, 199, 0.15)',
  },
  rose: {
    name: 'rose',
    c: '#e11d48',
    bg: 'rgba(225, 29, 72, 0.09)',
    bd: 'rgba(225, 29, 72, 0.52)',
    soft: 'rgba(225, 29, 72, 0.16)',
  },
  emerald: {
    name: 'emerald',
    c: '#059669',
    bg: 'rgba(5, 150, 105, 0.09)',
    bd: 'rgba(5, 150, 105, 0.48)',
    soft: 'rgba(5, 150, 105, 0.15)',
  },
  violet: {
    name: 'violet',
    c: '#7c3aed',
    bg: 'rgba(124, 58, 237, 0.09)',
    bd: 'rgba(124, 58, 237, 0.48)',
    soft: 'rgba(124, 58, 237, 0.15)',
  },
};

export function getPalaceToneStyle(name?: string): PalaceToneStyle {
  if (name && name in PALACE_TONE_STYLES) {
    return PALACE_TONE_STYLES[name as PalaceTone];
  }
  return PALACE_TONE_STYLES.blue;
}

export type PalaceDoorSide = 'top' | 'bottom' | 'left' | 'right';

export interface PalaceRoomLayout {
  roomId: string;
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  tone: PalaceTone;
  zoneLabel: string;
  doorSide?: PalaceDoorSide;
  isCenter?: boolean;
  scene?: PalaceScene;
  highlight: boolean;
}

export type PalaceArchLayer =
  | {
      type: 'rail';
      x: number;
      y: number;
      w: number;
      h: number;
      tone: PalaceTone;
      badge: string;
      title: string;
      subtitle: string;
    }
  | {
      type: 'slab';
      x: number;
      y: number;
      w: number;
      tone?: PalaceTone;
      label: string;
    }
  | {
      type: 'stairwell';
      x: number;
      y: number;
      w: number;
      h: number;
    }
  | {
      type: 'wingHeader';
      x: number;
      y: number;
      w: number;
      h: number;
      tone: PalaceTone;
      label: string;
    }
  | {
      type: 'corridorShaft';
      x: number;
      y: number;
      w: number;
      h: number;
      label: string;
    }
  | {
      type: 'courtyard';
      x: number;
      y: number;
      w: number;
      h: number;
      cx: number;
      cy: number;
      cw: number;
      ch: number;
      tone: PalaceTone;
      westLabel: string;
      eastLabel: string;
    }
  | {
      type: 'track';
      points: Array<{ x: number; y: number }>;
    };

export interface PalaceStructuralConnector {
  path: string;
  tone: PalaceTone;
  dashed: boolean;
}

export interface PalaceEdgeLayout {
  index: number;
  from: string;
  to: string;
  label?: string;
  shortLabel?: string;
  tone?: PalaceTone;
  dashed: boolean;
  path: string;
  anchorX: number;
  anchorY: number;
  labelX: number;
  labelY: number;
  labelWidth: number;
  labelHeight: number;
  needsLeader: boolean;
}

export interface PalaceGeometry {
  width: number;
  height: number;
  layout: PalaceLayout;
  nodes: PalaceRoomLayout[];
  roomsById: Record<string, PalaceRoomLayout>;
  archLayers: PalaceArchLayer[];
  connectors: PalaceStructuralConnector[];
  edges: PalaceEdgeLayout[];
}

export const PALACE_CANVAS_WIDTH = 820;
const ROOF_BOTTOM = 40;
const PILL_HEIGHT = 18;

const CJK_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;

export function measureTextPx(str: string, fontSize: number): number {
  let width = 0;
  for (const ch of String(str || '')) {
    width += CJK_RE.test(ch) ? fontSize * 1.02 : fontSize * 0.58;
  }
  return width;
}

export function clipText(str: string, maxPx: number, fontSize: number): string {
  const s = String(str || '');
  let width = 0;
  let out = '';
  for (const ch of s) {
    const cw = CJK_RE.test(ch) ? fontSize * 1.02 : fontSize * 0.58;
    if (width + cw > maxPx) {
      return `${out.slice(0, Math.max(1, out.length - 1))}…`;
    }
    width += cw;
    out += ch;
  }
  return out;
}

/**
 * 从较长的因果连线说明中提取紧凑关键词，用于在蓝图画布内防遮挡展示。
 * 完整说明则通过底部图例栏或聚焦态呈现。
 */
export function extractShortEdgeLabel(label?: string): string {
  const raw = String(label || '').trim();
  if (!raw) return '';
  const colonIdx = raw.search(/[：:]/);
  if (colonIdx > 0 && colonIdx <= 6) {
    return raw.slice(0, colonIdx).trim();
  }
  return raw.length <= 5 ? raw : `${raw.slice(0, 4)}…`;
}

export function measureSlabPillWidth(label: string, slabWidth: number): number {
  if (!label) return 0;
  return Math.min(slabWidth - 40, Math.max(110, Math.ceil(measureTextPx(label, 9.5)) + 24));
}

interface RawBox {
  x: number;
  y: number;
  w: number;
  h: number;
  tone: PalaceTone;
  zoneLabel: string;
  doorSide?: PalaceDoorSide;
  isCenter?: boolean;
}

interface PillRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function resolveTone(name: string | undefined, fallback: PalaceTone = 'blue'): PalaceTone {
  if (name && name in PALACE_TONE_STYLES) return name as PalaceTone;
  return fallback;
}

function rectsOverlap(r1: PillRect, r2: PillRect, padX: number, padY: number): boolean {
  return !(
    r1.x + r1.w + padX <= r2.x ||
    r2.x + r2.w + padX <= r1.x ||
    r1.y + r1.h + padY <= r2.y ||
    r2.y + r2.h + padY <= r1.y
  );
}

interface StackCorridorInfo {
  corridorYs: number[];
  corridorHasPipe: boolean[];
  floorOfRoom: Map<string, number>;
  stairX: number;
  stairW: number;
  shaftLaneCursor: number;
  corridorLaneCounts: Map<number, number>;
}

function nextCorridorLaneOffset(
  stackInfo: StackCorridorInfo,
  corridorIdx: number,
  side: 'upper' | 'lower' | 'center'
): number {
  const hasPipe = Boolean(stackInfo.corridorHasPipe[corridorIdx]);
  const key = corridorIdx * 10 + (side === 'upper' ? 1 : side === 'lower' ? 2 : 0);
  const count = stackInfo.corridorLaneCounts.get(key) ?? 0;
  stackInfo.corridorLaneCounts.set(key, count + 1);

  if (hasPipe) {
    // 有楼板过渡条时走过渡条上方或下方的专用线槽，不穿楼板文字
    const base = side === 'upper' ? -12 : side === 'lower' ? 12 : -12;
    const step = side === 'upper' ? -2.5 : 2.5;
    return base + (count % 2) * step;
  }
  const offsets = [0, -4, 4, -7, 7];
  return offsets[count % offsets.length];
}

function routeLink(
  palace: Palace,
  link: PalaceLink,
  boxes: Map<string, RawBox>,
  canvasW: number,
  canvasH: number,
  laneOffsetY = 0,
  stackInfo?: StackCorridorInfo
): { path: string; lx: number; ly: number } | null {
  const fromId = String(link.from);
  const toId = String(link.to);
  const a = boxes.get(fromId);
  const b = boxes.get(toId);
  if (!a || !b) return null;

  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;
  const bcx = b.x + b.w / 2;
  const bcy = b.y + b.h / 2;
  const dx = bcx - acx;
  const dy = bcy - acy;

  // stack 布局专用：所有连线走楼层走廊 + 右侧楼梯动线井，实现 0 穿房
  if (stackInfo && stackInfo.corridorYs.length > 0) {
    const fFrom = stackInfo.floorOfRoom.get(fromId);
    const fTo = stackInfo.floorOfRoom.get(toId);
    if (fFrom !== undefined && fTo !== undefined) {
      const floorDelta = Math.abs(fTo - fFrom);

      // 1) 同层连线：进相邻楼层走廊绕行
      if (floorDelta === 0) {
        const useBelow = fFrom < stackInfo.corridorYs.length;
        const corrIdx = useBelow ? fFrom : fFrom - 1;
        const side = useBelow ? 'upper' : 'lower';
        const corrY = stackInfo.corridorYs[corrIdx] + nextCorridorLaneOffset(stackInfo, corrIdx, side);
        const sideOff = Math.min(34, a.w * 0.25);
        const x1 = dx > 0 ? a.x + a.w - sideOff : a.x + sideOff;
        const x2 = dx > 0 ? b.x + sideOff : b.x + b.w - sideOff;
        const y1 = useBelow ? a.y + a.h : a.y;
        const y2 = useBelow ? b.y + b.h + 2 : b.y - 2;
        const path = `M ${x1} ${y1} L ${x1} ${corrY} L ${x2} ${corrY} L ${x2} ${y2}`;
        return { path, lx: (x1 + x2) / 2, ly: corrY };
      }

      // 2) 相邻层连线：直接走两层之间的水平走廊，0 穿房
      if (floorDelta === 1) {
        const goingDown = fTo > fFrom;
        const corrIdx = Math.min(fFrom, fTo);
        const side = stackInfo.corridorHasPipe[corrIdx]
          ? goingDown
            ? 'upper'
            : 'lower'
          : 'center';
        const corrY = stackInfo.corridorYs[corrIdx] + nextCorridorLaneOffset(stackInfo, corrIdx, side);
        const x1 = acx;
        const x2 = bcx;
        const y1 = goingDown ? a.y + a.h : a.y;
        const y2 = goingDown ? b.y - 2 : b.y + b.h + 2;
        const path = `M ${x1} ${y1} L ${x1} ${corrY} L ${x2} ${corrY} L ${x2} ${y2}`;
        return { path, lx: (x1 + x2) / 2, ly: corrY };
      }

      // 3) 跨 >= 2 层长距离连线：出房进最近走廊 -> 右侧楼梯动线井垂直分槽 -> 目标楼层走廊入房
      const goingDown = fTo > fFrom;
      const startCorrIdx = goingDown ? fFrom : fFrom - 1;
      const endCorrIdx = goingDown ? fTo - 1 : fTo;
      const startSide = goingDown ? 'upper' : 'lower';
      const endSide = goingDown ? 'lower' : 'upper';

      const corrY1 =
        stackInfo.corridorYs[startCorrIdx] +
        nextCorridorLaneOffset(stackInfo, startCorrIdx, startSide);
      const corrY2 =
        stackInfo.corridorYs[endCorrIdx] +
        nextCorridorLaneOffset(stackInfo, endCorrIdx, endSide);

      const slot = stackInfo.shaftLaneCursor;
      stackInfo.shaftLaneCursor += 1;
      // 楼梯井右侧预留 16px 给“楼梯动线井”竖排文字，左侧分槽排布垂直管线
      const usableShaftW = Math.max(12, stackInfo.stairW - 22);
      const laneStep = 5.5;
      const maxSlots = Math.max(1, Math.floor(usableShaftW / laneStep));
      const shaftX = Math.round((stackInfo.stairX + 6 + (slot % maxSlots) * laneStep) * 10) / 10;

      const x1 = acx;
      const y1 = goingDown ? a.y + a.h : a.y;
      const x2 = bcx;
      const y2 = goingDown ? b.y - 2 : b.y + b.h + 2;
      const path = `M ${x1} ${y1} L ${x1} ${corrY1} L ${shaftX} ${corrY1} L ${shaftX} ${corrY2} L ${x2} ${corrY2} L ${x2} ${y2}`;

      // 优先将短标锚定在无楼板管道文案的走廊段上
      const preferEnd =
        stackInfo.corridorHasPipe[startCorrIdx] && !stackInfo.corridorHasPipe[endCorrIdx];
      const anchorY = preferEnd ? corrY2 : corrY1;
      const anchorX = preferEnd ? (x2 + shaftX) / 2 : (x1 + shaftX) / 2;
      return { path, lx: anchorX, ly: anchorY };
    }
  }

  if (Math.abs(dy) < 28) {
    // 同一水平行：绕进相邻走廊，避免连线与胶囊遮挡房间正文
    const goDown = acy < canvasH / 2;
    const sideOff = Math.min(28, a.w * 0.25);
    const x1 = dx > 0 ? a.x + a.w - sideOff : a.x + sideOff;
    const x2 = dx > 0 ? b.x + sideOff : b.x + b.w - sideOff;
    const y1 = goDown ? a.y + a.h : a.y;
    const y2 = goDown ? b.y + b.h : b.y;
    const bendY = (goDown ? y1 + 19 : y1 - 19) + laneOffsetY;
    const path = `M ${x1} ${y1} L ${x1} ${bendY} L ${x2} ${bendY} L ${x2} ${y2 + (goDown ? 2 : -2)}`;
    return { path, lx: (x1 + x2) / 2, ly: bendY };
  }

  const goingDown = dy > 0;
  const x1 = acx;
  const y1 = goingDown ? a.y + a.h : a.y;
  const x2 = bcx;
  const y2 = goingDown ? b.y - 2 : b.y + b.h + 2;

  const centerId = palace.layout === 'hub' && palace.hub ? String(palace.hub.center) : '';
  const centerBox = centerId ? boxes.get(centerId) : undefined;
  const crossesCenter =
    Boolean(centerBox) &&
    fromId !== centerId &&
    toId !== centerId &&
    Math.min(y1, y2) < centerBox!.y &&
    Math.max(y1, y2) > centerBox!.y + centerBox!.h;

  if (crossesCenter && centerBox) {
    const useLeft = (acx + bcx) / 2 < canvasW / 2;
    const laneX = useLeft
      ? Math.round((24 + centerBox.x) / 2) + 8
      : Math.round((centerBox.x + centerBox.w + canvasW - 24) / 2) - 8;
    const yOff1 = goingDown ? y1 + 16 : y1 - 16;
    const yOff2 = goingDown ? y2 - 16 : y2 + 16;
    const path = `M ${x1} ${y1} L ${x1} ${yOff1} L ${laneX} ${yOff1} L ${laneX} ${yOff2} L ${x2} ${yOff2} L ${x2} ${y2}`;
    return { path, lx: laneX, ly: (yOff1 + yOff2) / 2 + laneOffsetY };
  }

  const midY = (y1 + y2) / 2 + laneOffsetY;
  const targetX = b.isCenter
    ? Math.max(b.x + 36, Math.min(b.x + b.w - 36, x1 * 0.45 + x2 * 0.55))
    : x2;
  const startX = a.isCenter
    ? Math.max(a.x + 36, Math.min(a.x + a.w - 36, x2 * 0.45 + x1 * 0.55))
    : x1;
  const path = `M ${startX} ${y1} L ${startX} ${midY} L ${targetX} ${midY} L ${targetX} ${y2}`;
  return { path, lx: (startX + targetX) / 2, ly: midY };
}

function placePillNonOverlapping(
  cx: number,
  cy: number,
  w: number,
  h: number,
  canvasW: number,
  canvasH: number,
  placedPills: PillRect[],
  roomBoxes: RawBox[]
): PillRect {
  const padX = 5;
  const padY = 4;
  const clampX = (x: number) => Math.max(18, Math.min(canvasW - 18 - w, x));
  const clampY = (y: number) => Math.max(44, Math.min(canvasH - 16 - h, y));

  const xShifts = [0, -28, 28, -56, 56, -88, 88, -120, 120, -156, 156];
  const yShifts = [0, -14, 14, -26, 26, -38, 38];

  let best: PillRect | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const dy of yShifts) {
    for (const dx of xShifts) {
      const cand: PillRect = {
        x: clampX(cx - w / 2 + dx),
        y: clampY(cy - h / 2 + dy),
        w,
        h,
      };
      if (placedPills.some((p) => rectsOverlap(cand, p, padX, padY))) {
        continue;
      }

      let roomPenalty = 0;
      for (const rb of roomBoxes) {
        if (
          rectsOverlap(
            cand,
            { x: rb.x + 4, y: rb.y + 4, w: Math.max(0, rb.w - 8), h: Math.max(0, rb.h - 8) },
            0,
            0
          )
        ) {
          roomPenalty += 1000;
        }
      }
      const distScore = Math.abs(dx) + Math.abs(dy) * 2.2 + roomPenalty;
      if (distScore < bestScore) {
        bestScore = distScore;
        best = cand;
        if (distScore === 0) break;
      }
    }
    if (bestScore === 0) break;
  }

  const chosen = best ?? { x: clampX(cx - w / 2), y: clampY(cy - h / 2), w, h };
  placedPills.push(chosen);
  return chosen;
}

export function computePalaceGeometry(palace: Palace): PalaceGeometry {
  const W = PALACE_CANVAS_WIDTH;
  const rooms = palace.rooms;
  const roomMap = new Map<string, PalaceRoom>(rooms.map((r) => [String(r.id), r]));
  const boxes = new Map<string, RawBox>();
  const archLayers: PalaceArchLayer[] = [];
  const connectors: PalaceStructuralConnector[] = [];
  let H = 560;

  const setBox = (id: string, box: RawBox) => {
    if (!roomMap.has(id) || boxes.has(id)) return;
    boxes.set(id, box);
  };

  const layout = palace.layout || 'stack';
  let stackInfo: StackCorridorInfo | undefined;

  if (layout === 'stack' && Array.isArray(palace.floors) && palace.floors.length > 0) {
    const railX = 22;
    const railW = 64;
    const roomStartX = railX + railW + 10;
    const stairW = 44;
    const roomAreaW = W - roomStartX - stairW - 22;
    const gapX = 12;
    let curY = ROOF_BOTTOM + 12;

    const pipeAfterMap = new Map<number, { tone?: PalaceTone; label?: string }>();
    for (const pipe of palace.pipes ?? []) {
      if (typeof pipe.afterFloor === 'number') {
        pipeAfterMap.set(pipe.afterFloor, pipe);
      }
    }

    const corridorYs: number[] = [];
    const corridorHasPipe: boolean[] = [];
    const floorOfRoom = new Map<string, number>();

    const topY = curY;
    palace.floors.forEach((fl, fi) => {
      const tone = resolveTone(fl.tone, 'blue');
      const ids = (fl.rooms ?? []).map(String);
      const rowH = fl.height || (ids.length >= 3 ? 112 : ids.length === 2 ? 98 : 84);

      archLayers.push({
        type: 'rail',
        x: railX,
        y: curY,
        w: railW,
        h: rowH,
        tone,
        badge: fl.badge || `${palace.floors!.length - fi}F`,
        title: fl.title || '',
        subtitle: fl.subtitle || '',
      });

      const n = Math.max(1, ids.length);
      const cellW = (roomAreaW - gapX * (n - 1)) / n;
      const zoneLabel = [fl.badge, fl.title].filter(Boolean).join(' · ');
      ids.forEach((id, idx) => {
        const rx = roomStartX + idx * (cellW + gapX);
        floorOfRoom.set(id, fi);
        setBox(id, {
          x: rx,
          y: curY,
          w: cellW,
          h: rowH,
          tone,
          zoneLabel,
          doorSide: 'right',
        });
      });

      const pipe = pipeAfterMap.get(fi);
      const hasPipeLabel = Boolean(pipe?.label);
      if (fi < palace.floors!.length - 1) {
        const slabY = curY + rowH + (hasPipeLabel ? 17 : 10);
        corridorYs.push(slabY);
        corridorHasPipe.push(hasPipeLabel);
        archLayers.push({
          type: 'slab',
          x: roomStartX,
          y: slabY,
          w: roomAreaW,
          tone: pipe ? resolveTone(pipe.tone ?? fl.tone, tone) : undefined,
          label: pipe?.label ?? '',
        });
      }
      curY += rowH + (hasPipeLabel ? 34 : 20);
    });

    const stairX = roomStartX + roomAreaW + 8;
    archLayers.push({
      type: 'stairwell',
      x: stairX,
      y: topY,
      w: stairW,
      h: Math.max(40, curY - topY - 12),
    });
    stackInfo = {
      corridorYs,
      corridorHasPipe,
      floorOfRoom,
      stairX,
      stairW,
      shaftLaneCursor: 0,
      corridorLaneCounts: new Map(),
    };
    H = curY + 14;
  } else if (layout === 'wings' && palace.wings) {
    const wg = palace.wings;
    const padX = 22;
    const fullW = W - padX * 2;
    const shaftW = 34;
    const colW = (fullW - shaftW) / 2;
    const leftX = padX;
    const rightX = padX + colW + shaftW;
    let curY = ROOF_BOTTOM + 12;

    if (Array.isArray(wg.top) && wg.top.length > 0) {
      const th = 74;
      const n = wg.top.length;
      const cw = (fullW - 10 * (n - 1)) / n;
      const tTone = resolveTone(wg.topTone, 'amber');
      wg.top.map(String).forEach((id, i) => {
        setBox(id, {
          x: padX + i * (cw + 10),
          y: curY,
          w: cw,
          h: th,
          tone: tTone,
          zoneLabel: wg.topLabel || '顶层门厅',
          doorSide: 'bottom',
        });
      });
      curY += th + 12;
    }

    const lTone = resolveTone(wg.left?.tone, 'cyan');
    const rTone = resolveTone(wg.right?.tone, 'violet');
    archLayers.push({
      type: 'wingHeader',
      x: leftX,
      y: curY,
      w: colW,
      h: 24,
      tone: lTone,
      label: wg.left?.label || '左翼',
    });
    archLayers.push({
      type: 'wingHeader',
      x: rightX,
      y: curY,
      w: colW,
      h: 24,
      tone: rTone,
      label: wg.right?.label || '右翼',
    });
    curY += 30;

    const lIds = (wg.left?.rooms ?? []).map(String);
    const rIds = (wg.right?.rooms ?? []).map(String);
    const maxCount = Math.max(lIds.length, rIds.length, 1);
    const wingH = Math.max(296, maxCount * 86 + (maxCount - 1) * 10);

    archLayers.push({
      type: 'corridorShaft',
      x: leftX + colW + 4,
      y: curY,
      w: shaftW - 8,
      h: wingH,
      label: wg.bridgeLabel || '索引传输竖井',
    });

    const layoutCol = (
      ids: string[],
      colX: number,
      tone: PalaceTone,
      zonePrefix: string,
      doorSide: PalaceDoorSide
    ) => {
      const n = Math.max(1, ids.length);
      const gap = 10;
      const rh = (wingH - gap * (n - 1)) / n;
      ids.forEach((id, i) => {
        const ry = curY + i * (rh + gap);
        setBox(id, {
          x: colX,
          y: ry,
          w: colW,
          h: rh,
          tone,
          zoneLabel: `${zonePrefix} ${i + 1}`,
          doorSide,
        });
        if (i < n - 1) {
          const cx = colX + colW / 2;
          connectors.push({
            path: `M ${cx} ${ry + rh} L ${cx} ${ry + rh + gap - 1}`,
            tone,
            dashed: false,
          });
        }
      });
    };

    layoutCol(lIds, leftX, lTone, wg.left?.shortLabel || '左翼', 'right');
    layoutCol(rIds, rightX, rTone, wg.right?.shortLabel || '右翼', 'left');

    if (lIds.length > 0 && rIds.length > 0) {
      const lastL = boxes.get(lIds[lIds.length - 1]);
      const firstR = boxes.get(rIds[0]);
      if (lastL && firstR) {
        const midX = leftX + colW + shaftW / 2;
        connectors.push({
          path: `M ${lastL.x + lastL.w} ${lastL.y + lastL.h / 2} L ${midX} ${lastL.y + lastL.h / 2} L ${midX} ${firstR.y + firstR.h / 2} L ${firstR.x - 2} ${firstR.y + firstR.h / 2}`,
          tone: lTone,
          dashed: true,
        });
      }
    }

    curY += wingH + 14;

    if (Array.isArray(wg.bottom) && wg.bottom.length > 0) {
      const bh = 86;
      const n = wg.bottom.length;
      const cw = (fullW - 10 * (n - 1)) / n;
      const bTone = resolveTone(wg.bottomTone, 'emerald');
      wg.bottom.map(String).forEach((id, i) => {
        setBox(id, {
          x: padX + i * (cw + 10),
          y: curY,
          w: cw,
          h: bh,
          tone: bTone,
          zoneLabel: wg.bottomLabel || '底层中控',
          doorSide: 'top',
        });
      });
      curY += bh + 14;
    }
    H = curY + 12;
  } else if (layout === 'hub' && palace.hub) {
    const hb = palace.hub;
    const sats = (hb.satellites ?? []).map(String);
    const padX = 24;
    const fullW = W - padX * 2;
    const topCount = Math.ceil(sats.length / 2);
    const botCount = sats.length - topCount;

    const northY = ROOF_BOTTOM + 16;
    const satH = 108;
    const yardY = northY + satH + 12;
    const yardH = 166;
    const centerW = 340;
    const centerH = 112;
    const centerX = (W - centerW) / 2;
    const centerY = yardY + (yardH - centerH) / 2;
    const southY = yardY + yardH + 12;
    const cTone = resolveTone(hb.centerTone, 'rose');

    archLayers.push({
      type: 'courtyard',
      x: padX,
      y: yardY,
      w: fullW,
      h: yardH,
      cx: centerX,
      cy: centerY,
      cw: centerW,
      ch: centerH,
      tone: cTone,
      westLabel: hb.westHallLabel || '西回廊',
      eastLabel: hb.eastHallLabel || '东回廊',
    });

    setBox(String(hb.center), {
      x: centerX,
      y: centerY,
      w: centerW,
      h: centerH,
      tone: cTone,
      zoneLabel: hb.centerLabel || '中庭沙盘厅',
      isCenter: true,
    });

    const hasCustomLinks = Array.isArray(palace.links) && palace.links.length > 0;
    const placeWing = (
      ids: string[],
      y: number,
      defaultTone: PalaceTone,
      doorSide: PalaceDoorSide
    ) => {
      const n = Math.max(1, ids.length);
      const gap = 10;
      const cw = (fullW - gap * (n - 1)) / n;
      ids.forEach((id, i) => {
        const room = roomMap.get(id);
        const tone = resolveTone(room?.tone, defaultTone);
        const rx = padX + i * (cw + gap);
        setBox(id, {
          x: rx,
          y,
          w: cw,
          h: satH,
          tone,
          zoneLabel: room?.zone || '回廊厢房',
          doorSide,
        });
        if (!hasCustomLinks) {
          const sx = rx + cw / 2;
          const sy = doorSide === 'bottom' ? y + satH : y;
          const tx = centerX + (centerW / (n + 1)) * (i + 1);
          const ty = doorSide === 'bottom' ? centerY - 2 : centerY + centerH + 2;
          connectors.push({
            path: `M ${sx} ${sy} L ${sx} ${(sy + ty) / 2} L ${tx} ${(sy + ty) / 2} L ${tx} ${ty}`,
            tone,
            dashed: true,
          });
        }
      });
    };

    placeWing(sats.slice(0, topCount), northY, 'blue', 'bottom');
    if (botCount > 0) {
      placeWing(sats.slice(topCount), southY, 'emerald', 'top');
    }
    H = (botCount > 0 ? southY + satH : yardY + yardH) + 24;
  } else {
    // pipeline: 蛇形流水线 + 双轨传送带
    const padX = 24;
    const fullW = W - padX * 2;
    const gapX = 18;
    const gapY = 40;
    const cols = 3;
    const stages = (palace.pipeline?.order ?? rooms.map((r) => r.id)).map(String);
    const cellW = (fullW - gapX * (cols - 1)) / cols;
    const cellH = 108;
    const curY = ROOF_BOTTOM + 18;
    const paletteCycle: PalaceTone[] = ['amber', 'blue', 'cyan', 'rose', 'violet', 'emerald'];

    const trackPts: Array<{ x: number; y: number }> = [];
    stages.forEach((id, idx) => {
      const row = Math.floor(idx / cols);
      const colInRow = idx % cols;
      const reversed = row % 2 === 1;
      const col = reversed ? cols - 1 - colInRow : colInRow;
      const rx = padX + col * (cellW + gapX);
      const ry = curY + row * (cellH + gapY);
      const room = roomMap.get(id);
      const tone = resolveTone(room?.tone, paletteCycle[idx % paletteCycle.length]);
      const isLast = idx === stages.length - 1;
      const isRowTurn = colInRow === cols - 1 && !isLast;
      const doorSide: PalaceDoorSide | undefined = isLast
        ? undefined
        : isRowTurn
          ? 'bottom'
          : reversed
            ? 'left'
            : 'right';

      setBox(id, {
        x: rx,
        y: ry,
        w: cellW,
        h: cellH,
        tone,
        zoneLabel: `工位 ${idx + 1}`,
        doorSide,
      });
      trackPts.push({ x: rx + cellW / 2, y: ry + cellH / 2 });

      if (idx > 0) {
        const prevBox = boxes.get(stages[idx - 1]);
        if (prevBox) {
          const prevRow = Math.floor((idx - 1) / cols);
          if (row === prevRow) {
            const yMid = ry + cellH / 2;
            const x1 = reversed ? prevBox.x : prevBox.x + prevBox.w;
            const x2 = reversed ? rx + cellW + 2 : rx - 2;
            connectors.push({
              path: `M ${x1} ${yMid} L ${x2} ${yMid}`,
              tone,
              dashed: false,
            });
          } else {
            const xMid = rx + cellW / 2;
            connectors.push({
              path: `M ${xMid} ${prevBox.y + prevBox.h} L ${xMid} ${ry - 2}`,
              tone,
              dashed: false,
            });
          }
        }
      }
    });

    if (trackPts.length > 1) {
      archLayers.push({ type: 'track', points: trackPts });
    }
    const totalRows = Math.max(1, Math.ceil(stages.length / cols));
    H = curY + totalRows * cellH + (totalRows - 1) * gapY + 22;
  }

  // Fallback placement for any unplaced room (stacked cleanly below main blueprint)
  let fallbackY = H;
  let addedFallback = false;
  for (const room of rooms) {
    const id = String(room.id);
    if (!boxes.has(id)) {
      boxes.set(id, {
        x: 24,
        y: fallbackY,
        w: W - 48,
        h: 72,
        tone: resolveTone(room.tone, 'blue'),
        zoneLabel: room.zone || '',
      });
      fallbackY += 84;
      addedFallback = true;
    }
  }
  if (addedFallback) {
    H = fallbackY + 12;
  }

  const nodes: PalaceRoomLayout[] = rooms.map((room, index) => {
    const id = String(room.id);
    const box = boxes.get(id)!;
    const tone = room.tone ? resolveTone(room.tone, box.tone) : box.tone;
    return {
      roomId: id,
      index,
      x: box.x,
      y: box.y,
      width: box.w,
      height: box.h,
      cx: box.x + box.w / 2,
      cy: box.y + box.h / 2,
      tone,
      zoneLabel: room.zone || box.zoneLabel,
      ...(box.doorSide ? { doorSide: box.doorSide } : {}),
      ...(box.isCenter ? { isCenter: true } : {}),
      ...(room.scene ? { scene: room.scene } : {}),
      highlight: Boolean(room.highlight),
    };
  });

  const roomsById: Record<string, PalaceRoomLayout> = {};
  for (const node of nodes) {
    roomsById[node.roomId] = node;
  }

  // Custom labeled causal links with orthogonal routing & 2D pill collision avoidance
  const edges: PalaceEdgeLayout[] = [];
  const placedPills: PillRect[] = [];
  // 先将楼板过渡语的占位矩形纳入碰撞集合，避免因果连线标签盖住楼板文字
  for (const layer of archLayers) {
    if (layer.type === 'slab' && layer.label) {
      const sw = measureSlabPillWidth(layer.label, layer.w);
      if (sw > 0) {
        placedPills.push({
          x: layer.x + (layer.w - sw) / 2,
          y: layer.y - 10,
          w: sw,
          h: 20,
        });
      }
    }
  }
  const allRoomBoxes = Array.from(boxes.values());
  const bandCounts = new Map<number, number>();
  const bandOffsets = [0, -7, 7, -13, 13];

  for (const link of palace.links ?? []) {
    const base = routeLink(palace, link, boxes, W, H, 0, stackInfo);
    if (!base) continue;
    let routed = base;
    if (!stackInfo) {
      const bandKey = Math.round(base.ly / 22);
      const count = bandCounts.get(bandKey) ?? 0;
      bandCounts.set(bandKey, count + 1);
      routed =
        count === 0
          ? base
          : (routeLink(palace, link, boxes, W, H, bandOffsets[count % bandOffsets.length]) ?? base);
    }

    const edgeIndex = edges.length + 1;
    const shortLabel = link.label ? extractShortEdgeLabel(link.label) : '';
    let labelX = routed.lx;
    let labelY = routed.ly;
    let labelWidth = 0;
    let labelHeight = 0;
    let needsLeader = false;

    if (link.label) {
      const compactText = `${edgeIndex} · ${shortLabel}`;
      const textW = Math.max(44, Math.ceil(measureTextPx(compactText, 9.5)) + 16);
      const pill = placePillNonOverlapping(
        routed.lx,
        routed.ly,
        textW,
        PILL_HEIGHT,
        W,
        H,
        placedPills,
        allRoomBoxes
      );
      labelX = pill.x + pill.w / 2;
      labelY = pill.y + pill.h / 2;
      labelWidth = pill.w;
      labelHeight = pill.h;
      needsLeader = Math.hypot(labelX - routed.lx, labelY - routed.ly) > 14;
    }

    const fromId = String(link.from);
    const toId = String(link.to);
    const sourceTone = roomsById[fromId]?.tone ?? (link.tone ? resolveTone(link.tone) : undefined);

    edges.push({
      index: edgeIndex,
      from: fromId,
      to: toId,
      ...(link.label ? { label: link.label, shortLabel } : {}),
      ...(sourceTone ? { tone: sourceTone } : {}),
      dashed: link.dashed !== false,
      path: routed.path,
      anchorX: routed.lx,
      anchorY: routed.ly,
      labelX,
      labelY,
      labelWidth,
      labelHeight,
      needsLeader,
    });
  }

  return {
    width: W,
    height: H,
    layout,
    nodes,
    roomsById,
    archLayers,
    connectors,
    edges,
  };
}
