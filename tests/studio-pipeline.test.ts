import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import {
  createStudioCorpusGetHandler,
  createStudioStatePostHandler,
} from '../src/lib/studio/http-handlers';
import { StudioStore } from '../src/lib/studio/store';
import type { StudioCorpusPayload, StudioStateMutationResponse } from '../src/lib/studio/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');
const TEMPLATES_DIR = path.join(APP_ROOT, 'doc-templates');

function setupSamplePacket(tmpKb: string, slug = 'sample-topic') {
  const dir = path.join(tmpKb, 'studio', slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(TEMPLATES_DIR, '07-studio-brief.template.md'), path.join(dir, '00-brief.md'));
  fs.copyFileSync(path.join(TEMPLATES_DIR, '08-studio-article.template.md'), path.join(dir, '01-article.md'));
  fs.copyFileSync(
    path.join(TEMPLATES_DIR, '09-studio-video-script.template.md'),
    path.join(dir, '02-video-script.md')
  );

  // Seed KB docs so targetDocId links resolve cleanly against kbDocs
  const wikiDir = path.join(tmpKb, 'wiki', 'ai-agent');
  const selfDir = path.join(tmpKb, 'self', 'projects');
  fs.mkdirSync(wikiDir, { recursive: true });
  fs.mkdirSync(selfDir, { recursive: true });
  fs.writeFileSync(
    path.join(wikiDir, '05-memory-systems.md'),
    `---\ntitle: Agent 记忆系统\ndomain: ai-agent\nstatus: evergreen\n---\n# Agent 记忆系统\n\n核心内容。\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(selfDir, 'orion-inventory-sync.md'),
    `---\ntitle: Orion 库存同步压缩\ndomain: ai-agent\nstatus: evergreen\n---\n# Orion\n\n实战复盘。\n`,
    'utf8'
  );

  return dir;
}

