import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as queueCore from '../cli/src/lib/revision-queue/core.js';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

function makeKb(): string {
  return makeTempKb('sb-study-queue-', {
    'wiki/demo/01.md': '# 一\n\n## 小节一\n\n正文内容。\n',
  });
}

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    channel: 'doc-reader',
    relPath: 'wiki/demo/01.md',
    note: '这里为什么先标红再消红？',
    ...overrides,
  };
}

test('kind / planId 归一：新条目保留，旧条目缺省为 revision + null', () => {
  const kbRoot = makeKb();
  try {
    const queue = queueCore.emptyQueue();
    const created = queueCore.addRevisionItem(queue, {
      ...baseInput(),
      kind: 'question',
      planId: 'spaces/study-plans/demo',
      intent: 'explain',
      anchor: { kind: 'section', heading: '小节一' },
    });
    assert.equal(created.item.kind, 'question');
    assert.equal(created.item.planId, 'spaces/study-plans/demo');
    assert.equal(created.item.intent, 'explain');

    // Simulate a legacy queue file that predates kind/planId.
    const legacyItem = {
      id: 'rq_legacy',
      channel: 'doc-reader',
      relPath: 'wiki/demo/01.md',
      layer: 'wiki',
      docKind: 'md',
      anchor: { kind: 'document' },
      targetPath: null,
      intent: 'deepen',
      note: '旧修订项',
      aiSnapshot: null,
      dedupeKey: null,
      status: 'open',
      changeSummary: null,
      changedFiles: [],
      history: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      closedAt: null,
    };
    fs.mkdirSync(path.join(kbRoot, '.kb'), { recursive: true });
    fs.writeFileSync(
      path.join(kbRoot, '.kb', 'revision-queue.json'),
      JSON.stringify({ version: 1, updatedAt: '', items: [legacyItem] }, null, 2),
      'utf8'
    );
    const loaded = queueCore.loadQueueFile(kbRoot);
    const normalized = loaded.queue.items[0];
    assert.equal(normalized.kind, 'revision');
    assert.equal(normalized.planId, null);
  } finally {
    removeTempKb(kbRoot);
  }
});

test('queue 过滤支持 kind 与 planId', () => {
  const queue = queueCore.emptyQueue();
  queueCore.addRevisionItem(queue, { ...baseInput(), kind: 'question', planId: 'p1' });
  queueCore.addRevisionItem(queue, { ...baseInput(), kind: 'note', planId: 'p1' });
  queueCore.addRevisionItem(queue, { ...baseInput(), kind: 'revision' });
  assert.equal(queueCore.filterRevisionItems(queue.items, { kind: 'question' }).length, 1);
  assert.equal(queueCore.filterRevisionItems(queue.items, { kind: 'question,note' }).length, 2);
  assert.equal(queueCore.filterRevisionItems(queue.items, { planId: 'p1' }).length, 2);
  assert.equal(queueCore.filterRevisionItems(queue.items, { kind: 'revision' }).length, 1);
});

test('伴学上下文包包含计划/阶段/锚点/护栏与 CLI 回写提示，并按计划分组', () => {
  const queue = queueCore.emptyQueue();
  const question = queueCore.addRevisionItem(queue, {
    ...baseInput(),
    kind: 'question',
    planId: 'spaces/study-plans/demo',
    intent: 'analogy',
    anchor: {
      kind: 'selection',
      quote: '先标红再消红',
      heading: '小节一',
      contextBefore: '前文',
      contextAfter: '后文',
    },
  }).item;

  const prompt = queueCore.renderStudyBatchContext([
    {
      item: question,
      meta: {
        planId: 'spaces/study-plans/demo',
        planTitle: '示例学习计划',
        stageTitle: '阶段一：基础',
        journal: '../../self/journal/demo.md',
        labRef: 'lab/example-starter',
        docTitle: '示例文档',
      },
    },
  ]);

  assert.match(prompt, /伴学条目 rq_/);
  assert.match(prompt, /伴学疑问/);
  assert.match(prompt, /学习计划：示例学习计划/);
  assert.match(prompt, /当前阶段：阶段一：基础/);
  assert.match(prompt, /学习日志：`\.\.\/\.\.\/self\/journal\/demo\.md`/);
  assert.match(prompt, /实验仓逻辑名：`lab\/example-starter`/);
  assert.match(prompt, /源文档：`wiki\/demo\/01\.md`/);
  assert.match(prompt, /正文选区摘录「先标红再消红」/);
  assert.match(prompt, /上文：前文/);
  assert.match(prompt, /下文：后文/);
  assert.match(prompt, /伴学意图：求类比对比/);
  assert.match(prompt, /用户疑问：这里为什么先标红再消红？/);
  assert.match(prompt, /synova queue apply rq_/);
  assert.match(prompt, /synova plan check spaces\/study-plans\/demo --doc wiki\/demo\/01\.md --status learned/);
  assert.match(prompt, /不要手工编辑 `\.kb\/`/);
});

test('空伴学上下文包返回提示而不是空字符串', () => {
  assert.equal(queueCore.renderStudyBatchContext([]), '当前没有可交接的伴学条目。');
});
test('答疑类意图的伴学上下文只回答且不改文档，pitfall-note 不套禁改', () => {
  const noEdit = /只回答，不要修改任何文档/;
  let explainItem: any = null;
  for (const intent of ['explain', 'analogy', 'practice', 'check-understanding']) {
    const item = queueCore.addRevisionItem(queueCore.emptyQueue(), {
      ...baseInput(),
      kind: 'question',
      intent,
    }).item;
    if (intent === 'explain') explainItem = item;
    const context = queueCore.renderStudyBatchContext([{ item }]);
    assert.match(context, noEdit, intent);
    assert.match(
      context,
      new RegExp(`synova queue apply ${item.id} --summary "<回答了什么>"`),
      intent
    );
    assert.doesNotMatch(context, /只修改目标文档/, intent);
  }

  const pitfall = queueCore.addRevisionItem(queueCore.emptyQueue(), {
    ...baseInput(),
    kind: 'note',
    intent: 'pitfall-note',
  }).item;
  const pitfallContext = queueCore.renderStudyBatchContext([{ item: pitfall }]);
  assert.doesNotMatch(pitfallContext, noEdit);

  const mixed = queueCore.renderStudyBatchContext([
    { item: explainItem },
    { item: pitfall },
  ]);
  assert.equal((mixed.match(/^- 只回答，不要修改任何文档/gm) ?? []).length, 1);
  assert.match(mixed, /这四类意图只回答，不要修改任何文档/);
});

test('四条答疑意图组成的伴学批量：每条都禁改且整批只加一句纪律', () => {
  const items = ['explain', 'analogy', 'practice', 'check-understanding'].map((intent) =>
    queueCore.addRevisionItem(queueCore.emptyQueue(), {
      ...baseInput(),
      kind: 'question',
      intent,
    }).item
  );
  const batch = queueCore.renderStudyBatchContext(items.map((item) => ({ item })));
  assert.equal((batch.match(/^- 只回答，不要修改任何文档/gm) ?? []).length, 4);
  assert.match(batch, /这四类意图只回答，不要修改任何文档/);
});
