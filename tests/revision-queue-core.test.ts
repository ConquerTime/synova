import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as queueCore from '../cli/src/lib/revision-queue/core.js';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

const { RevisionQueueError } = queueCore;

function makeKb(): string {
  return makeTempKb('sb-revision-core-', {
    'sources/articles/raw.md': '# 原始资料\n\n外部文章正文。\n',
    'sources/articles/archive.html': '<html><body><p>归档资料</p></body></html>\n',
    'wiki/topic/note.md': '# 主题笔记\n\n## 小节一\n\n正文内容。\n',
    'self/projects/demo.md': '# 示例项目\n\n个人经历口径。\n',
    'spaces/plans/demo.md': '# 示例计划\n\n场景投影。\n',
  });
}

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    channel: 'cli',
    relPath: 'wiki/topic/note.md',
    note: '补一段对比说明',
    ...overrides,
  };
}

function expectQueueError(fn: () => unknown, code: string): void {
  assert.throws(fn, (err: unknown) => err instanceof RevisionQueueError && err.code === code);
}

test('四层路径与锚点护栏：sources 提炼语义、HTML 整篇、self 防编造、studio 与越界拒绝', () => {
  const sources = queueCore.validateRevisionInput(
    baseInput({
      relPath: 'sources/articles/raw.md',
      anchor: { kind: 'section', heading: '小节一' },
      targetPath: 'wiki/topic/distilled.md',
    })
  );
  assert.equal(sources.layer, 'sources');
  assert.equal(sources.docKind, 'md');
  assert.equal(sources.targetPath, 'wiki/topic/distilled.md');
  assert.deepEqual(queueCore.guardrailsForItem({ layer: 'sources', docKind: 'md' }), {
    readOnlySource: true,
    digestIntoWiki: true,
    htmlDocumentOnly: false,
    noFabrication: false,
  });

  const html = queueCore.validateRevisionInput(
    baseInput({ relPath: 'sources/articles/archive.html' })
  );
  assert.equal(html.anchor.kind, 'document');
  assert.equal(
    queueCore.guardrailsForItem({ layer: 'sources', docKind: 'html' }).htmlDocumentOnly,
    true
  );

  expectQueueError(
    () =>
      queueCore.validateRevisionInput(
        baseInput({
          relPath: 'sources/articles/archive.html',
          anchor: { kind: 'selection', quote: '归档' },
        })
      ),
    'invalid-anchor'
  );

  const self = queueCore.validateRevisionInput(
    baseInput({ relPath: 'self/projects/demo.md' })
  );
  assert.equal(
    queueCore.guardrailsForItem({ layer: self.layer, docKind: self.docKind }).noFabrication,
    true
  );

  expectQueueError(
    () => queueCore.validateRevisionInput(baseInput({ relPath: 'studio/private/x.md' })),
    'invalid-path'
  );
  expectQueueError(
    () => queueCore.validateRevisionInput(baseInput({ relPath: '../outside.md' })),
    'invalid-path'
  );
  expectQueueError(
    () => queueCore.validateRevisionInput(baseInput({ relPath: '/etc/passwd.md' })),
    'invalid-path'
  );
  expectQueueError(
    () => queueCore.validateRevisionInput(baseInput({ relPath: 'unknown/x.md' })),
    'invalid-path'
  );
  expectQueueError(
    () => queueCore.validateRevisionInput(baseInput({ relPath: 'wiki/topic/note.txt' })),
    'invalid-path'
  );
  expectQueueError(
    () => queueCore.validateRevisionInput(baseInput({ relPath: 'wiki/topic/note.md', targetPath: 'self/x.md' })),
    'invalid-target'
  );
  expectQueueError(
    () => queueCore.validateRevisionInput(baseInput({ relPath: 'sources/articles/raw.md', targetPath: '../wiki/x.md' })),
    'invalid-target'
  );
  expectQueueError(
    () => queueCore.validateRevisionInput(baseInput({ relPath: 'sources/articles/raw.md', targetPath: 'wiki/../self/x.md' })),
    'invalid-target'
  );
});

