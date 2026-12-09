import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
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
      '损坏文件应保留带内容哈希的备份'
    );
    assert.equal(fs.readFileSync(filePath, 'utf8'), '{not-json', '读取不得改写损坏文件');
    queueCore.saveQueueFile(kb, corrupt.queue);
    assert.deepEqual(JSON.parse(fs.readFileSync(filePath, 'utf8')).items, []);

    // A read failure is surfaced, never converted into an empty queue that a
    // later mutation could write over a still-valid file.
    fs.rmSync(filePath, { force: true });
    fs.mkdirSync(filePath);
    expectQueueError(() => queueCore.loadQueueFile(kb), 'queue-read-failed');
  } finally {
    removeTempKb(kb);
  }
});

test('部分损坏条目会保留备份并从队列中安全剔除', () => {
  const kb = makeKb();
  try {
    const valid = queueCore.createRevisionItem(baseInput());
    const filePath = queueCore.queueFilePath(kb);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        items: [valid, { id: 123, relPath: 'wiki/topic/note.md', status: 'open' }],
      }),
      'utf8'
    );

    const loaded = queueCore.loadQueueFile(kb);
    assert.equal(loaded.recovered, 'partial');
    assert.equal(loaded.queue.items.length, 1);
    assert.equal(Boolean(loaded.backup && fs.existsSync(loaded.backup)), true);
    assert.equal(
      JSON.parse(fs.readFileSync(filePath, 'utf8')).items.length,
      2,
      '读取本身不得写盘，避免与并发写入竞争'
    );
    queueCore.saveQueueFile(kb, loaded.queue);
    assert.equal(
      JSON.parse(fs.readFileSync(filePath, 'utf8')).items.length,
      1,
      '后续锁定写入会剔除无法识别的条目'
    );
  } finally {
    removeTempKb(kb);
  }
});

test('并发 read-modify-write 通过文件锁合并，不丢失更新', async () => {
  const kb = makeKb();
  try {
    const coreUrl = pathToFileURL(
      path.resolve('cli/src/lib/revision-queue/core.js')
    ).href;
    const script = [
      `import { withQueueFileLock, loadQueueFile, addRevisionItem, saveQueueFile } from ${JSON.stringify(coreUrl)};`,
      'const kb = process.env.QUEUE_KB;',
      'withQueueFileLock(kb, () => {',
      '  const { queue } = loadQueueFile(kb);',
      '  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);',
      "  addRevisionItem(queue, { channel: 'cli', relPath: 'wiki/topic/note.md', note: process.env.QUEUE_NOTE });",
      '  saveQueueFile(kb, queue);',
      '});',
    ].join('\n');

    const run = (index: number) =>
      new Promise<void>((resolve, reject) => {
        execFile(
          process.execPath,
          ['--input-type=module', '-e', script],
          { env: { ...process.env, QUEUE_KB: kb, QUEUE_NOTE: `并发 ${index}` } },
          (err, _stdout, stderr) => {
            if (err) reject(new Error(stderr || err.message));
            else resolve();
          }
        );
      });

    await Promise.all(Array.from({ length: 8 }, (_, index) => run(index)));
    const loaded = queueCore.loadQueueFile(kb);
    assert.equal(loaded.recovered, null);
    assert.equal(loaded.queue.items.length, 8);
    assert.equal(new Set(loaded.queue.items.map((item: any) => item.note)).size, 8);
    assert.equal(
      fs.existsSync(path.join(kb, '.kb', 'revision-queue.lock')),
      false,
      '写入完成后应释放锁文件'
    );
  } finally {
    removeTempKb(kb);
  }
});

