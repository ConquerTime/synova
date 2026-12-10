import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { AiSessionStore } from '../src/lib/kb/ai-session-store';
import {
  createAiSessionItemHandlers,
  createAiSessionsCollectionHandlers,
} from '../src/lib/kb/ai-session-http';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

function createFixture() {
  const kbRoot = makeTempKb('sb-ai-sessions-', {
    'wiki/topic/idempotency.md':
      '# 幂等与重试\n\n## 幂等键状态机\n\n用唯一键约束保证事务原子性。\n',
    'wiki/topic/other.md': '# 另一篇文档\n\n正文。\n',
    'sources/raw/archive.html': '<html><body><p>HTML 原始资料</p></body></html>\n',
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  return {
    kbRoot,
    manager,
    store: new AiSessionStore(kbRoot),
    collection: createAiSessionsCollectionHandlers({ getIndexManager: () => manager }),
    item: createAiSessionItemHandlers({ getIndexManager: () => manager }),
  };
}

function cleanup(fixture: ReturnType<typeof createFixture>) {
  fixture.manager.close();
  removeTempKb(fixture.kbRoot);
}

function req(
  urlPath: string,
  method: 'GET' | 'PUT' | 'DELETE',
  options?: { body?: unknown; sameOrigin?: boolean; origin?: string }
): Request {
  const headers = new Headers();
  headers.set('host', 'localhost:3210');
  if (options?.origin !== undefined) {
    if (options.origin) headers.set('origin', options.origin);
  } else if (options?.sameOrigin !== false && method !== 'GET') {
    headers.set('origin', 'http://localhost:3210');
  }
  if (options?.body !== undefined) {
    headers.set('content-type', 'application/json');
  }
  return new Request(`http://localhost:3210${urlPath}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

test('GET/PUT/DELETE /api/ai/sessions full lifecycle, resume promotion, and verdict preservation', async () => {
  const fixture = createFixture();
  try {
    // 1. Empty doc -> defaultMode feynman
    const emptyRes = await fixture.collection.GET(
      req('/api/ai/sessions?docId=wiki/topic/idempotency', 'GET')
    );
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.headers.get('cache-control'), 'no-store');
    const emptyBody = (await emptyRes.json()) as any;
    assert.equal(emptyBody.ok, true);
    assert.equal(emptyBody.defaultMode, 'feynman');
    assert.equal(emptyBody.quizDedupCount, 0);
    assert.deepEqual(emptyBody.sessions, { feynman: [], quiz: [], interviewer: [] });

    // Missing/unknown/HTML docId rejected
    assert.equal((await fixture.collection.GET(req('/api/ai/sessions', 'GET'))).status, 400);
    assert.equal(
      (await fixture.collection.GET(req('/api/ai/sessions?docId=wiki/missing', 'GET'))).status,
      404
    );
    assert.equal(
      (await fixture.collection.GET(req('/api/ai/sessions?docId=sources/raw/archive.html', 'GET'))).status,
      400
    );

    // 2. Create first feynman session (preserving raw SYNOVA_VERDICT marker)
    const rawAssistant =
      '核心机制讲清了。\n<!--SYNOVA_VERDICT:{"verdict":"pass","weakSpotKey":"h2:幂等键状态机","reason":"完整覆盖","missingPoints":[]}-->';
    const put1 = await fixture.collection.PUT(
      req('/api/ai/sessions', 'PUT', {
        body: {
          docId: 'wiki/topic/idempotency',
          mode: 'feynman',
          focusWeakSpotKeys: ['h2:幂等键状态机'],
          messages: [
            { id: 'u1', role: 'user', text: '先讲一下 **幂等键状态机** 的约束' },
            { id: 'a1', role: 'assistant', text: rawAssistant },
          ],
        },
      })
    );
    assert.equal(put1.status, 200);
    const body1 = (await put1.json()) as any;
    assert.equal(body1.ok, true);
    assert.equal(body1.session.mode, 'feynman');
    assert.equal(body1.session.messages[1].text, rawAssistant);
    assert.equal(body1.session.title, '先讲一下 幂等键状态机 的约束');
    const firstId = body1.session.id as string;
    const firstCreatedAt = body1.session.createdAt as string;

    // Atomic file exists on disk without leftover .tmp files
    const sessionsDir = path.join(fixture.kbRoot, '.kb', 'ai-sessions');
    const filesOnDisk = fs.readdirSync(sessionsDir);
    assert.ok(filesOnDisk.includes(`${firstId}.json`));
    assert.equal(filesOnDisk.some((f) => f.endsWith('.tmp')), false);

    // 3. Create newer interviewer session (wait 5ms so updatedAt is strictly greater)
    await new Promise((r) => setTimeout(r, 10));
    const put2 = await fixture.collection.PUT(
      req('/api/ai/sessions', 'PUT', {
        body: {
          docId: 'wiki/topic/idempotency',
          mode: 'interviewer',
          messages: [
            { id: 'u2', role: 'user', text: '重试风暴如何限流？' },
            { id: 'a2', role: 'assistant', text: '结合退避抖动与并发上限。', partial: true },
          ],
        },
      })
    );
    assert.equal(put2.status, 200);
    const body2 = (await put2.json()) as any;
    const secondId = body2.session.id as string;
    assert.equal(body2.session.messages[1].partial, true);

    // GET should now pick interviewer as defaultMode
    const afterPut2 = (await (
      await fixture.collection.GET(
        req('/api/ai/sessions?docId=wiki/topic/idempotency', 'GET')
      )
    ).json()) as any;
    assert.equal(afterPut2.defaultMode, 'interviewer');
    assert.equal(afterPut2.sessions.feynman.length, 1);
    assert.equal(afterPut2.sessions.interviewer.length, 1);

    // 4. Resume older feynman session -> preserves createdAt, updates updatedAt, promotes defaultMode back to feynman
    await new Promise((r) => setTimeout(r, 10));
    const resumeRes = await fixture.collection.PUT(
      req('/api/ai/sessions', 'PUT', {
        body: {
          docId: 'wiki/topic/idempotency',
          mode: 'feynman',
          sessionId: firstId,
          messages: [
            { id: 'u1', role: 'user', text: '先讲一下 **幂等键状态机** 的约束' },
            { id: 'a1', role: 'assistant', text: rawAssistant },
            { id: 'u3', role: 'user', text: '继续追问超时回放' },
            { id: 'a3', role: 'assistant', text: '超时回放需要返回 409。' },
          ],
        },
      })
    );
    assert.equal(resumeRes.status, 200);
    const resumed = (await resumeRes.json()) as any;
    assert.equal(resumed.session.id, firstId);
    assert.equal(resumed.session.createdAt, firstCreatedAt);
    assert.ok(Date.parse(resumed.session.updatedAt) > Date.parse(body2.session.updatedAt));
    assert.equal(resumed.session.messages.length, 4);

    const afterResume = (await (
      await fixture.collection.GET(
        req('/api/ai/sessions?docId=wiki/topic/idempotency', 'GET')
      )
    ).json()) as any;
    assert.equal(afterResume.defaultMode, 'feynman');

    // 5. DELETE removes session from disk
    const delRes = await fixture.item.DELETE(
      req(`/api/ai/sessions/${secondId}`, 'DELETE'),
      { params: Promise.resolve({ id: secondId }) }
    );
    assert.equal(delRes.status, 200);
    const delBody = (await delRes.json()) as any;
    assert.equal(delBody.ok, true);
    assert.equal(delBody.deletedId, secondId);
    assert.equal(fs.existsSync(path.join(sessionsDir, `${secondId}.json`)), false);

    // Deleting again returns 404
    const delMissing = await fixture.item.DELETE(
      req(`/api/ai/sessions/${secondId}`, 'DELETE'),
      { params: Promise.resolve({ id: secondId }) }
    );
    assert.equal(delMissing.status, 404);
  } finally {
    cleanup(fixture);
  }
});

test('PUT and DELETE enforce same-origin, reject empty/incomplete turns, and block traversal/symlinks', async () => {
  const fixture = createFixture();
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ai-outside-'));
  try {
    // 1. Same-origin check on PUT and DELETE
    const noOriginPut = await fixture.collection.PUT(
      req('/api/ai/sessions', 'PUT', {
        origin: '',
        body: {
          docId: 'wiki/topic/idempotency',
          mode: 'feynman',
          messages: [
            { id: 'u1', role: 'user', text: 'hi' },
            { id: 'a1', role: 'assistant', text: 'hello' },
          ],
        },
      })
    );
    assert.equal(noOriginPut.status, 403);

    const crossOriginDelete = await fixture.item.DELETE(
      req('/api/ai/sessions/some-id', 'DELETE', { origin: 'https://evil.example' }),
      { params: Promise.resolve({ id: 'some-id' }) }
    );
    assert.equal(crossOriginDelete.status, 403);

    // 2. Reject zero turns, user-only, and verdict-only assistant output
    for (const badMessages of [
      [],
      [{ id: 'u1', role: 'user', text: '只有提问' }],
      [
        { id: 'u1', role: 'user', text: '提问' },
        { id: 'a1', role: 'assistant', text: '   ' },
      ],
      [
        { id: 'u1', role: 'user', text: '提问' },
        {
          id: 'a1',
          role: 'assistant',
          text: '<!--SYNOVA_VERDICT:{"verdict":"fail","weakSpotKey":"h2:x","reason":"","missingPoints":[]}-->',
        },
      ],
    ]) {
      const res = await fixture.collection.PUT(
        req('/api/ai/sessions', 'PUT', {
          body: {
            docId: 'wiki/topic/idempotency',
            mode: 'feynman',
            messages: badMessages,
          },
        })
      );
      assert.equal(res.status, 400);
    }

    // 3. Reject unsafe sessionId on PUT
    for (const unsafeId of ['../escape', 'nested/id', '.hidden', 'bad.json']) {
      const res = await fixture.collection.PUT(
        req('/api/ai/sessions', 'PUT', {
          body: {
            docId: 'wiki/topic/idempotency',
            mode: 'feynman',
            sessionId: unsafeId,
            messages: [
              { id: 'u1', role: 'user', text: '提问' },
              { id: 'a1', role: 'assistant', text: '回答' },
            ],
          },
        })
      );
      assert.equal(res.status, 400, `expected 400 for unsafe sessionId: ${unsafeId}`);
    }

    // 4. Reject traversal and symlink escape on DELETE without touching outside file
    const sessionsDir = path.join(fixture.kbRoot, '.kb', 'ai-sessions');
    fs.mkdirSync(sessionsDir, { recursive: true });
    const outsideSecret = path.join(outsideDir, 'secret.json');
    fs.writeFileSync(
      outsideSecret,
      JSON.stringify({
        version: 1,
        id: 'symlink-session',
        docId: 'wiki/topic/idempotency',
        mode: 'feynman',
        title: '外部敏感文件',
        createdAt: '2026-12-10T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
        messages: [
          { id: 'u1', role: 'user', text: 'secret' },
          { id: 'a1', role: 'assistant', text: 'secret' },
        ],
      }),
      'utf8'
    );
    fs.symlinkSync(outsideSecret, path.join(sessionsDir, 'symlink-session.json'));

    for (const unsafeDeleteId of ['../secret', 'a/b', 'symlink-session']) {
      const delRes = await fixture.item.DELETE(
        req(`/api/ai/sessions/${encodeURIComponent(unsafeDeleteId)}`, 'DELETE'),
        { params: Promise.resolve({ id: unsafeDeleteId }) }
      );
      assert.equal(delRes.status, 404, `expected 404 for unsafe delete id: ${unsafeDeleteId}`);
    }
    assert.equal(fs.existsSync(outsideSecret), true, 'symlink target must never be deleted');

    // 5. Listing skips corrupt JSON and symlinked files, while normalizing legacy fixtures
    fs.writeFileSync(path.join(sessionsDir, 'corrupt-file.json'), '{not-valid-json', 'utf8');
    fs.writeFileSync(
      path.join(sessionsDir, 'legacy-feynman-01.json'),
      JSON.stringify({
        docId: 'wiki/topic/idempotency',
        mode: 'feynman',
        updatedAt: '2026-12-08T15:30:00.000Z',
        messages: [
          { role: 'user', parts: [{ type: 'text', text: '旧结构提问' }] },
          { role: 'assistant', content: '旧结构回答' },
        ],
      }),
      'utf8'
    );
    // Unrelated doc session must not leak into idempotency doc listing
    fs.writeFileSync(
      path.join(sessionsDir, 'other-doc-01.json'),
      JSON.stringify({
        version: 1,
        id: 'other-doc-01',
        docId: 'wiki/topic/other',
        mode: 'feynman',
        title: '别的文档',
        createdAt: '2026-12-10T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
        messages: [
          { id: 'u', role: 'user', text: 'hi' },
          { id: 'a', role: 'assistant', text: 'yo' },
        ],
      }),
      'utf8'
    );

    const listRes = await fixture.collection.GET(
      req('/api/ai/sessions?docId=wiki/topic/idempotency', 'GET')
    );
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as any;
    assert.equal(listBody.sessions.feynman.length, 1);
    assert.equal(listBody.sessions.feynman[0].id, 'legacy-feynman-01');
    assert.equal(listBody.sessions.feynman[0].title, '旧结构提问');
    assert.equal(listBody.sessions.feynman[0].messages[1].text, '旧结构回答');
    assert.equal(fixture.store.getById('symlink-session'), null);
  } finally {
    cleanup(fixture);
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});