test('完整状态机流转与非法跳转拒绝', () => {
  let queue: any = queueCore.emptyQueue();
  const created = queueCore.addRevisionItem(queue, baseInput(), new Date('2026-01-01T00:00:00Z'));
  queue = created.queue;
  const id = created.item.id;
  assert.equal(created.item.status, 'open');

  queue = queueCore.transitionRevisionItem(queue, id, 'ask', { question: '这里的数字来源？' }).queue;
  assert.equal(queue.items[0].status, 'needs-info');
  assert.equal(queue.items[0].history.at(-1).text, '这里的数字来源？');

  queue = queueCore.transitionRevisionItem(queue, id, 'reply', { reply: '来自实测环境。' }).queue;
  assert.equal(queue.items[0].status, 'open');

  queue = queueCore.transitionRevisionItem(queue, id, 'apply', {
    summary: '补充了对比表',
    files: ['wiki/topic/note.md'],
  }).queue;
  assert.equal(queue.items[0].status, 'applied');
  assert.equal(queue.items[0].changeSummary, '补充了对比表');
  assert.deepEqual(queue.items[0].changedFiles, ['wiki/topic/note.md']);

  expectQueueError(
    () => queueCore.transitionRevisionItem(queue, id, 'ask', { question: '越级追问' }),
    'invalid-transition'
  );

  queue = queueCore.transitionRevisionItem(queue, id, 'reject', { comment: '对比表还差边界条件' }).queue;
  assert.equal(queue.items[0].status, 'open');
  assert.equal(queue.items[0].changeSummary, null);
  assert.equal(queue.items[0].history.at(-1).type, 'rejected');

  queue = queueCore.transitionRevisionItem(queue, id, 'apply', {
    summary: '补齐边界条件',
    files: ['wiki/topic/note.md'],
  }).queue;
  queue = queueCore.transitionRevisionItem(queue, id, 'accept').queue;
  assert.equal(queue.items[0].status, 'resolved');
  assert.ok(queue.items[0].closedAt);

  expectQueueError(
    () => queueCore.transitionRevisionItem(queue, id, 'dismiss'),
    'invalid-transition'
  );

  queue = queueCore.transitionRevisionItem(queue, id, 'restore').queue;
  assert.equal(queue.items[0].status, 'open');
  assert.equal(queue.items[0].closedAt, null);

  // open → resolved is reserved for the copy-prompt manual-close fallback.
  expectQueueError(
    () => queueCore.transitionRevisionItem(queue, id, 'accept'),
    'invalid-transition'
  );

  queue = queueCore.transitionRevisionItem(queue, id, 'manual-close', { comment: '无 CLI 场景手动关闭' }).queue;
  assert.equal(queue.items[0].status, 'resolved');

  // A second item exercises needs-info → dismissed and restore.
  const second = queueCore.addRevisionItem(queue, baseInput({ note: '第二条' }), new Date('2026-01-02T00:00:00Z'));
  queue = second.queue;
  queue = queueCore.transitionRevisionItem(queue, second.item.id, 'ask', { question: '哪一处？' }).queue;
  queue = queueCore.transitionRevisionItem(queue, second.item.id, 'dismiss').queue;
  assert.equal(queue.items.find((item: { id: string }) => item.id === second.item.id)?.status, 'dismissed');
  queue = queueCore.transitionRevisionItem(queue, second.item.id, 'restore').queue;
  assert.equal(queue.items.find((item: { id: string }) => item.id === second.item.id)?.status, 'open');
});