test('锁：活进程不被抢占、PID 复用/超龄可回收、EACCES 视为存活、等待有超时', async () => {
  const kb = makeKb();
  const lockPath = path.join(kb, '.kb', 'revision-queue.lock');
  const gatePath = `${lockPath}.reclaim`;
  try {
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    fs.writeFileSync(lockPath, `${process.pid}:1:alive\n`);
    assert.equal(queueCore.queueLockIsStale(lockPath), false);

    // Hard age cap: an OS-recycled PID cannot wedge the queue forever.
    const old = (Date.now() - 61000) / 1000;
    fs.utimesSync(lockPath, old, old);
    assert.equal(queueCore.queueLockIsStale(lockPath), true);

    // EACCES (Windows protected process) means the owner is still alive.
    fs.writeFileSync(lockPath, `${process.pid}:1:alive\n`);
    const originalKill = process.kill;
    const mutableProcess = process as unknown as { kill: typeof process.kill };
    try {
      mutableProcess.kill = () => {
        const err = new Error('denied') as Error & { code: string };
        err.code = 'EACCES';
        throw err;
      };
      assert.equal(queueCore.queueLockIsStale(lockPath), false);
    } finally {
      mutableProcess.kill = originalKill;
    }

    // Waiting on a live lock has a bounded deadline and never steals it.
    const started = Date.now();
    expectQueueError(
      () => queueCore.withQueueFileLock(kb, () => 'never', { timeoutMs: 150 }),
      'queue-locked'
    );
    assert.ok(Date.now() - started >= 100);
    assert.equal(fs.existsSync(lockPath), true, '活跃锁不得被等待者删除');
    fs.unlinkSync(lockPath);

    // Dead owner: two concurrent async writers race to reclaim the same lock.
    const deadPid = await new Promise<number>((resolve, reject) => {
      const child = spawn(process.execPath, ['-e', 'process.exit(0)']);
      child.once('error', reject);
      child.once('exit', () => resolve(child.pid ?? 0));
    });
    fs.writeFileSync(lockPath, `${deadPid}:1:dead\n`);
    assert.equal(queueCore.queueLockIsStale(lockPath), true);

    // A stale reclaim gate is cleared by content/age, and its lifecycle never
    // blocks lock acquisition.
    fs.writeFileSync(gatePath, '999999999:1:stale\n');
    const oldGate = (Date.now() - 3000) / 1000;
    fs.utimesSync(gatePath, oldGate, oldGate);
    assert.equal(queueCore.withQueueFileLock(kb, () => 'ok', { timeoutMs: 1000 }), 'ok');
    assert.equal(fs.existsSync(gatePath), false, '陈旧 reclaim gate 应被清理');
    assert.equal(fs.existsSync(lockPath), false);

    fs.writeFileSync(lockPath, `${deadPid}:1:dead\n`);

    const run = (note: string) =>
      queueCore.withQueueFileLockAsync(kb, async () => {
        const { queue } = queueCore.loadQueueFile(kb);
        await new Promise((resolve) => setTimeout(resolve, 25));
        queueCore.addRevisionItem(queue, baseInput({ note }));
        queueCore.saveQueueFile(kb, queue);
      });
    await Promise.all([run('reclaim-A'), run('reclaim-B')]);

    const loaded = queueCore.loadQueueFile(kb);
    assert.equal(loaded.queue.items.length, 2);
    assert.equal(fs.existsSync(lockPath), false, '写入完成后只删除自己的锁');
    assert.equal(fs.existsSync(gatePath), false, '回收互斥锁必须释放');
  } finally {
    removeTempKb(kb);
  }
});

test('async 文件锁串行化 App 侧并发写队列', async () => {
  const kb = makeKb();
  try {
    const run = (note: string) =>
      queueCore.withQueueFileLockAsync(kb, async () => {
        const { queue } = queueCore.loadQueueFile(kb);
        await new Promise((resolve) => setTimeout(resolve, 30));
        queueCore.addRevisionItem(queue, baseInput({ note }));
        queueCore.saveQueueFile(kb, queue);
      });
    await Promise.all([run('async-A'), run('async-B'), run('async-C')]);
    const loaded = queueCore.loadQueueFile(kb);
    assert.equal(loaded.queue.items.length, 3);
    assert.equal(
      fs.existsSync(path.join(kb, '.kb', 'revision-queue.lock')),
      false,
      '异步写入完成后应释放锁文件'
    );
  } finally {
    removeTempKb(kb);
  }
});

