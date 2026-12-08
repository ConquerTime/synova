import assert from 'node:assert/strict';
import test from 'node:test';
import { computePalaceGeometry } from '../src/lib/kb/palace-geometry';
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
  palace.levels = [['overview'], ['ingest', 'index'], ['retrieve', 'rerank']];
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