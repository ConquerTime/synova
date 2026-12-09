import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computePalaceGeometry,
  extractShortEdgeLabel,
  measureSlabPillWidth,
} from '../src/lib/kb/palace-geometry';
import { PALACE_SCENES } from '../cli/src/lib/palace/schema.js';
import { palaceSceneLabel } from '../src/lib/kb/palace';
import type { Palace, PalaceLink } from '../src/lib/kb/types';
import { basePalace, type FixtureLayout } from './helpers/palace-fixtures';

function asPalace(layout: FixtureLayout): Palace {
  return basePalace(layout) as unknown as Palace;
}

test('every layout places all rooms on a fixed canvas with stable coordinates', () => {
  for (const layout of ['stack', 'wings', 'hub', 'pipeline'] as const) {
    const palace = asPalace(layout);
    const first = computePalaceGeometry(palace);
    const second = computePalaceGeometry(palace);

    assert.deepEqual(first, second, `${layout} 两次计算必须完全一致`);
    assert.equal(first.nodes.length, palace.rooms.length);
    assert.equal(first.edges.length, palace.links?.length ?? 0);

    for (const node of first.nodes) {
      assert.ok(node.x >= 0 && node.y >= 0, `${node.roomId} 坐标非负`);
      assert.ok(node.x + node.width <= first.width, `${node.roomId} 未超出右边界`);
      assert.ok(node.y + node.height <= first.height, `${node.roomId} 未超出下边界`);
    }

    for (const edge of first.edges) {
      assert.ok(Number.isFinite(edge.labelX));
      assert.ok(Number.isFinite(edge.labelY));
      assert.ok(edge.labelX > 0 && edge.labelX < first.width);
      assert.ok(edge.labelY > 0 && edge.labelY < first.height);
    }
  }
});

test('the four layouts produce visibly different room placement maps', () => {
  const signatures = (['stack', 'wings', 'hub', 'pipeline'] as const).map((layout) => {
    const geometry = computePalaceGeometry(asPalace(layout));
    return JSON.stringify(
      Object.fromEntries(
        geometry.nodes.map((node) => [node.roomId, [node.x, node.y]])
      )
    );
  });
  assert.equal(new Set(signatures).size, 4);
});

test('unplaced rooms are still placed deterministically', () => {
  const palace = asPalace('stack');
  palace.floors = [
    { rooms: ['overview'] },
    { rooms: ['ingest', 'index'] },
    { rooms: ['retrieve', 'rerank'] },
  ];
  const geometry = computePalaceGeometry(palace);
  assert.ok(geometry.roomsById.eval);
  assert.deepEqual(geometry, computePalaceGeometry(palace));
});

test('link labels avoid each other even when midpoints coincide', () => {
  const palace = asPalace('stack');
  palace.links = [
    { from: 'overview', to: 'ingest', label: '下行采集' },
    { from: 'ingest', to: 'overview', label: '回送总览' },
    { from: 'index', to: 'retrieve', label: '索引召回' },
  ] as PalaceLink[];
  const geometry = computePalaceGeometry(palace);
  assert.equal(geometry.edges.length, 3);

  const boxes = geometry.edges.map((edge) => ({
    left: edge.labelX - edge.labelWidth / 2,
    right: edge.labelX + edge.labelWidth / 2,
    top: edge.labelY - edge.labelHeight / 2,
    bottom: edge.labelY + edge.labelHeight / 2,
  }));
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const overlap =
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      assert.equal(overlap, false, `标签 ${i} 与 ${j} 重叠`);
    }
  }
});

test('highlight rooms and scene props are carried into the geometry', () => {
  const geometry = computePalaceGeometry(asPalace('wings'));
  assert.equal(geometry.roomsById.overview.highlight, true);
  assert.equal(geometry.roomsById.eval.highlight, false);
  for (const scene of PALACE_SCENES as string[]) {
    assert.ok(palaceSceneLabel(scene).length > 0);
  }
  const labels = (PALACE_SCENES as string[]).map((scene) => palaceSceneLabel(scene));
  assert.equal(new Set(labels).size, 16);
});

