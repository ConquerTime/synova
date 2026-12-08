import assert from 'node:assert/strict';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import {
  createQueueCollectionHandlers,
  createQueueStudyPromptHandler,
} from '../src/lib/kb/revision-queue/http-handlers';
import { queueCore } from '../src/lib/kb/revision-queue/service';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

function createFixture() {
  const kbRoot = makeTempKb('sb-study-queue-api-', {
    'wiki/demo/01.md': '# 一\n\n## 小节一\n\n正文内容。\n',
    'spaces/study-plans/demo.md': `---
title: 示例计划
plan_status: active
journal: ../../self/journal/demo.md
lab_ref: lab/example-starter
---
# 示例计划

## 学习阶段

### 阶段一：基础

1. [第一篇](../../wiki/demo/01.md)
`,
  });

  let queue = queueCore.emptyQueue();
  const question = queueCore.addRevisionItem(queue, {
    channel: 'doc-reader',
    kind: 'question',
    planId: 'spaces/study-plans/demo',
    relPath: 'wiki/demo/01.md',
    note: '为什么先标红再消红？',
    intent: 'explain',
    anchor: { kind: 'section', heading: '小节一' },
  });
  queue = question.queue;
  const revision = queueCore.addRevisionItem(queue, {
    channel: 'doc-reader',
    kind: 'revision',
    relPath: 'wiki/demo/01.md',
    note: '补一段对比说明',
    intent: 'deepen',
  });
  queue = revision.queue;
  // Legacy item without kind/planId, as written by older clients.
  queue.items.push({
    id: 'rq_legacy',
    channel: 'doc-reader',
    relPath: 'wiki/demo/01.md',
    layer: 'wiki',
    docKind: 'md',
    anchor: { kind: 'document' },
    targetPath: null,
    intent: 'verify',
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
  } as never);
  queueCore.saveQueueFile(kbRoot, queue);

  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  return {
    kbRoot,
    manager,
    collection: createQueueCollectionHandlers({ getIndexManager: () => manager }),
    studyPrompt: createQueueStudyPromptHandler({ getIndexManager: () => manager }),
    questionId: question.item.id,
    revisionId: revision.item.id,
  };
}

function jsonRequest(url: string, method: string, body?: unknown, query = ''): Request {
  return new Request(`http://localhost${url}${query}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function readJson(res: Response): Promise<any> {
  return res.json();
}

function cleanup(fixture: ReturnType<typeof createFixture>): void {
  fixture.manager.close();
  removeTempKb(fixture.kbRoot);
}

test('GET /api/revision-queue 支持 kind 过滤，旧条目归入 revision', async () => {
  const fixture = createFixture();
  try {
    const all = await readJson(
      await fixture.collection.GET(
        jsonRequest('/api/revision-queue', 'GET', undefined, '?includeClosed=1')
      )
    );
    assert.equal(all.items.length, 3);

    const questions = await readJson(
      await fixture.collection.GET(
        jsonRequest('/api/revision-queue', 'GET', undefined, '?includeClosed=1&kind=question')
      )
    );
    assert.equal(questions.items.length, 1);
    assert.equal(questions.items[0].kind, 'question');
    assert.equal(questions.items[0].kindLabel, '伴学疑问');

    const revisions = await readJson(
      await fixture.collection.GET(
        jsonRequest('/api/revision-queue', 'GET', undefined, '?includeClosed=1&kind=revision')
      )
    );
    assert.equal(revisions.items.length, 2);
    assert.ok(revisions.items.some((item: any) => item.id === 'rq_legacy' && item.planId === null));

    const planned = await readJson(
      await fixture.collection.GET(
        jsonRequest(
          '/api/revision-queue',
          'GET',
          undefined,
          '?includeClosed=1&plan=spaces%2Fstudy-plans%2Fdemo'
        )
      )
    );
    assert.equal(planned.items.length, 1);
  } finally {
    cleanup(fixture);
  }
});

test('POST /api/revision-queue/study-prompt 单条复制包含计划/阶段与 CLI 回写提示', async () => {
  const fixture = createFixture();
  try {
    const res = await fixture.studyPrompt.POST(
      jsonRequest('/api/revision-queue/study-prompt', 'POST', { ids: [fixture.questionId] })
    );
    assert.equal(res.status, 200);
    const body = await readJson(res);
    assert.equal(body.count, 1);
    assert.match(body.prompt, /示例计划/);
    assert.match(body.prompt, /阶段一：基础/);
    assert.match(body.prompt, /学习日志：`\.\.\/\.\.\/self\/journal\/demo\.md`/);
    assert.match(body.prompt, /实验仓逻辑名：`lab\/example-starter`/);
    assert.match(body.prompt, /synova queue apply rq_/);
    assert.match(body.prompt, /synova plan check spaces\/study-plans\/demo/);
  } finally {
    cleanup(fixture);
  }
});

test('POST /api/revision-queue/study-prompt 按 kind 批量筛选伴学条目', async () => {
  const fixture = createFixture();
  try {
    const res = await fixture.studyPrompt.POST(
      jsonRequest('/api/revision-queue/study-prompt', 'POST', { kind: 'question,note' })
    );
    const body = await readJson(res);
    assert.equal(body.count, 1);
    assert.equal(body.ids[0], fixture.questionId);

    const missing = await fixture.studyPrompt.POST(
      jsonRequest('/api/revision-queue/study-prompt', 'POST', { ids: ['rq_missing'] })
    );
    assert.equal(missing.status, 404);
  } finally {
    cleanup(fixture);
  }
});
test('study-prompt 路由拒绝无 Origin 的跨源 POST', async () => {
  const { POST } = await import('../src/app/api/revision-queue/study-prompt/route');
  const res = await POST(
    new Request('http://localhost/api/revision-queue/study-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'question' }),
    })
  );
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error, 'forbidden');
});
