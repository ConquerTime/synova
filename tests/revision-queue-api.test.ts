import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import {
  createQueueClearHandler,
  createQueueCollectionHandlers,
  createQueueItemHandlers,
  createQueuePromptHandler,
} from '../src/lib/kb/revision-queue/http-handlers';
import { createQueueItem, queueCore } from '../src/lib/kb/revision-queue/service';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

function createFixture() {
  const kbRoot = makeTempKb('sb-revision-api-', {
    'sources/articles/raw.md': '# 原始资料\n\n外部文章正文。\n',
    'sources/articles/archive.html': '<html><body><p>归档资料</p></body></html>\n',
    'wiki/topic/note.md': '# 主题笔记\n\n## 小节一\n\n正文内容。\n',
    'self/projects/demo.md': '# 示例项目\n\n个人经历口径。\n',
    'spaces/plans/demo.md': '# 示例计划\n\n场景投影。\n',
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  return {
    kbRoot,
    manager,
    collection: createQueueCollectionHandlers({ getIndexManager: () => manager }),
    item: createQueueItemHandlers({ getIndexManager: () => manager }),
    prompt: createQueuePromptHandler({ getIndexManager: () => manager }),
    clear: createQueueClearHandler({ getIndexManager: () => manager }),
  };
}

function cleanup(fixture: ReturnType<typeof createFixture>): void {
  fixture.manager.close();
  removeTempKb(fixture.kbRoot);
}

function jsonRequest(url: string, method: string, body?: unknown, query = ''): Request {
  return new Request(`http://localhost${url}${query}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function itemContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function readJson(res: Response): Promise<any> {
  return res.json();
}

const baseCreate = {
  channel: 'doc-reader',
  relPath: 'wiki/topic/note.md',
  note: '补一段对比说明',
};

test('HTTP API 创建、列表计数与健康台账去重', async () => {
  const fixture = createFixture();
  try {
    const created = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', baseCreate)
    );
    assert.equal(created.status, 201);
    const createdBody = await readJson(created);
    assert.equal(createdBody.item.status, 'open');
    assert.equal(createdBody.item.docId, 'wiki/topic/note');
    assert.equal(createdBody.item.statusLabel, '待处理');
    assert.equal(createdBody.item.guardrails.noFabrication, false);
    assert.equal(createdBody.counts.open, 1);

    assert.equal(fs.existsSync(path.join(fixture.kbRoot, '.kb', 'revision-queue.json')), true);

    // Same document, no dedupe key: independent revisions coexist.
    const second = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', { ...baseCreate, note: '另一个意图' })
    );
    assert.equal(second.status, 201);
    assert.notEqual((await readJson(second)).item.id, createdBody.item.id);

    // Health-ledger dedupe key suppresses a repeated anomaly.
    const healthBody = {
      channel: 'health-ledger',
      relPath: 'wiki/topic/note.md',
      note: '修复断链',
      dedupeKey: 'broken:wiki/topic/note:../missing.md',
      intent: 'fix-link',
    };
    const health = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', healthBody)
    );
    assert.equal(health.status, 201);
    const healthId = (await readJson(health)).item.id;
    const duplicate = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', healthBody)
    );
    assert.equal(duplicate.status, 200);
    const duplicateBody = await readJson(duplicate);
    assert.equal(duplicateBody.deduped, true);
    assert.equal(duplicateBody.item.id, healthId);

    const list = await fixture.collection.GET(
      jsonRequest('/api/revision-queue', 'GET', undefined, '?includeClosed=1')
    );
    assert.equal(list.status, 200);
    const listBody = await readJson(list);
    assert.equal(listBody.items.length, 3);
    assert.equal(listBody.counts.active, 3);
    assert.equal(listBody.counts.open, 3);

    const filtered = await fixture.collection.GET(
      jsonRequest('/api/revision-queue', 'GET', undefined, '?status=open&path=wiki/topic/note.md')
    );
    assert.equal((await readJson(filtered)).items.length, 3);
  } finally {
    cleanup(fixture);
  }
});

test('HTTP API 四层校验：sources 提炼语义、HTML 整篇限制、self 红线、studio 与越界拦截', async () => {
  const fixture = createFixture();
  try {
    const sources = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', {
        channel: 'doc-reader',
        relPath: 'sources/articles/raw.md',
        anchor: { kind: 'section', heading: '原始资料' },
        targetPath: 'wiki/topic/distilled.md',
        intent: 'distill-wiki',
        note: '提炼成对比表',
      })
    );
    assert.equal(sources.status, 201);
    const sourcesItem = (await readJson(sources)).item;
    assert.equal(sourcesItem.guardrails.digestIntoWiki, true);
    assert.equal(sourcesItem.guardrails.readOnlySource, true);
    assert.equal(sourcesItem.targetPath, 'wiki/topic/distilled.md');

    const html = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', {
        relPath: 'sources/articles/archive.html',
        note: '整篇消化',
      })
    );
    assert.equal(html.status, 201);
    assert.equal((await readJson(html)).item.anchor.kind, 'document');

    const htmlSelection = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', {
        relPath: 'sources/articles/archive.html',
        anchor: { kind: 'selection', quote: '归档资料' },
        note: '不能划词',
      })
    );
    assert.equal(htmlSelection.status, 400);
    assert.equal((await readJson(htmlSelection)).error, 'invalid-anchor');

    const self = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', {
        relPath: 'self/projects/demo.md',
        note: '补真实指标',
      })
    );
    assert.equal(self.status, 201);
    assert.equal((await readJson(self)).item.guardrails.noFabrication, true);

    const studio = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', { relPath: 'studio/private/x.md', note: '越界' })
    );
    assert.equal(studio.status, 400);
    assert.equal((await readJson(studio)).error, 'invalid-path');

    const traversal = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', { relPath: '../outside.md', note: '越界' })
    );
    assert.equal(traversal.status, 400);

    const badTarget = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', {
        relPath: 'sources/articles/raw.md',
        note: '目标越界',
        targetPath: '../wiki/x.md',
      })
    );
    assert.equal(badTarget.status, 400);
    assert.equal((await readJson(badTarget)).error, 'invalid-target');
  } finally {
    cleanup(fixture);
  }
});

test('HTTP API 完整状态机与非法流转拒绝', async () => {
  const fixture = createFixture();
  try {
    const created = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', baseCreate)
    );
    const id = (await readJson(created)).item.id;

    // accept cannot resolve an open item; manual-close is the only fallback.
    const acceptOpen = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', { action: 'accept' }),
      itemContext(id)
    );
    assert.equal(acceptOpen.status, 409);
    assert.equal((await readJson(acceptOpen)).error, 'invalid-transition');

    const ask = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', { action: 'ask', question: '数字来源？' }),
      itemContext(id)
    );
    assert.equal(ask.status, 200);
    assert.equal((await readJson(ask)).item.status, 'needs-info');
    assert.equal((await readJson(await fixture.item.GET(jsonRequest(`/api/revision-queue/${id}`, 'GET'), itemContext(id)))).item.history.at(-1).text, '数字来源？');

    const illegal = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', { action: 'apply', summary: '越级完成' }),
      itemContext(id)
    );
    assert.equal(illegal.status, 409);
    assert.equal((await readJson(illegal)).error, 'invalid-transition');

    const reply = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', { action: 'reply', reply: '来自实测环境' }),
      itemContext(id)
    );
    assert.equal((await readJson(reply)).item.status, 'open');

    const badFiles = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', {
        action: 'apply',
        summary: '越界文件',
        files: ['../outside.md'],
      }),
      itemContext(id)
    );
    assert.equal(badFiles.status, 400);
    assert.equal((await readJson(badFiles)).error, 'invalid-file');

    const applied = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', {
        action: 'apply',
        summary: '补充对比表',
        files: ['wiki/topic/note.md'],
      }),
      itemContext(id)
    );
    assert.equal(applied.status, 200);
    const appliedBody = await readJson(applied);
    assert.equal(appliedBody.item.status, 'applied');
    assert.deepEqual(appliedBody.item.changedFiles, ['wiki/topic/note.md']);

    const rejected = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', {
        action: 'reject',
        comment: '边界条件不足',
      }),
      itemContext(id)
    );
    assert.equal((await readJson(rejected)).item.status, 'open');

    // Manual close path used by the copy-prompt fallback.
    const manual = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', { action: 'manual-close' }),
      itemContext(id)
    );
    assert.equal((await readJson(manual)).item.status, 'resolved');

    const dismissedIllegal = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', { action: 'dismiss' }),
      itemContext(id)
    );
    assert.equal(dismissedIllegal.status, 409);

    const restored = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', { action: 'restore' }),
      itemContext(id)
    );
    assert.equal((await readJson(restored)).item.status, 'open');

    const missing = await fixture.item.PATCH(
      jsonRequest('/api/revision-queue/rq_missing', 'PATCH', { action: 'dismiss' }),
      itemContext('rq_missing')
    );
    assert.equal(missing.status, 404);
  } finally {
    cleanup(fixture);
  }
});

test('HTTP API 交接 Prompt 与清空已关闭项', async () => {
  const fixture = createFixture();
  try {
    const created = await fixture.collection.POST(
      jsonRequest('/api/revision-queue', 'POST', {
        channel: 'doc-reader',
        relPath: 'self/projects/demo.md',
        anchor: { kind: 'document' },
        note: '补真实指标',
      })
    );
    const id = (await readJson(created)).item.id;

    const prompt = await fixture.prompt.POST(
      jsonRequest('/api/revision-queue/prompt', 'POST', { ids: [id] })
    );
    assert.equal(prompt.status, 200);
    const promptBody = await readJson(prompt);
    assert.equal(promptBody.count, 1);
    assert.match(promptBody.prompt, /严禁编造数字、角色、上线结果/);
    assert.match(promptBody.prompt, new RegExp(`synova queue apply ${id}`));

    const batch = await fixture.prompt.POST(
      jsonRequest('/api/revision-queue/prompt', 'POST', {})
    );
    assert.equal((await readJson(batch)).count, 1);

    const close = await fixture.item.PATCH(
      jsonRequest(`/api/revision-queue/${id}`, 'PATCH', { action: 'manual-close' }),
      itemContext(id)
    );
    assert.equal((await readJson(close)).item.status, 'resolved');

    const cleared = await fixture.clear.POST(
      jsonRequest('/api/revision-queue/clear-closed', 'POST')
    );
    assert.equal(cleared.status, 200);
    assert.equal((await readJson(cleared)).removed, 1);

    const list = await fixture.collection.GET(jsonRequest('/api/revision-queue', 'GET'));
    assert.equal((await readJson(list)).counts.total, 0);
  } finally {
    cleanup(fixture);
  }
});

test('队列单文件监听只发射 queue-updated，不触发全库 Markdown 索引重建', async () => {
  const kbRoot = makeTempKb('sb-revision-watch-', {
    'wiki/topic/note.md': '# 主题笔记\n\n## 小节一\n\n正文内容。\n',
    'wiki/topic/other.md': '# 另一篇\n\n正文。\n',
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: true });
  const kbEvents: unknown[] = [];
  const queueEvents: unknown[] = [];
  const unsubscribeKb = manager.subscribe((event) => kbEvents.push(event));
  const unsubscribeQueue = manager.subscribeQueue((event) => queueEvents.push(event));
  try {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const before = manager.getCorpus().updatedAt;

    await createQueueItem(kbRoot, {
      relPath: 'wiki/topic/note.md',
      note: '监听测试',
    });

    const deadline = Date.now() + 6000;
    while (queueEvents.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    assert.equal(queueEvents.length > 0, true, '应收到 queue-updated 事件');
    assert.deepEqual(queueEvents[0], {
      type: 'queue-updated',
      file: '.kb/revision-queue.json',
      updatedAt: (queueEvents[0] as { updatedAt: string }).updatedAt,
    });
    assert.equal(kbEvents.length, 0, '队列文件变更不得触发 kb-updated');
    assert.equal(manager.getCorpus().updatedAt, before, '队列文件变更不得重建全库索引');
  } finally {
    unsubscribeKb();
    unsubscribeQueue();
    manager.close();
    removeTempKb(kbRoot);
  }
});

test('共享核心与 HTTP 层使用同一份状态机与错误码', () => {
  assert.equal(typeof queueCore.RevisionQueueError, 'function');
  assert.throws(
    () =>
      queueCore.transitionRevisionItem(
        { version: 1, updatedAt: new Date().toISOString(), items: [] },
        'missing',
        'dismiss',
        {}
      ),
    (err: unknown) =>
      err instanceof queueCore.RevisionQueueError &&
      (err as { code: string }).code === 'not-found'
  );
});