test('rooms never overlap each other across all four architectural layouts', () => {
  for (const layout of ['stack', 'wings', 'hub', 'pipeline'] as const) {
    const geometry = computePalaceGeometry(asPalace(layout));
    for (let i = 0; i < geometry.nodes.length; i += 1) {
      for (let j = i + 1; j < geometry.nodes.length; j += 1) {
        const a = geometry.nodes[i];
        const b = geometry.nodes[j];
        const overlap =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        assert.equal(
          overlap,
          false,
          `${layout}: 房间 ${a.roomId} 与 ${b.roomId} 重叠`
        );
      }
    }
  }
});

test('each layout emits its architectural layers and orthogonal link paths', () => {
  const stackPalace = asPalace('stack');
  stackPalace.pipes = [{ afterFloor: 0, tone: 'rose', label: '跨层因果管道 →' }];
  const stackGeom = computePalaceGeometry(stackPalace);
  assert.ok(stackGeom.archLayers.some((l) => l.type === 'rail'));
  assert.ok(stackGeom.archLayers.some((l) => l.type === 'slab' && l.label === '跨层因果管道 →'));
  assert.ok(stackGeom.archLayers.some((l) => l.type === 'stairwell'));

  const wingsGeom = computePalaceGeometry(asPalace('wings'));
  assert.equal(wingsGeom.archLayers.filter((l) => l.type === 'wingHeader').length, 2);
  assert.ok(wingsGeom.archLayers.some((l) => l.type === 'corridorShaft'));
  assert.ok(wingsGeom.connectors.length >= 3);

  const hubGeom = computePalaceGeometry(asPalace('hub'));
  assert.ok(hubGeom.archLayers.some((l) => l.type === 'courtyard'));
  assert.equal(hubGeom.roomsById.overview.isCenter, true);
  for (const edge of hubGeom.edges) {
    assert.ok(edge.path.startsWith('M '), 'hub 连线必须输出正交 SVG path');
  }

  const pipeGeom = computePalaceGeometry(asPalace('pipeline'));
  assert.ok(pipeGeom.archLayers.some((l) => l.type === 'track'));
  assert.equal(pipeGeom.connectors.length, 5);
});

test('compact edge labels avoid slab transition pills and carry 1-based indexes', () => {
  assert.equal(extractShortEdgeLabel('幂等：重试是常态，一单只办一次'), '幂等');
  assert.equal(extractShortEdgeLabel('锁：有失效窗口 -> 唯一索引兜底'), '锁');
  assert.equal(extractShortEdgeLabel('无冒号的长说明文字'), '无冒号的…');
  assert.equal(extractShortEdgeLabel('短标签'), '短标签');

  const palace = asPalace('stack');
  palace.pipes = [{ afterFloor: 0, tone: 'blue', label: '楼层主流程过渡说明 →' }];
  palace.links = [
    { from: 'overview', to: 'ingest', label: '幂等：重试是常态，一单只办一次', tone: 'amber' },
    { from: 'overview', to: 'index', label: '容量：便宜台阶先走完，拆库最后', tone: 'emerald' },
  ] as PalaceLink[];

  const geometry = computePalaceGeometry(palace);
  const slab = geometry.archLayers.find(
    (layer) => layer.type === 'slab' && layer.label === '楼层主流程过渡说明 →'
  );
  assert.ok(slab && slab.type === 'slab');
  const slabW = measureSlabPillWidth(slab.label, slab.w);
  const slabBox = {
    left: slab.x + (slab.w - slabW) / 2,
    right: slab.x + (slab.w + slabW) / 2,
    top: slab.y - 10,
    bottom: slab.y + 10,
  };

  geometry.edges.forEach((edge, i) => {
    assert.equal(edge.index, i + 1);
    assert.equal(
      edge.tone,
      geometry.roomsById[edge.from].tone,
      `连线 ${edge.index} 的颜色应与出发房间一致`
    );
    assert.ok(edge.shortLabel && edge.shortLabel.length <= 5);
    const pillBox = {
      left: edge.labelX - edge.labelWidth / 2,
      right: edge.labelX + edge.labelWidth / 2,
      top: edge.labelY - edge.labelHeight / 2,
      bottom: edge.labelY + edge.labelHeight / 2,
    };
    const overlapSlab =
      pillBox.left < slabBox.right &&
      slabBox.left < pillBox.right &&
      pillBox.top < slabBox.bottom &&
      slabBox.top < pillBox.bottom;
    assert.equal(overlapSlab, false, `连线标签 ${edge.index} 不应与楼板过渡标签重叠`);
  });
});