test('apply 的改动文件必须是四层内合法相对路径', () => {
  let queue: any = queueCore.emptyQueue();
  const created = queueCore.addRevisionItem(queue, baseInput(), new Date('2026-01-01T00:00:00Z'));
  queue = created.queue;
  const id = created.item.id;

  for (const file of ['/abs/path.md', '../outside.md', 'studio/private/x.md', 'unknown/x.md', 'wiki/../self/x.md']) {
    expectQueueError(
      () =>
        queueCore.transitionRevisionItem(queue, id, 'apply', {
          summary: '非法文件',
          files: [file],
        }),
      'invalid-file'
    );
    assert.equal(queue.items[0].status, 'open', '非法文件不得推进状态');
    assert.deepEqual(queue.items[0].changedFiles, []);
  }

  const applied = queueCore.transitionRevisionItem(queue, id, 'apply', {
    summary: '合法改动',
    files: ['wiki/topic/note.md', 'sources/articles/raw.md', 'sources/articles/archive.html'],
  }).queue;
  assert.equal(applied.items[0].status, 'applied');
  assert.deepEqual(applied.items[0].changedFiles, [
    'wiki/topic/note.md',
    'sources/articles/raw.md',
    'sources/articles/archive.html',
  ]);
});

test('健康台账去重键只压制重复异常，普通捕获允许同文档多条并存', () => {
  let queue: any = queueCore.emptyQueue();
  const first = queueCore.addRevisionItem(
    queue,
    baseInput({ channel: 'health-ledger', dedupeKey: 'broken:wiki/topic/note:../missing.md' })
  );
  queue = first.queue;
  const again = queueCore.addRevisionItem(
    queue,
    baseInput({ channel: 'health-ledger', dedupeKey: 'broken:wiki/topic/note:../missing.md' })
  );
  queue = again.queue;
  assert.equal(again.deduped, true);
  assert.equal(again.item.id, first.item.id);
  assert.equal(queue.items.length, 1);

  const a = queueCore.addRevisionItem(queue, baseInput({ note: '独立意图 A' }));
  queue = a.queue;
  const b = queueCore.addRevisionItem(queue, baseInput({ note: '独立意图 B' }));
  queue = b.queue;
  assert.equal(b.deduped, false);
  assert.equal(queue.items.length, 3);

  // Closed items no longer block a fresh health-ledger item.
  queue = queueCore.transitionRevisionItem(queue, first.item.id, 'dismiss').queue;
  const fresh = queueCore.addRevisionItem(
    queue,
    baseInput({ channel: 'health-ledger', dedupeKey: 'broken:wiki/topic/note:../missing.md' })
  );
  assert.equal(fresh.deduped, false);
});

test('已关闭项按 30 天 / 100 条裁剪，并支持手动清空', () => {
  const now = new Date('2026-03-01T00:00:00Z');
  const queue: any = queueCore.emptyQueue(now);
  const open = queueCore.addRevisionItem(queue, baseInput({ note: '活跃项' }), now);
  queueCore.transitionRevisionItem(queue, open.item.id, 'ask', { question: '？' }, now);

  const addClosed = (index: number, closedAt: string) => {
    const created = queueCore.addRevisionItem(
      queue,
      baseInput({ note: `已关闭 ${index}` }),
      new Date(closedAt)
    );
    const item = queue.items.find((candidate: { id: string }) => candidate.id === created.item.id);
    item.status = 'resolved';
    item.closedAt = closedAt;
  };

  // 110 recent closed items: only the newest 100 survive.
  for (let i = 0; i < 110; i += 1) {
    const closedAt = new Date(now.getTime() - i * 60 * 1000).toISOString();
    addClosed(i, closedAt);
  }
  // 5 stale closed items: dropped by the 30-day window.
  for (let i = 0; i < 5; i += 1) {
    addClosed(1000 + i, new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000).toISOString());
  }

  const pruned = queueCore.pruneClosedItems(queue, now);
  assert.ok(pruned.pruned >= 15);
  const closed = pruned.queue.items.filter((item: { status: string }) => item.status === 'resolved');
  assert.equal(closed.length, 100);
  assert.equal(pruned.queue.items.some((item: { status: string }) => item.status === 'needs-info'), true);

  const cleared = queueCore.clearClosedItems(pruned.queue, now);
  assert.equal(cleared.removed, 100);
  assert.equal(cleared.queue.items.length, 1);
  assert.equal(cleared.queue.items[0].status, 'needs-info');
});

