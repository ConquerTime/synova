/**
 * 通用占位宫殿夹具：只使用「示例索引流水线」这一虚构领域，
 * 不含私有项目名、绝对路径或个人指标。
 */

import { palaceRoomWeakSpotKey } from '../../cli/src/lib/palace/schema.js';
import type { WeakSpotRecord } from '../../src/lib/kb/types';

export type FixtureLayout = 'stack' | 'wings' | 'hub' | 'pipeline';

export function fixturePalaceWeakSpot(
  palaceId: string,
  roomId: string,
  overrides: Partial<WeakSpotRecord> = {}
): WeakSpotRecord {
  const key = palaceRoomWeakSpotKey(palaceId, roomId);
  return {
    key,
    kind: 'palace-room',
    anchorId: key,
    titleSnapshot: `门厅总览台 · 核心架构权衡`,
    status: 'active',
    stuckCount: 1,
    markedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const ROOMS = [
  {
    id: 'overview',
    locusName: '门厅总览台',
    scene: 'scale',
    highlight: true,
    techTitle: '核心架构权衡',
    story: '下班回家先在门厅挂好外套，顺手看一眼今天的任务清单。',
    points: ['**要点一**：先采集再建立索引', '**要点二**：召回质量决定上限'],
    quizPrompt: '口述采集、索引与召回之间的取舍？',
  },
  {
    id: 'ingest',
    locusName: '装载码头',
    scene: 'gate',
    techTitle: '采集入口',
    story: '货车在码头排队卸货，每件货物先登记再入库。',
    points: ['**幂等**：同一来源重复采集不重复入库'],
    quizPrompt: '采集入口如何保证幂等？',
  },
  {
    id: 'index',
    locusName: '档案库房',
    scene: 'bookshelf',
    techTitle: '索引构建',
    story: '库房管理员按标签把档案放上货架，再誊写一张目录卡。',
    points: ['**增量索引**：只重建变更片段'],
    quizPrompt: '索引为什么选择增量构建？',
  },
  {
    id: 'retrieve',
    locusName: '检索前台',
    scene: 'radar',
    techTitle: '召回通道',
    story: '读者到前台报关键词，值班员先从目录卡里翻出候选。',
    points: ['**召回优先**：先保证不漏，再交给重排'],
    quizPrompt: '召回阶段为什么先放宽条件？',
  },
  {
    id: 'rerank',
    locusName: '复核岗亭',
    scene: 'magnifier',
    techTitle: '重排策略',
    story: '岗亭里的复核员逐份检查候选，把最相关的放到最上面。',
    points: ['**重排成本**：只对少量候选精排'],
    quizPrompt: '重排为什么不直接覆盖全量候选？',
  },
  {
    id: 'eval',
    locusName: '验收庭院',
    scene: 'ledger',
    techTitle: '离线评测',
    story: '庭院里的验收清单每天跑一遍，记录哪些环节退步了。',
    points: ['**离线回归**：固定样本防止指标漂移'],
    quizPrompt: '离线评测如何防止指标漂移？',
  },
];

const PLACEMENTS: Record<FixtureLayout, Record<string, unknown>> = {
  stack: {
    floors: [
      { badge: '5F', rooms: ['overview'] },
      { badge: '4F', rooms: ['ingest', 'index'] },
      { badge: '3F', rooms: ['retrieve', 'rerank'] },
      { badge: '2F', rooms: ['eval'] },
    ],
  },
  wings: {
    wings: {
      top: ['overview'],
      left: { label: '离线阶段', tone: 'cyan', rooms: ['ingest', 'index'] },
      right: { label: '在线阶段', tone: 'violet', rooms: ['retrieve', 'rerank'] },
      bottom: ['eval'],
    },
  },
  hub: {
    hub: {
      center: 'overview',
      satellites: ['ingest', 'index', 'retrieve', 'rerank', 'eval'],
    },
  },
  pipeline: {
    pipeline: {
      order: ['overview', 'ingest', 'index', 'retrieve', 'rerank', 'eval'],
    },
  },
};

export function basePalace(layout: FixtureLayout): Record<string, unknown> {
  return {
    version: 1,
    id: `demo-${layout}-palace`,
    title: '示例索引流水线宫殿',
    layout,
    // 放置对象必须深拷贝：拒绝行测试会原地改字段，浅展开会让突变跨测试泄漏。
    ...structuredClone(PLACEMENTS[layout]),
    links: [
      { from: 'ingest', to: 'index', label: '写入索引', tone: 'cyan' },
      { from: 'index', to: 'retrieve', label: '索引供召回', tone: 'violet' },
      { from: 'retrieve', to: 'rerank', label: '候选重排' },
      { from: 'rerank', to: 'eval', label: '结果评测' },
    ],
    rooms: ROOMS.map((room) => ({ ...room, points: [...room.points] })),
  };
}

export function palaceJson(layout: FixtureLayout): string {
  return JSON.stringify(basePalace(layout), null, 2);
}

export function palaceFence(
  layout: FixtureLayout,
  language: 'palace' | 'palace-json' = 'palace'
): string {
  return ['```' + language, palaceJson(layout), '```'].join('\n');
}

/** 包在更长的外层代码示例里，内部的 ```palace 不应被当成文档宫殿。 */
export function nestedPalaceSample(layout: FixtureLayout = 'wings'): string {
  return [
    '````markdown',
    '```palace',
    palaceJson(layout),
    '```',
    '````',
  ].join('\n');
}