function parseOrthogonalSegments(path: string): Array<[number, number, number, number]> {
  const pts: Array<[number, number]> = [];
  const re = /[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(path)) !== null) {
    pts.push([Number(match[1]), Number(match[2])]);
  }
  const segs: Array<[number, number, number, number]> = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    segs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
  }
  return segs;
}

function segmentCrossesBoxInterior(
  seg: [number, number, number, number],
  box: { x: number; y: number; width: number; height: number }
): boolean {
  const [x1, y1, x2, y2] = seg;
  const eps = 1;
  const minX = box.x + eps;
  const maxX = box.x + box.width - eps;
  const minY = box.y + eps;
  const maxY = box.y + box.height - eps;

  if (Math.abs(x1 - x2) < 0.01) {
    // 垂直线段
    const lo = Math.min(y1, y2);
    const hi = Math.max(y1, y2);
    return x1 > minX && x1 < maxX && hi > minY && lo < maxY;
  }
  if (Math.abs(y1 - y2) < 0.01) {
    // 水平线段
    const lo = Math.min(x1, x2);
    const hi = Math.max(x1, x2);
    return y1 > minY && y1 < maxY && hi > minX && lo < maxX;
  }
  return false;
}

test('stack layout routes cross-floor links through corridors and stairwell with zero room crossings', () => {
  const palace = asPalace('stack');
  palace.floors = [
    { badge: '4F', title: '顶层', tone: 'amber', rooms: ['overview'] },
    { badge: '3F', title: '中上', tone: 'violet', rooms: ['ingest', 'index'] },
    { badge: '2F', title: '中下', tone: 'blue', rooms: ['retrieve', 'rerank'] },
    { badge: '1F', title: '底层', tone: 'rose', rooms: ['eval'] },
  ];
  palace.pipes = [
    { afterFloor: 0, tone: 'blue', label: '顶层到中上过渡 →' },
    { afterFloor: 2, tone: 'rose', label: '中下到底层过渡 ↓' },
  ];
  palace.links = [
    { from: 'overview', to: 'eval', label: '跨三层下行：走楼梯井' },
    { from: 'eval', to: 'overview', label: '跨三层上行：回溯顶层' },
    { from: 'ingest', to: 'rerank', label: '相邻层斜连：走楼层走廊' },
    { from: 'ingest', to: 'index', label: '同层横向：走相邻走廊' },
  ] as PalaceLink[];

  const geometry = computePalaceGeometry(palace);
  const stairwell = geometry.archLayers.find((layer) => layer.type === 'stairwell');
  assert.ok(stairwell && stairwell.type === 'stairwell');

  const shaftXs: number[] = [];
  for (const edge of geometry.edges) {
    const segs = parseOrthogonalSegments(edge.path);
    assert.ok(segs.length >= 3, `连线 ${edge.index} 应为正交多段线`);
    for (const seg of segs) {
      for (const node of geometry.nodes) {
        assert.equal(
          segmentCrossesBoxInterior(seg, node),
          false,
          `连线 ${edge.index} (${edge.from} -> ${edge.to}) 不得穿过房间 ${node.roomId}`
        );
      }
      if (Math.abs(seg[0] - seg[2]) < 0.01 && seg[0] >= stairwell.x && seg[0] <= stairwell.x + stairwell.w) {
        shaftXs.push(seg[0]);
      }
    }
  }

  // 两条跨多层连线均应进入楼梯井，且分配到不同垂直轨道
  assert.equal(shaftXs.length, 2);
  assert.notEqual(shaftXs[0], shaftXs[1]);
});