function seedIsolatedSidecars(tmpKb: string) {
  const kbDir = path.join(tmpKb, '.kb');
  const interviewSessionsDir = path.join(kbDir, 'interview-sessions');
  fs.mkdirSync(interviewSessionsDir, { recursive: true });

  const reviewFile = path.join(kbDir, 'review-state.json');
  const interviewFile = path.join(kbDir, 'interview-state.json');
  const interviewSessionFile = path.join(interviewSessionsDir, 'mock-01.json');

  const reviewBytes = Buffer.from(
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2026-12-01T00:00:00.000Z',
        docs: { 'wiki/demo/05-memory': { docId: 'wiki/demo/05-memory', streak: 3 } },
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  const interviewBytes = Buffer.from(
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2026-12-01T00:00:00.000Z',
        cards: {},
        scripts: { 'orion-60s': { scriptId: 'orion-60s', hardSegmentIds: ['seg-1'], runs: [] } },
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  const interviewSessionBytes = Buffer.from('{"id":"mock-01","turns":[]}\n', 'utf8');

  fs.writeFileSync(reviewFile, reviewBytes);
  fs.writeFileSync(interviewFile, interviewBytes);
  fs.writeFileSync(interviewSessionFile, interviewSessionBytes);

  return {
    assertSidecarsUntouched() {
      assert.deepEqual(fs.readFileSync(reviewFile), reviewBytes, 'review-state.json must be untouched');
      assert.deepEqual(fs.readFileSync(interviewFile), interviewBytes, 'interview-state.json must be untouched');
      assert.deepEqual(
        fs.readFileSync(interviewSessionFile),
        interviewSessionBytes,
        'interview-sessions must be untouched'
      );
    },
  };
}

function postStateReq(body: unknown) {
  return new Request('http://localhost/api/studio/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('POST /api/studio/state update_publish_channel persists channel statuses and HTTPS URLs across cold reload, rejects local paths (400), preserves existing state, and leaves sidecars untouched', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pipeline-ch-'));
  try {
    setupSamplePacket(tmpKb, 'sample-topic');
    const sentinel = seedIsolatedSidecars(tmpKb);

    // Pre-seed studio-state.json with rehearsal, confirmedAssetHashes, and l3Audits to verify preservation
    const stateFile = path.join(tmpKb, '.kb', 'studio-state.json');
    fs.writeFileSync(
      stateFile,
      JSON.stringify(
        {
          version: 1,
          updatedAt: '2026-12-02T00:00:00.000Z',
          packets: {
            'sample-topic': {
              rehearsals: [
                {
                  id: 'run-1',
                  timestamp: '2026-12-02T00:00:00.000Z',
                  durationSec: 75,
                  targetTotalSec: 78,
                  overtimeSec: 0,
                  stumbleSceneIds: [],
                },
              ],
              confirmedAssetHashes: { '01-article.md#mermaid-1': 'hash-keep' },
              l3Audits: [
                {
                  id: 'l3-1',
                  timestamp: '2026-12-02T00:00:00.000Z',
                  summary: 'No semantic leaks',
                  passed: true,
                },
              ],
            },
          },
        },
        null,
        2
      ) + '\n',
      'utf8'
    );

    const manager1 = new StudioCorpusManager(tmpKb);
    const postHandler1 = createStudioStatePostHandler({ getCorpusManager: () => manager1 });

    // Reject local filesystem paths & non-http schemes with 400
    for (const badUrl of [
      '/path/to/secret.md',
      'file:///example/path/to/video.mp4',
      '~/studio-workspace/sample-topic',
      'C:\\example\\demo\\file.md',
      'javascript:alert(1)',
      'https://',
    ]) {
      const badRes = await postHandler1(
        postStateReq({
          action: 'update_publish_channel',
          slug: 'sample-topic',
          channel: 'wechat',
          status: 'published',
          url: badUrl,
        })
      );
      assert.equal(badRes.status, 400, `Expected 400 for non-HTTP URL: ${badUrl}`);
    }

    // Reject invalid status & unsafe channel key with 400
    const badStatusRes = await postHandler1(
      postStateReq({
        action: 'update_publish_channel',
        slug: 'sample-topic',
        channel: 'wechat',
        status: 'invalid-status',
      })
    );
    assert.equal(badStatusRes.status, 400);

    const badChannelRes = await postHandler1(
      postStateReq({
        action: 'update_publish_channel',
        slug: 'sample-topic',
        channel: '../escape',
        status: 'planned',
      })
    );
    assert.equal(badChannelRes.status, 400);

    // 404 for unknown packet slug
    const missingSlugRes = await postHandler1(
      postStateReq({
        action: 'update_publish_channel',
        slug: 'does-not-exist',
        channel: 'wechat',
        status: 'published',
        url: 'https://mp.weixin.qq.com/s/test',
      })
    );
    assert.equal(missingSlugRes.status, 404);

    // 200 valid updates
    const res1 = await postHandler1(
      postStateReq({
        action: 'update_publish_channel',
        slug: 'sample-topic',
        channel: 'wechat',
        status: 'published',
        url: 'https://mp.weixin.qq.com/s/agent-memory-123',
        notes: '首日打开率 百分之十二',
      })
    );
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as StudioStateMutationResponse;
    const pktState1 = body1.state.packets['sample-topic'];
    assert.equal(pktState1.publishChannels?.wechat?.status, 'published');
    assert.equal(pktState1.publishChannels?.wechat?.url, 'https://mp.weixin.qq.com/s/agent-memory-123');
    assert.equal(pktState1.publishChannels?.wechat?.notes, '首日打开率 百分之十二');
    assert.ok(pktState1.publishChannels?.wechat?.publishedAt, 'publishedAt should auto-populate when published');

    const res2 = await postHandler1(
      postStateReq({
        action: 'update_publish_channel',
        slug: 'sample-topic',
        channel: 'demo_repo',
        status: 'ready',
        url: 'https://github.com/ConquerTime/agent-memory-demo',
      })
    );
    assert.equal(res2.status, 200);

    // Clear URL with empty string should succeed with 200 and remove url
    const res3 = await postHandler1(
      postStateReq({
        action: 'update_publish_channel',
        slug: 'sample-topic',
        channel: 'bilibili',
        status: 'drafting',
        url: '',
        notes: '分镜录音中',
      })
    );
    assert.equal(res3.status, 200);
    const body3 = (await res3.json()) as StudioStateMutationResponse;
    assert.equal(body3.state.packets['sample-topic'].publishChannels?.bilibili?.status, 'drafting');
    assert.equal(body3.state.packets['sample-topic'].publishChannels?.bilibili?.url, undefined);

    // Verify existing rehearsals, confirmedAssetHashes, and l3Audits are preserved untouched
    assert.equal(body3.state.packets['sample-topic'].rehearsals.length, 1);
    assert.deepEqual(body3.state.packets['sample-topic'].confirmedAssetHashes, {
      '01-article.md#mermaid-1': 'hash-keep',
    });
    assert.equal(body3.state.packets['sample-topic'].l3Audits?.length, 1);
    assert.equal(body3.state.packets['sample-topic'].l3Audits?.[0]?.summary, 'No semantic leaks');

    // No leftover .tmp files
    const tmpFiles = fs.readdirSync(path.join(tmpKb, '.kb')).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(tmpFiles, []);

    // Cold reload with brand new StudioCorpusManager + StudioStore
    const coldManager = new StudioCorpusManager(tmpKb);
    const coldGet = createStudioCorpusGetHandler({ getCorpusManager: () => coldManager });
    const coldPayload = (await (await coldGet()).json()) as StudioCorpusPayload;
    const coldPkt = coldPayload.state.packets['sample-topic'];
    assert.equal(coldPkt.publishChannels?.wechat?.status, 'published');
    assert.equal(coldPkt.publishChannels?.wechat?.url, 'https://mp.weixin.qq.com/s/agent-memory-123');
    assert.equal(coldPkt.publishChannels?.demo_repo?.url, 'https://github.com/ConquerTime/agent-memory-demo');
    assert.equal(coldPkt.publishChannels?.bilibili?.status, 'drafting');
    assert.equal(coldPkt.l3Audits?.length, 1);

    const coldStore = new StudioStore(tmpKb);
    const reloadedDirect = coldStore.getPacketState('sample-topic');
    assert.equal(reloadedDirect.publishChannels?.wechat?.notes, '首日打开率 百分之十二');

    sentinel.assertSidecarsUntouched();
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/state add_flywheel_item validates inputs, persists flywheel items linked to wiki/self docs across cold reload, and keeps sidecars untouched', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pipeline-add-fw-'));
  try {
    setupSamplePacket(tmpKb, 'sample-topic');
    const sentinel = seedIsolatedSidecars(tmpKb);

    const manager1 = new StudioCorpusManager(tmpKb);
    const postHandler1 = createStudioStatePostHandler({ getCorpusManager: () => manager1 });

    // Seed publish channel first to verify add_flywheel_item preserves it
    const chRes = await postHandler1(
      postStateReq({
        action: 'update_publish_channel',
        slug: 'sample-topic',
        channel: 'bilibili',
        status: 'published',
        url: 'https://www.bilibili.com/video/BV1test123',
      })
    );
    assert.equal(chRes.status, 200);

    // 400 on blank question
    const emptyQRes = await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'sample-topic',
        question: '   ',
        kind: 'question',
      })
    );
    assert.equal(emptyQRes.status, 400);

    // 400 on invalid kind
    const badKindRes = await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'sample-topic',
        question: '有效问题',
        kind: 'invalid-kind',
      })
    );
    assert.equal(badKindRes.status, 400);

    // 400 on unsafe targetDocId path traversal
    const badDocRes = await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'sample-topic',
        question: '有效问题',
        targetDocId: '../../etc/passwd',
      })
    );
    assert.equal(badDocRes.status, 400);

    // 404 on unknown packet slug
    const missingSlugRes = await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'missing-topic',
        question: '有效问题',
      })
    );
    assert.equal(missingSlugRes.status, 404);

    // 200 add empirical-finding linked to wiki doc
    const addRes1 = await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'sample-topic',
        question: '情节记忆的摘要合并触发阈值如何按 Token 与回合数联合设定？',
        kind: 'empirical-finding',
        targetDocId: 'wiki/demo/05-memory',
        notes: 'B站高赞评论实测反馈',
      })
    );
    assert.equal(addRes1.status, 200);
    const body1 = (await addRes1.json()) as StudioStateMutationResponse;
    const fw1 = body1.state.packets['sample-topic'].flywheel ?? [];
    assert.equal(fw1.length, 1);
    assert.ok(fw1[0].id.length > 0);
    assert.equal(fw1[0].question, '情节记忆的摘要合并触发阈值如何按 Token 与回合数联合设定？');
    assert.equal(fw1[0].kind, 'empirical-finding');
    assert.equal(fw1[0].targetDocId, 'wiki/demo/05-memory');
    assert.equal(fw1[0].notes, 'B站高赞评论实测反馈');
    assert.equal(fw1[0].status, 'open');
    assert.ok(fw1[0].createdAt);

    // 200 add challenge linked to self doc
    const addRes2 = await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'sample-topic',
        question: '三轮以内对话直接全量拼接的拐点是否会因模型价格下降而上移？',
        kind: 'challenge',
        targetDocId: 'self/projects/orion-inventory-sync',
      })
    );
    assert.equal(addRes2.status, 200);
    const body2 = (await addRes2.json()) as StudioStateMutationResponse;
    assert.equal(body2.state.packets['sample-topic'].flywheel?.length, 2);

    // Cold reload verifies both flywheel items and publishChannels survive cleanly
    const coldManager = new StudioCorpusManager(tmpKb);
    const coldGet = createStudioCorpusGetHandler({ getCorpusManager: () => coldManager });
    const coldPayload = (await (await coldGet()).json()) as StudioCorpusPayload;
    const reloadedPkt = coldPayload.state.packets['sample-topic'];
    assert.equal(reloadedPkt.flywheel?.length, 2);
    assert.equal(reloadedPkt.publishChannels?.bilibili?.url, 'https://www.bilibili.com/video/BV1test123');
    const targetIds = new Set(reloadedPkt.flywheel?.map((i) => i.targetDocId));
    assert.equal(targetIds.has('wiki/demo/05-memory'), true);
    assert.equal(targetIds.has('self/projects/orion-inventory-sync'), true);

    sentinel.assertSidecarsUntouched();
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/state update_flywheel_item toggles open/resolved with resolvedAt, edits fields & targetDocId, returns 404 on unknown item ID, and persists across cold reload', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pipeline-upd-fw-'));
  try {
    setupSamplePacket(tmpKb, 'sample-topic');
    const sentinel = seedIsolatedSidecars(tmpKb);

    const manager1 = new StudioCorpusManager(tmpKb);
    const postHandler1 = createStudioStatePostHandler({ getCorpusManager: () => manager1 });

    // Seed one item
    const addRes = await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'sample-topic',
        question: '初版问题：滑动窗口几轮合适？',
        kind: 'question',
        targetDocId: 'wiki/demo/05-memory',
        notes: '初版备注',
      })
    );
    assert.equal(addRes.status, 200);
    const addedBody = (await addRes.json()) as StudioStateMutationResponse;
    const itemId = addedBody.state.packets['sample-topic'].flywheel![0].id;

    // 404 on unknown item ID
    const missingItemRes = await postHandler1(
      postStateReq({
        action: 'update_flywheel_item',
        slug: 'sample-topic',
        id: 'fw-does-not-exist',
        status: 'resolved',
      })
    );
    assert.equal(missingItemRes.status, 404);

    // 400 on blank question update
    const blankQRes = await postHandler1(
      postStateReq({
        action: 'update_flywheel_item',
        slug: 'sample-topic',
        id: itemId,
        question: '   ',
      })
    );
    assert.equal(blankQRes.status, 400);

    // 200 resolve + edit question/kind/targetDocId/notes
    const resolveRes = await postHandler1(
      postStateReq({
        action: 'update_flywheel_item',
        slug: 'sample-topic',
        id: itemId,
        status: 'resolved',
        question: '已定稿：3 轮以内直接保留原文，超过 3 轮触发摘要合并',
        kind: 'empirical-finding',
        targetDocId: 'self/projects/orion-inventory-sync',
        notes: '已同步回 self/projects/orion-inventory-sync.md',
      })
    );
    assert.equal(resolveRes.status, 200);
    const resolvedBody = (await resolveRes.json()) as StudioStateMutationResponse;
    const resolvedItem = resolvedBody.state.packets['sample-topic'].flywheel![0];
    assert.equal(resolvedItem.status, 'resolved');
    assert.ok(resolvedItem.resolvedAt, 'resolvedAt must be set when resolved');
    assert.equal(resolvedItem.question, '已定稿：3 轮以内直接保留原文，超过 3 轮触发摘要合并');
    assert.equal(resolvedItem.kind, 'empirical-finding');
    assert.equal(resolvedItem.targetDocId, 'self/projects/orion-inventory-sync');
    assert.equal(resolvedItem.notes, '已同步回 self/projects/orion-inventory-sync.md');

    // Cold reload verifies resolved state
    const coldMgr1 = new StudioCorpusManager(tmpKb);
    const coldPayload1 = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => coldMgr1 })()
    ).json()) as StudioCorpusPayload;
    const coldItem1 = coldPayload1.state.packets['sample-topic'].flywheel![0];
    assert.equal(coldItem1.status, 'resolved');
    assert.ok(coldItem1.resolvedAt);

    // Reopen back to open and unlink targetDocId/notes with empty strings
    const reopenRes = await postHandler1(
      postStateReq({
        action: 'update_flywheel_item',
        slug: 'sample-topic',
        id: itemId,
        status: 'open',
        targetDocId: '',
        notes: '',
      })
    );
    assert.equal(reopenRes.status, 200);
    const reopenedBody = (await reopenRes.json()) as StudioStateMutationResponse;
    const reopenedItem = reopenedBody.state.packets['sample-topic'].flywheel![0];
    assert.equal(reopenedItem.status, 'open');
    assert.equal(reopenedItem.resolvedAt, undefined);
    assert.equal(reopenedItem.targetDocId, undefined);
    assert.equal(reopenedItem.notes, undefined);

    sentinel.assertSidecarsUntouched();
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/state delete_flywheel_item deletes cleanly, returns 404 on unknown item ID, normalizes malformed state, and leaves sidecars untouched', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pipeline-del-fw-'));
  try {
    setupSamplePacket(tmpKb, 'sample-topic');
    const sentinel = seedIsolatedSidecars(tmpKb);

    const manager1 = new StudioCorpusManager(tmpKb);
    const postHandler1 = createStudioStatePostHandler({ getCorpusManager: () => manager1 });

    // Add two items
    await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'sample-topic',
        question: '保留条目 A',
        kind: 'question',
        targetDocId: 'wiki/demo/05-memory',
      })
    );
    const secondRes = await postHandler1(
      postStateReq({
        action: 'add_flywheel_item',
        slug: 'sample-topic',
        question: '待删除条目 B',
        kind: 'challenge',
      })
    );
    const secondBody = (await secondRes.json()) as StudioStateMutationResponse;
    const listBefore = secondBody.state.packets['sample-topic'].flywheel!;
    assert.equal(listBefore.length, 2);
    const keepItem = listBefore.find((i) => i.question === '保留条目 A')!;
    const deleteItem = listBefore.find((i) => i.question === '待删除条目 B')!;

    // 404 on unknown id
    const missingDelRes = await postHandler1(
      postStateReq({
        action: 'delete_flywheel_item',
        slug: 'sample-topic',
        id: 'fw-non-existent',
      })
    );
    assert.equal(missingDelRes.status, 404);

    // 404 on unknown slug
    const missingSlugRes = await postHandler1(
      postStateReq({
        action: 'delete_flywheel_item',
        slug: 'no-such-slug',
        id: deleteItem.id,
      })
    );
    assert.equal(missingSlugRes.status, 404);

    // 200 delete item B
    const delRes = await postHandler1(
      postStateReq({
        action: 'delete_flywheel_item',
        slug: 'sample-topic',
        id: deleteItem.id,
      })
    );
    assert.equal(delRes.status, 200);
    const delBody = (await delRes.json()) as StudioStateMutationResponse;
    assert.equal(delBody.state.packets['sample-topic'].flywheel?.length, 1);
    assert.equal(delBody.state.packets['sample-topic'].flywheel?.[0]?.id, keepItem.id);

    // Cold reload verifies deletion persisted
    const coldMgr = new StudioCorpusManager(tmpKb);
    const coldPayload = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => coldMgr })()
    ).json()) as StudioCorpusPayload;
    assert.equal(coldPayload.state.packets['sample-topic'].flywheel?.length, 1);
    assert.equal(coldPayload.state.packets['sample-topic'].flywheel?.[0]?.question, '保留条目 A');

    // Verify normalizePacketState strips malformed flywheel/channel entries gracefully on load
    const stateFile = path.join(tmpKb, '.kb', 'studio-state.json');
    const rawState = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    rawState.packets['sample-topic'].flywheel.push(
      null,
      { id: '', question: 'missing id' },
      { id: 'dup-1', question: 'valid', status: 'bogus-status', kind: 'bogus-kind' },
      { id: 'dup-1', question: 'duplicate ignored' }
    );
    rawState.packets['sample-topic'].publishChannels = {
      '': { status: 'planned' },
      wechat: { status: '  published  ', url: 123, notes: '  ok  ' },
      broken: 'not-an-object',
    };
    fs.writeFileSync(stateFile, JSON.stringify(rawState, null, 2), 'utf8');

    const normalizedStore = new StudioStore(tmpKb);
    const normalizedPkt = normalizedStore.getPacketState('sample-topic');
    assert.equal(normalizedPkt.flywheel?.length, 2);
    assert.equal(normalizedPkt.flywheel?.[1]?.id, 'dup-1');
    assert.equal(normalizedPkt.flywheel?.[1]?.status, 'open');
    assert.equal(normalizedPkt.flywheel?.[1]?.kind, undefined);
    assert.deepEqual(normalizedPkt.publishChannels, {
      wechat: { status: 'published', notes: 'ok' },
    });

    sentinel.assertSidecarsUntouched();
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