test('原子写、文件缺失与损坏兜底恢复', () => {
  const kb = makeKb();
  try {
    const missing = queueCore.loadQueueFile(kb);
    assert.equal(missing.recovered, 'missing');
    assert.deepEqual(missing.queue.items, []);
    assert.equal(fs.existsSync(queueCore.queueFilePath(kb)), false);

    let queue = missing.queue;
    const added = queueCore.addRevisionItem(queue, baseInput());
    queue = added.queue;
    queueCore.saveQueueFile(kb, queue);
    const filePath = queueCore.queueFilePath(kb);
    assert.equal(fs.existsSync(filePath), true);
    assert.equal(
      fs.readdirSync(path.join(kb, '.kb')).some((name) => name.endsWith('.tmp')),
      false
    );

    const loaded = queueCore.loadQueueFile(kb);
    assert.equal(loaded.recovered, null);
    assert.equal(loaded.queue.items[0].id, added.item.id);
    assert.equal(loaded.queue.items[0].status, 'open');

    fs.writeFileSync(filePath, '{not-json', 'utf8');
    const corrupt = queueCore.loadQueueFile(kb);
    assert.equal(corrupt.recovered, 'corrupt');
    assert.deepEqual(corrupt.queue.items, []);
    assert.ok(
      fs.readdirSync(path.join(kb, '.kb')).some((name) => name.includes('.corrupt-')),
      '损坏文件应保留带时间戳的备份'
    );
    assert.deepEqual(JSON.parse(fs.readFileSync(filePath, 'utf8')).items, []);
  } finally {
    removeTempKb(kb);
  }
});

test('交接 Prompt 包含锚点、四层红线、CLI 回写命令与不自动提交纪律', () => {
  const sourcesItem = queueCore.createRevisionItem({
    channel: 'doc-reader',
    relPath: 'sources/articles/raw.md',
    anchor: { kind: 'selection', quote: '外部文章正文', heading: '原始资料', contextBefore: '前文', contextAfter: '后文' },
    targetPath: 'wiki/topic/distilled.md',
    intent: 'distill-wiki',
    note: '提炼成对比表',
  });
  const selfItem = queueCore.createRevisionItem({
    channel: 'cli',
    relPath: 'self/projects/demo.md',
    anchor: { kind: 'document' },
    note: '补真实指标',
  });
  const htmlItem = queueCore.createRevisionItem({
    channel: 'doc-reader',
    relPath: 'sources/articles/archive.html',
    anchor: { kind: 'document' },
    note: '整篇消化',
  });

  const prompt = queueCore.renderBatchHandoffPrompt([sourcesItem, selfItem, htmlItem]);
  assert.match(prompt, /# Synova 修订队列 · 交接 Prompt/);
  assert.match(prompt, /## 文档 `sources\/articles\/raw\.md`/);
  assert.match(prompt, /正文选区摘录「外部文章正文」/);
  assert.match(prompt, /目标 wiki 路径：`wiki\/topic\/distilled\.md`/);
  assert.match(prompt, /不得改动原文/);
  assert.match(prompt, /严禁编造数字、角色、上线结果/);
  assert.match(prompt, /仅允许整篇处理/);
  assert.match(prompt, /synova queue apply rq_/);
  assert.match(prompt, /synova queue ask rq_/);
  assert.match(prompt, /不要自动执行 `git commit`/);
  assert.match(prompt, /不要手工编辑 `\.kb\/` 下的队列 JSON/);
});