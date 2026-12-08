import type {
  Palace,
  PalaceLayout,
  PalaceScene,
} from './types';

/**
 * 宫殿蓝图几何：纯函数、无 DOM、无随机。
 * 同一份 Palace 永远得到同样的房间坐标与连线标签位置，
 * 因此 Node 测试可以直接断言坐标而不用浏览器。
 */

export interface PalaceRoomLayout {
  roomId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  scene: PalaceScene;
  highlight: boolean;
}

export interface PalaceEdgeLayout {
  from: string;
  to: string;
  label?: string;
  tone?: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
  labelWidth: number;
  labelHeight: number;
}

export interface PalaceGeometry {
  width: number;
  height: number;
  layout: PalaceLayout;
  nodes: PalaceRoomLayout[];
  roomsById: Record<string, PalaceRoomLayout>;
  edges: PalaceEdgeLayout[];
}

export const PALACE_CANVAS_WIDTH = 960;
export const PALACE_CANVAS_HEIGHT = 640;

const PAD = 48;
const NODE_W = 128;
const NODE_H = 64;
const FALLBACK_ROW_H = 96;
const LABEL_H = 20;
const LABEL_GAP = 8;

interface Point {
  x: number;
  y: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function placeRow(
  row: string[],
  cy: number,
  place: (roomId: string, cx: number, cy: number) => void
) {
  if (row.length === 0) return;
  const usable = PALACE_CANVAS_WIDTH - PAD * 2;
  const cellW = usable / row.length;
  row.forEach((roomId, index) => {
    place(roomId, PAD + cellW * (index + 0.5), cy);
  });
}

function placeColumn(
  column: string[],
  cx: number,
  top: number,
  bottom: number,
  place: (roomId: string, cx: number, cy: number) => void
) {
  if (column.length === 0) return;
  column.forEach((roomId, index) => {
    const ratio = column.length === 1 ? 0.5 : index / (column.length - 1);
    place(roomId, cx, top + (bottom - top) * ratio);
  });
}

function pointOnRect(t: number, left: number, top: number, right: number, bottom: number): Point {
  const width = right - left;
  const height = bottom - top;
  const perimeter = 2 * (width + height);
  let distance = ((t % 1) + 1) % 1 * perimeter;
  if (distance <= width) return { x: left + distance, y: top };
  distance -= width;
  if (distance <= height) return { x: right, y: top + distance };
  distance -= height;
  if (distance <= width) return { x: right - distance, y: bottom };
  distance -= width;
  return { x: left, y: bottom - distance };
}

function collectCenters(
  palace: Palace
): Map<string, Point> {
  const centers = new Map<string, Point>();
  const roomIds = new Set(palace.rooms.map((room) => room.id));
  const place = (roomId: string, cx: number, cy: number) => {
    if (!roomIds.has(roomId) || centers.has(roomId)) return;
    centers.set(roomId, { x: cx, y: cy });
  };

  const groups =
    palace.layout === 'stack'
      ? palace.levels ?? []
      : palace.layout === 'pipeline'
        ? palace.stages ?? []
        : [];

  const placedIds = new Set<string>();
  if (palace.layout === 'stack' || palace.layout === 'pipeline') {
    groups.forEach((row) => row.forEach((roomId) => placedIds.add(roomId)));
  }
  if (palace.layout === 'wings') {
    const wings = palace.wings ?? {};
    for (const roomId of wings.top ?? []) placedIds.add(roomId);
    for (const roomId of wings.bottom ?? []) placedIds.add(roomId);
    for (const side of [wings.left, wings.right]) {
      for (const roomId of side?.rooms ?? []) placedIds.add(roomId);
    }
  }
  if (palace.layout === 'hub') {
    for (const roomId of palace.hub?.core ?? []) placedIds.add(roomId);
    for (const roomId of palace.hub?.ring ?? []) placedIds.add(roomId);
  }

  const fallback = palace.rooms
    .filter((room) => !placedIds.has(room.id))
    .map((room) => room.id);
  const mainBottom =
    PALACE_CANVAS_HEIGHT - PAD - (fallback.length > 0 ? FALLBACK_ROW_H : 0);

  if (palace.layout === 'stack' && groups.length > 0) {
    const rowH = (mainBottom - PAD) / groups.length;
    groups.forEach((row, index) => {
      placeRow(row, PAD + rowH * (index + 0.5), place);
    });
  } else if (palace.layout === 'pipeline' && groups.length > 0) {
    const rowH = (mainBottom - PAD) / groups.length;
    groups.forEach((row, index) => {
      // 蛇形：奇数排反向，视觉上首尾相接。
      const ordered = index % 2 === 1 ? [...row].reverse() : row;
      placeRow(ordered, PAD + rowH * (index + 0.5), place);
    });
  } else if (palace.layout === 'wings') {
    const wings = palace.wings ?? {};
    const top = wings.top ?? [];
    const bottom = wings.bottom ?? [];
    const left = wings.left?.rooms ?? [];
    const right = wings.right?.rooms ?? [];
    const topCy = PAD + NODE_H / 2 + 10;
    const bottomCy = mainBottom - NODE_H / 2 - 10;
    placeRow(top, topCy, place);
    placeRow(bottom, bottomCy, place);
    const columnTop = top.length > 0 ? topCy + NODE_H + 16 : PAD + NODE_H / 2 + 10;
    const columnBottom =
      bottom.length > 0 ? bottomCy - NODE_H - 16 : mainBottom - NODE_H / 2 - 10;
    placeColumn(left, PAD + NODE_W / 2 + 8, columnTop, columnBottom, place);
    placeColumn(
      right,
      PALACE_CANVAS_WIDTH - PAD - NODE_W / 2 - 8,
      columnTop,
      columnBottom,
      place
    );
  } else if (palace.layout === 'hub') {
    const core = palace.hub?.core ?? [];
    const ring = palace.hub?.ring ?? [];
    const centerY = (PAD + mainBottom) / 2;
    if (core.length > 0) {
      const cellW = Math.min(190, (PALACE_CANVAS_WIDTH - PAD * 2) / core.length);
      const startX = PALACE_CANVAS_WIDTH / 2 - (cellW * core.length) / 2;
      core.forEach((roomId, index) => {
        place(roomId, startX + cellW * (index + 0.5), centerY);
      });
    }
    const inset = NODE_W / 2 + 24;
    const left = PAD + 8;
    const top = PAD + 8;
    const right = PALACE_CANVAS_WIDTH - PAD - 8;
    const bottom = mainBottom - 8;
    ring.forEach((roomId, index) => {
      const point = pointOnRect(
        (index + 0.5) / Math.max(1, ring.length),
        left + inset,
        top + inset,
        right - inset,
        bottom - inset
      );
      place(roomId, point.x, point.y);
    });
  }

  if (fallback.length > 0) {
    placeRow(
      fallback,
      PALACE_CANVAS_HEIGHT - PAD - NODE_H / 2,
      place
    );
  }

  return centers;
}

function borderPoint(from: PalaceRoomLayout, to: PalaceRoomLayout): Point {
  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;
  if (dx === 0 && dy === 0) return { x: from.cx, y: from.cy };
  const halfW = from.width / 2 + 2;
  const halfH = from.height / 2 + 2;
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : halfW / Math.abs(dx);
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : halfH / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: from.cx + dx * t, y: from.cy + dy * t };
}

interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return (
    a.left < b.right &&
    b.left < a.right &&
    a.top < b.bottom &&
    b.top < a.bottom
  );
}

function placeLabel(
  midX: number,
  midY: number,
  width: number,
  placed: LabelBox[]
): { x: number; y: number; box: LabelBox } {
  const halfW = width / 2;
  const halfH = LABEL_H / 2;
  const clampedX = clamp(midX, halfW + 2, PALACE_CANVAS_WIDTH - halfW - 2);
  const baseY = clamp(midY, halfH + 2, PALACE_CANVAS_HEIGHT - halfH - 2);

  for (let step = 0; step < 60; step += 1) {
    const direction = step % 2 === 1 ? 1 : -1;
    const distance = Math.ceil(step / 2) * (LABEL_H + LABEL_GAP);
    const xOffset = Math.floor(step / 8) * 24 * direction;
    const x = clamp(
      clampedX + xOffset,
      halfW + 2,
      PALACE_CANVAS_WIDTH - halfW - 2
    );
    const y = clamp(baseY + distance * direction, halfH + 2, PALACE_CANVAS_HEIGHT - halfH - 2);
    const box: LabelBox = {
      left: x - halfW,
      right: x + halfW,
      top: y - halfH,
      bottom: y + halfH,
    };
    if (!placed.some((other) => boxesOverlap(box, other))) {
      return { x, y, box };
    }
  }

  const box: LabelBox = {
    left: clampedX - halfW,
    right: clampedX + halfW,
    top: baseY - halfH,
    bottom: baseY + halfH,
  };
  return { x: clampedX, y: baseY, box };
}

export function computePalaceGeometry(palace: Palace): PalaceGeometry {
  const centers = collectCenters(palace);

  const nodes: PalaceRoomLayout[] = palace.rooms.map((room, index) => {
    const fallbackPoint = {
      x: PAD + NODE_W / 2 + index * 12,
      y: PALACE_CANVAS_HEIGHT - PAD - NODE_H / 2,
    };
    const center = centers.get(room.id) ?? fallbackPoint;
    const x = clamp(center.x - NODE_W / 2, 4, PALACE_CANVAS_WIDTH - NODE_W - 4);
    const y = clamp(center.y - NODE_H / 2, 4, PALACE_CANVAS_HEIGHT - NODE_H - 4);
    return {
      roomId: room.id,
      x,
      y,
      width: NODE_W,
      height: NODE_H,
      cx: x + NODE_W / 2,
      cy: y + NODE_H / 2,
      scene: room.scene,
      highlight: Boolean(room.highlight),
    };
  });

  const roomsById: Record<string, PalaceRoomLayout> = {};
  for (const node of nodes) roomsById[node.roomId] = node;

  const placedLabels: LabelBox[] = [];
  const edges: PalaceEdgeLayout[] = [];
  for (const link of palace.links ?? []) {
    const from = roomsById[link.from];
    const to = roomsById[link.to];
    if (!from || !to) continue;
    const start = borderPoint(from, to);
    const end = borderPoint(to, from);
    const label = link.label ?? '';
    const width = Math.max(44, label.length * 12 + 16);
    const labelPos = placeLabel(
      (start.x + end.x) / 2,
      (start.y + end.y) / 2 - LABEL_H,
      width,
      placedLabels
    );
    placedLabels.push(labelPos.box);
    edges.push({
      from: link.from,
      to: link.to,
      ...(link.label ? { label: link.label } : {}),
      ...(link.tone ? { tone: link.tone } : {}),
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      labelX: labelPos.x,
      labelY: labelPos.y,
      labelWidth: width,
      labelHeight: LABEL_H,
    });
  }

  return {
    width: PALACE_CANVAS_WIDTH,
    height: PALACE_CANVAS_HEIGHT,
    layout: palace.layout,
    nodes,
    roomsById,
    edges,
  };
}