test('交接 Prompt 包含锚点、四层红线、追问/补充/打回历史与 CLI 回写命令', () => {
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

  let dialogueQueue: any = queueCore.emptyQueue();
  const created = queueCore.addRevisionItem(
    dialogueQueue,
    baseInput({ note: '需要往返追问的条目' })
  );
  dialogueQueue = created.queue;
  let dialogueId = created.item.id;
  dialogueQueue = queueCore.transitionRevisionItem(dialogueQueue, dialogueId, 'ask', {
    question: '数字来自哪次实测？',
  }).queue;
  dialogueQueue = queueCore.transitionRevisionItem(dialogueQueue, dialogueId, 'reply', {
    reply: '来自 2026-01 的本地基准。',
  }).queue;
  dialogueQueue = queueCore.transitionRevisionItem(dialogueQueue, dialogueId, 'apply', {
    summary: '补充基准表',
    files: ['wiki/topic/note.md'],
  }).queue;
  dialogueQueue = queueCore.transitionRevisionItem(dialogueQueue, dialogueId, 'reject', {
    comment: '还缺失效边界。',
  }).queue;
  const dialogueItem = dialogueQueue.items.find(
    (item: { id: string }) => item.id === dialogueId
  );

  const prompt = queueCore.renderBatchHandoffPrompt([sourcesItem, selfItem, htmlItem, dialogueItem]);
  assert.match(prompt, /# Synova 备注队列 · 交接 Prompt/);
  assert.match(prompt, /## 文档 `sources\/articles\/raw\.md`/);
  assert.match(prompt, /正文选区摘录「外部文章正文」/);
  assert.match(prompt, /目标 wiki 路径：`wiki\/topic\/distilled\.md`/);
  assert.match(prompt, /不得改动原文/);
  assert.match(prompt, /严禁编造数字、角色、上线结果/);
  assert.match(prompt, /仅允许整篇处理/);
  assert.match(prompt, /Agent 追问：数字来自哪次实测？/);
  assert.match(prompt, /用户补充事实：来自 2026-01 的本地基准。/);
  assert.match(prompt, /上轮打回追评：还缺失效边界。/);
  assert.match(prompt, /synova queue apply rq_/);
  assert.match(prompt, /synova queue ask rq_/);
  assert.match(prompt, /不要自动执行 `git commit`/);
  assert.match(prompt, /不要手工编辑 `\.kb\/` 下的队列 JSON/);
});

const ANSWER_ONLY_INTENTS = ['explain', 'analogy', 'practice', 'check-understanding'];
const DOC_INTENTS = ['deepen', 'verify', 'distill-wiki', 'fix-link'];

test('答疑类意图的单条交接只回答且不改文档，文档类意图不受影响', () => {
  const noEdit = /只回答，不要修改任何文档/;
  for (const intent of ANSWER_ONLY_INTENTS) {
    const item = queueCore.createRevisionItem({
      channel: 'doc-reader',
      kind: 'question',
      relPath: 'wiki/topic/note.md',
      intent,
      note: `${intent} 的提问`,
    });
    const prompt = queueCore.renderBatchHandoffPrompt([item]);
    assert.match(prompt, noEdit, intent);
    assert.match(
      prompt,
      new RegExp(`synova queue apply ${item.id} --summary "<回答了什么>"`),
      intent
    );
    assert.doesNotMatch(
      prompt,
      new RegExp(`synova queue apply ${item.id}[^\\n]*--files`),
      intent
    );
    assert.doesNotMatch(prompt, /只修改目标文档/, intent);
  }

  for (const intent of DOC_INTENTS) {
    const item = queueCore.createRevisionItem({
      channel: 'doc-reader',
      relPath: 'wiki/topic/note.md',
      intent,
      note: `${intent} 的修改`,
    });
    const prompt = queueCore.renderBatchHandoffPrompt([item]);
    assert.doesNotMatch(prompt, noEdit, intent);
    assert.match(prompt, new RegExp(`synova queue apply ${item.id}[^\\n]*--files`), intent);
  }

  const pitfall = queueCore.createRevisionItem({
    channel: 'doc-reader',
    kind: 'note',
    relPath: 'wiki/topic/note.md',
    intent: 'pitfall-note',
    note: '记录一个踩坑',
  });
  assert.doesNotMatch(queueCore.renderBatchHandoffPrompt([pitfall]), noEdit);

  const plain = queueCore.createRevisionItem({
    channel: 'doc-reader',
    relPath: 'wiki/topic/note.md',
    note: '没选意图',
  });
  assert.doesNotMatch(queueCore.renderBatchHandoffPrompt([plain]), noEdit);
});

test('混合批量只给答疑条目加禁改，其余条目仍按文档交接', () => {
  const answer = queueCore.createRevisionItem({
    channel: 'doc-reader',
    kind: 'question',
    relPath: 'wiki/topic/note.md',
    intent: 'explain',
    note: '解释一下',
  });
  const doc = queueCore.createRevisionItem({
    channel: 'doc-reader',
    relPath: 'wiki/topic/note.md',
    intent: 'deepen',
    note: '补一段',
  });
  const prompt = queueCore.renderBatchHandoffPrompt([answer, doc]);

  assert.equal((prompt.match(/^- 只回答，不要修改任何文档/gm) ?? []).length, 1);
  assert.match(prompt, /这四类意图只回答，不要修改任何文档/);
  assert.match(prompt, new RegExp(`synova queue apply ${answer.id}[^\\n]*<回答了什么>`));
  assert.doesNotMatch(prompt, new RegExp(`synova queue apply ${answer.id}[^\\n]*--files`));
  assert.match(prompt, new RegExp(`synova queue apply ${doc.id}[^\\n]*--files`));
});

test('四条答疑意图组成的批量：每条都禁改且整批只加一句纪律', () => {
  const items = ANSWER_ONLY_INTENTS.map((intent) =>
    queueCore.createRevisionItem({
      channel: 'doc-reader',
      kind: 'question',
      relPath: 'wiki/topic/note.md',
      intent,
      note: `${intent} 的提问`,
    })
  );
  const prompt = queueCore.renderBatchHandoffPrompt(items);
  assert.equal((prompt.match(/^- 只回答，不要修改任何文档/gm) ?? []).length, 4);
  assert.match(prompt, /这四类意图只回答，不要修改任何文档/);
  for (const item of items) {
    assert.match(prompt, new RegExp(`synova queue apply ${item.id} --summary "<回答了什么>"`));
    assert.doesNotMatch(prompt, new RegExp(`synova queue apply ${item.id}[^\\n]*--files`));
  }
});
