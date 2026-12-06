import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  parseGate3Verdict,
  type StudioAiStreamRequest,
  type StudioAiTextStreamer,
} from '../src/lib/studio/ai-audit';
import { streamStudioL3Audit } from '../src/lib/studio/client-api';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import {
  createStudioAuditPostHandler,
  createStudioCorpusGetHandler,
} from '../src/lib/studio/http-handlers';
const FAKE_KEY = 'sk-' + 'live1234567890abcdef';
const FAKE_TEST_KEY = 'sk-' + 'liveSecretToken987654321';
const FAKE_SCRIPT_KEY = 'sk-' + 'scriptSecretToken987654321';

import type {
  StudioCorpusPayload,
  StudioL3AuditRecord,
  StudioL3AuditSseEvent,
  StudioStateFile,
} from '../src/lib/studio/types';

function writeKbFile(root: string, relPath: string, content: string): void {
  const absPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}

function makeAuditRequest(body: unknown): Request {
  return new Request('http://localhost/api/studio/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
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
        docs: { 'wiki/ai-agent/01': { docId: 'wiki/ai-agent/01', streak: 3 } },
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
    assertUntouched() {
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

async function readSseEvents(res: Response): Promise<StudioL3AuditSseEvent[]> {
  assert.ok(res.body, 'expected SSE ReadableStream body');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const events: StudioL3AuditSseEvent[] = [];

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      events.push(JSON.parse(line.slice(5).trim()) as StudioL3AuditSseEvent);
    }
  }
  if (buf.trim().startsWith('data:')) {
    events.push(JSON.parse(buf.trim().slice(5).trim()) as StudioL3AuditSseEvent);
  }
  return events;
}

test('POST /api/studio/audit mode=l3 streams SSE deltas, builds prompt context safely, archives to .kb/studio-sessions/ & studio-state.json, and leaves review/interview sidecars untouched', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-l3-pass-'));
  try {
    const sentinel = seedIsolatedSidecars(tmpKb);

    writeKbFile(
      tmpKb,
      '.kb/studio-redaction.local.json',
      JSON.stringify(
        {
          version: 1,
          blocked_terms: ['SecretCorpInternalName', 'ProjectTitanCodename'],
          alias_map: {
            ProjectTitanCodename: '某三层记忆调度系统',
            SecretCorpInternalName: '某在线工程团队',
          },
          sensitive_patterns: [],
          project_policies: {
            'self/projects/orion-memory.md': {
              policy: 'abstract_only',
              reason: '仅允许公开抽象架构与离线评测基线',
            },
          },
        },
        null,
        2
      )
    );

    writeKbFile(
      tmpKb,
      'self/projects/orion-memory.md',
      `---
title: Orion 库存同步实战
domain: ai-agent
status: evergreen
---
# Orion 库存同步实战

内部代号 ProjectTitanCodename 在某在线工程团队落地，离线评测集共 300 条样本，召回率稳定。
`
    );

    writeKbFile(
      tmpKb,
      'wiki/demo/05-memory.md',
      `---
title: 三层记忆隔离机制
domain: ai-agent
status: evergreen
---
# 三层记忆隔离机制
按库存预占、释放与对账分层隔离。
`
    );

    // Pre-seed studio-state.json with rehearsal + publishChannels + flywheel to ensure non-destructive preservation
    const existingState: StudioStateFile = {
      version: 1,
      updatedAt: '2026-12-02T00:00:00.000Z',
      packets: {
        'l3-clean-topic': {
          rehearsals: [
            {
              id: 'run-1',
              timestamp: '2026-12-02T00:00:00.000Z',
              durationSec: 45,
              targetTotalSec: 40,
              overtimeSec: 5,
              stumbleSceneIds: ['s01'],
            },
          ],
          confirmedAssetHashes: { '01-article.md#code-1': 'deadbeef' },
          publishChannels: { wechat: { status: 'published', url: 'https://example.com/post' } },
          flywheel: [
            {
              id: 'fw-1',
              question: '三层记忆如何淘汰过期事实？',
              status: 'open',
              createdAt: '2026-12-02T00:00:00.000Z',
            },
          ],
        },
      },
    };
    writeKbFile(tmpKb, '.kb/studio-state.json', JSON.stringify(existingState, null, 2));

    writeKbFile(
      tmpKb,
      'studio/l3-clean-topic/00-brief.md',
      `---
title: 三层记忆工程取舍
slug: l3-clean-topic
stage: video-scripting
redaction_profile: strict
based_on:
  - ../../self/projects/orion-memory.md
  - ../../wiki/demo/05-memory.md
workspace:
  subpath: l3-clean-topic
  tracks: [video]
---
# 三层记忆工程取舍
`
    );

    writeKbFile(
      tmpKb,
      'studio/l3-clean-topic/01-article.md',
      `---
title: 三层记忆工程取舍长文
---
# 三层记忆工程取舍长文

在某在线工程团队实践中，某三层记忆调度系统在 300 条离线评测样本下保持稳定召回。
`
    );

    writeKbFile(
      tmpKb,
      'studio/l3-clean-topic/02-video-script.md',
      `---
title: 三层记忆工程取舍分镜
---
# 三层记忆工程取舍分镜

## Scene 01 · [开场]

<!-- studio:scene id=s01 type=hook-card article_ref=01-article.md#三层记忆工程取舍长文 target_sec=20 -->

> 我们用 **300 条离线评测样本** 验证了三层记忆隔离的稳定性，面向十万级请求场景保持安全降级。
`
    );

    const capturedRequests: StudioAiStreamRequest[] = [];
    const fakeAiStreamer: StudioAiTextStreamer = async (req) => {
      capturedRequests.push(req);
      const chunks = [
        '### 1. 组合反推泄密审计\n未发现可反推具体公司的唯一业务与架构特征组合。\n\n',
        '### 2. 长文 vs 口播跨稿事实口径漂移\n300 条离线评测样本口径与长文完全一致。\n\n',
        '```json verdict\n' +
          JSON.stringify(
            {
              passed: true,
              summary: '组合反推与跨稿事实口径审计均通过',
              fingerprintRisks: [],
              driftRisks: [],
            },
            null,
            2
          ) +
          '\n```\n',
      ];
      async function* gen() {
        for (const chunk of chunks) {
          yield chunk;
        }
      }
      return {
        textStream: gen(),
        provider: 'openai-compatible',
        modelId: 'fake-auditor-v1',
      };
    };

    const manager = new StudioCorpusManager(tmpKb);
    const auditPost = createStudioAuditPostHandler({
      getCorpusManager: () => manager,
      aiStreamer: fakeAiStreamer,
    });

    const res = await auditPost(makeAuditRequest({ slug: 'l3-clean-topic', mode: 'l3' }));
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type')?.includes('text/event-stream'));

    const events = await readSseEvents(res);
    const deltaText = events
      .filter((e) => typeof e.delta === 'string')
      .map((e) => e.delta)
      .join('');
    assert.ok(deltaText.includes('组合反推泄密审计'));
    assert.ok(deltaText.includes('跨稿事实口径漂移'));

    const doneEvent = events.find((e) => e.done === true);
    assert.ok(doneEvent, 'expected final done=true SSE event');
    assert.ok(doneEvent.record, 'expected record in final done event');
    assert.ok(doneEvent.l3Audit, 'expected l3Audit in final done event');
    assert.equal(doneEvent.l3Audit?.passed, true);
    assert.equal(doneEvent.l3Audit?.summary, '组合反推与跨稿事实口径审计均通过');
    assert.equal(doneEvent.l3Audit?.provider, 'openai-compatible');
    assert.equal(doneEvent.l3Audit?.modelId, 'fake-auditor-v1');
    assert.ok(doneEvent.state?.packets['l3-clean-topic']);

    // Verify prompt construction incorporated all required inputs without leaking raw blocked terms or forbid bodies
    assert.equal(capturedRequests.length, 1);
    const captured = capturedRequests[0];
    const combinedPrompt = `${captured.system}\n${captured.messages.map((m) => m.content).join('\n')}`;
    assert.ok(combinedPrompt.includes('组合反推'));
    assert.ok(combinedPrompt.includes('口径漂移') || combinedPrompt.includes('跨稿'));
    assert.ok(combinedPrompt.includes('strict'));
    assert.ok(combinedPrompt.includes('01-article.md'));
    assert.ok(combinedPrompt.includes('02-video-script.md'));
    assert.ok(combinedPrompt.includes('三层记忆工程取舍长文'));
    assert.ok(combinedPrompt.includes('300 条离线评测样本'));
    assert.ok(combinedPrompt.includes('某三层记忆调度系统'));
    assert.ok(combinedPrompt.includes('abstract_only'));
    assert.ok(combinedPrompt.includes('self/projects/orion-memory.md'));
    assert.equal(
      combinedPrompt.includes('ProjectTitanCodename'),
      false,
      'must mask raw alias_map keys/blocked terms in strict based_on excerpt before sending to LLM'
    );

    // Verify archive file in .kb/studio-sessions/l3-l3-clean-topic-*.json
    const sessionsDir = path.join(tmpKb, '.kb', 'studio-sessions');
    const archiveFiles = fs
      .readdirSync(sessionsDir)
      .filter((f) => f.startsWith('l3-l3-clean-topic-') && f.endsWith('.json'));
    assert.equal(archiveFiles.length, 1);
    const leftOverTmp = fs.readdirSync(sessionsDir).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(leftOverTmp, []);

    const archiveJson = JSON.parse(
      fs.readFileSync(path.join(sessionsDir, archiveFiles[0]), 'utf8')
    ) as { slug: string; verdict: { passed: boolean }; rawMarkdown: string; record: StudioL3AuditRecord };
    assert.equal(archiveJson.slug, 'l3-clean-topic');
    assert.equal(archiveJson.verdict.passed, true);
    assert.ok(archiveJson.rawMarkdown.includes('组合反推泄密审计'));
    assert.equal(archiveJson.record.id, doneEvent.record?.id);

    // Verify studio-state.json persisted l3Audits and preserved rehearsals, confirmedAssetHashes, publishChannels, flywheel
    const reloadedState = JSON.parse(
      fs.readFileSync(path.join(tmpKb, '.kb', 'studio-state.json'), 'utf8')
    ) as StudioStateFile;
    const pktState = reloadedState.packets['l3-clean-topic'];
    assert.equal(pktState.rehearsals.length, 1);
    assert.equal(pktState.rehearsals[0].id, 'run-1');
    assert.deepEqual(pktState.confirmedAssetHashes, { '01-article.md#code-1': 'deadbeef' });
    assert.deepEqual(pktState.publishChannels, {
      wechat: { status: 'published', url: 'https://example.com/post' },
    });
    assert.equal(pktState.flywheel?.length, 1);
    assert.equal(pktState.l3Audits?.length, 1);
    assert.equal(pktState.l3Audits?.[0].passed, true);

    // Also verify GET /api/studio/corpus reflects l3Status='passed' & green light
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const corpusRes = await corpusGet();
    assert.equal(corpusRes.status, 200);
    const corpusPayload = (await corpusRes.json()) as StudioCorpusPayload;
    const pkt = corpusPayload.packets.find((p) => p.slug === 'l3-clean-topic');
    assert.equal(pkt?.gate?.l3Status, 'passed');
    assert.equal(pkt?.gate?.latestL3Audit?.id, doneEvent.l3Audit?.id);
    assert.equal(pkt?.gate?.trafficLight, 'green');

    sentinel.assertUntouched();
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('Flagging L3 semantic risk turns green L1+L2 packet yellow across hot & cold reloads, preserves red when L1 blocks, and recovers to green on passing re-audit', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-l3-flag-'));
  try {
    writeKbFile(
      tmpKb,
      'self/projects/clean-proj.md',
      `---
title: 上下文调度实战
domain: ai-agent
status: evergreen
---
# 上下文调度实战
离线评测样本 160 条，平均压缩耗时 80ms。
`
    );

    writeKbFile(
      tmpKb,
      'studio/clean-topic/00-brief.md',
      `---
title: 上下文调度优化
slug: clean-topic
stage: video-scripting
redaction_profile: strict
based_on:
  - ../../self/projects/clean-proj.md
workspace:
  subpath: clean-topic
  tracks: [video]
---
# 上下文调度优化
`
    );

    writeKbFile(
      tmpKb,
      'studio/clean-topic/01-article.md',
      `---
title: 上下文调度优化长文
---
# 上下文调度优化长文

在 160 条离线样本评测中平均压缩耗时 80ms。
`
    );

    writeKbFile(
      tmpKb,
      'studio/clean-topic/02-video-script.md',
      `---
title: 上下文调度优化分镜
---
# 上下文调度优化分镜

## Scene 01 · [开场]

<!-- studio:scene id=s01 type=hook-card target_sec=18 -->

> 在 160 条离线样本中平均压缩仅 80ms。
`
    );

    // Second packet with L1 blocker (red)
    writeKbFile(
      tmpKb,
      'studio/blocked-topic/00-brief.md',
      `---
title: 阻断测试
slug: blocked-topic
stage: article
redaction_profile: strict
---
# 阻断测试
`
    );
    writeKbFile(
      tmpKb,
      'studio/blocked-topic/01-article.md',
      `---
title: 阻断长文
---
# 阻断长文
泄露密钥 ${FAKE_KEY}
`
    );

    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });

    // Before L3 runs: clean-topic is green & l3Status='not-run'
    const initialCorpus = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const initClean = initialCorpus.packets.find((p) => p.slug === 'clean-topic');
    assert.equal(initClean?.gate?.trafficLight, 'green');
    assert.equal(initClean?.gate?.l3Status, 'not-run');
    assert.equal(initClean?.gate?.latestL3Audit, undefined);

    let passNext = false;
    const toggleStreamer: StudioAiTextStreamer = async () => {
      const verdict = passNext
        ? {
            passed: true,
            summary: '复审通过：已消除特征组合指纹并对齐跨稿口径',
            fingerprintRisks: [],
            driftRisks: [],
          }
        : {
            passed: false,
            summary: '检出组合反推指纹与口播口径升级风险',
            fingerprintRisks: [
              {
                severity: 'high',
                location: '01-article.md#上下文调度优化长文',
                combination: '某行业 + 特定 AST 压缩 + 160 条离线集组合可反推业务线',
                reason: '特征组合在细分赛道具有高辨识度',
                suggestion: '弱化唯一业务组合，保留纯架构对比',
              },
            ],
            driftRisks: [
              {
                severity: 'medium',
                articleClaim: '离线评测集平均压缩耗时 80ms',
                scriptClaim: '口播省略“离线评测”限定语',
                reason: '可能被误解为线上生产 P99',
                suggestion: '口播显式补充“离线样本评测”前提',
              },
            ],
          };
      const text =
        '### 1. 组合反推泄密审计\n发现组合反推风险。\n\n```json verdict\n' +
        JSON.stringify(verdict, null, 2) +
        '\n```\n';
      async function* gen() {
        yield text;
      }
      return { textStream: gen(), provider: 'anthropic', modelId: 'claude-test' };
    };

    const auditPost = createStudioAuditPostHandler({
      getCorpusManager: () => manager,
      aiStreamer: toggleStreamer,
    });

    // 1. Flagging L3 turns clean-topic yellow
    const flagRes = await auditPost(makeAuditRequest({ slug: 'clean-topic', mode: 'l3' }));
    assert.equal(flagRes.status, 200);
    const flagEvents = await readSseEvents(flagRes);
    const flagDone = flagEvents.find((e) => e.done === true);
    assert.equal(flagDone?.l3Audit?.passed, false);
    assert.equal(flagDone?.l3Audit?.fingerprintRisks?.length, 1);
    assert.equal(flagDone?.l3Audit?.driftRisks?.length, 1);
    assert.equal(flagDone?.gate?.l3Status, 'flagged');
    assert.equal(flagDone?.gate?.trafficLight, 'yellow');

    // Hot GET /api/studio/corpus + L1+L2 POST /api/studio/audit preserve flagged yellow
    const flaggedCorpus = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const flaggedPkt = flaggedCorpus.packets.find((p) => p.slug === 'clean-topic');
    assert.equal(flaggedPkt?.gate?.l3Status, 'flagged');
    assert.equal(flaggedPkt?.gate?.trafficLight, 'yellow');
    assert.equal(flaggedPkt?.gate?.summary.canExportHandoff, true);
    assert.ok(flaggedPkt?.gate?.summary.headline.includes('Gate 3'));

    const l1l2Res = await auditPost(makeAuditRequest({ slug: 'clean-topic', mode: 'l1_l2' }));
    assert.equal(l1l2Res.status, 200);
    const l1l2Data = (await l1l2Res.json()) as { gate: { trafficLight: string; l3Status?: string } };
    assert.equal(l1l2Data.gate.l3Status, 'flagged');
    assert.equal(l1l2Data.gate.trafficLight, 'yellow');

    // Cold restart with brand new StudioCorpusManager reloads flagged yellow state
    const coldManager = new StudioCorpusManager(tmpKb);
    const coldCorpus = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => coldManager })()
    ).json()) as StudioCorpusPayload;
    const coldPkt = coldCorpus.packets.find((p) => p.slug === 'clean-topic');
    assert.equal(coldPkt?.gate?.l3Status, 'flagged');
    assert.equal(coldPkt?.gate?.trafficLight, 'yellow');
    assert.equal(coldCorpus.state.packets['clean-topic'].l3Audits?.length, 1);

    // 2. Flagged L3 on an L1-red packet keeps trafficLight='red'
    const redFlagRes = await auditPost(makeAuditRequest({ slug: 'blocked-topic', mode: 'l3' }));
    assert.equal(redFlagRes.status, 200);
    const redEvents = await readSseEvents(redFlagRes);
    const redDone = redEvents.find((e) => e.done === true);
    assert.equal(redDone?.gate?.l3Status, 'flagged');
    assert.equal(redDone?.gate?.trafficLight, 'red');

    // 3. Re-running passing L3 audit appends chronologically and restores green
    passNext = true;
    await new Promise((r) => setTimeout(r, 5));
    const passRes = await auditPost(makeAuditRequest({ slug: 'clean-topic', mode: 'l3' }));
    assert.equal(passRes.status, 200);
    const passEvents = await readSseEvents(passRes);
    const passDone = passEvents.find((e) => e.done === true);
    assert.equal(passDone?.l3Audit?.passed, true);
    assert.equal(passDone?.gate?.l3Status, 'passed');
    assert.equal(passDone?.gate?.trafficLight, 'green');
    assert.equal(passDone?.state?.packets['clean-topic'].l3Audits?.length, 2);
    assert.equal(passDone?.state?.packets['clean-topic'].l3Audits?.[0].passed, false);
    assert.equal(passDone?.state?.packets['clean-topic'].l3Audits?.[1].passed, true);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/audit mode=l3 returns 400 on unconfigured/invalid AI provider or bad input, 404 on missing packet, blocks symlinks & forbid docs, and handles missing JSON footer safely', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-l3-errors-'));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-l3-outside-'));
  const prevCwd = process.cwd();
  // 隔离本机 app/.env.local，确保“未配置 AI Provider”分支可复现。
  process.chdir(tmpKb);
  const prevEnv = {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    AI_PROVIDER: process.env.AI_PROVIDER,
  };
  try {
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.AI_PROVIDER;

    writeKbFile(
      tmpKb,
      '.kb/studio-redaction.local.json',
      JSON.stringify({
        version: 1,
        blocked_terms: [],
        alias_map: {},
        sensitive_patterns: [],
        project_policies: {
          'self/projects/forbid-doc.md': {
            policy: 'forbid',
            reason: '严禁向外部模型发送受保护项目正文',
          },
        },
      })
    );
    writeKbFile(
      tmpKb,
      'self/projects/forbid-doc.md',
      `---
title: 受限项目
domain: ai-agent
status: evergreen
---
# 受限项目
TOP_SECRET_FORBID_BODY_NEVER_SEND
`
    );
    writeKbFile(
      tmpKb,
      'studio/err-topic/00-brief.md',
      `---
title: 错误与边界校验
slug: err-topic
stage: article
redaction_profile: strict
based_on:
  - ../../self/projects/forbid-doc.md
---
# 错误与边界校验
`
    );
    writeKbFile(tmpKb, 'studio/err-topic/01-article.md', '# 正文\n安全文本。');

    // Symlink packet escaping kbRoot
    writeKbFile(outsideDir, 'secret-outside.md', '# OUTSIDE_SYMLINK_SECRET');
    writeKbFile(
      tmpKb,
      'studio/symlink-topic/00-brief.md',
      `---
title: Symlink Topic
slug: symlink-topic
stage: article
---
# Symlink Topic
`
    );
    fs.symlinkSync(
      path.join(outsideDir, 'secret-outside.md'),
      path.join(tmpKb, 'studio', 'symlink-topic', '01-article.md')
    );

    const manager = new StudioCorpusManager(tmpKb);

    // 1. Default handler without aiStreamer + unconfigured env -> 400 JSON (no session/state written)
    const defaultAuditPost = createStudioAuditPostHandler({ getCorpusManager: () => manager });

    const badProviderEnvRes = await defaultAuditPost(
      makeAuditRequest({ slug: 'err-topic', mode: 'l3' })
    );
    assert.equal(badProviderEnvRes.status, 400);
    const badProviderBody = (await badProviderEnvRes.json()) as { error?: string };
    assert.ok((badProviderBody.error?.length ?? 0) > 5);

    const placeholderKeyRes = await defaultAuditPost(
      makeAuditRequest({
        slug: 'err-topic',
        mode: 'l3',
        providerConfig: { provider: 'openai-compatible', apiKey: 'paste-your-key' },
      })
    );
    assert.equal(placeholderKeyRes.status, 400);

    // 2. 404 on missing packet
    const missingPacketRes = await defaultAuditPost(
      makeAuditRequest({ slug: 'does-not-exist', mode: 'l3' })
    );
    assert.equal(missingPacketRes.status, 404);

    // 3. 400 on traversal slug / invalid mode / malformed JSON
    const badSlugRes = await defaultAuditPost(makeAuditRequest({ slug: '../escape', mode: 'l3' }));
    assert.equal(badSlugRes.status, 400);
    const badModeRes = await defaultAuditPost(makeAuditRequest({ slug: 'err-topic', mode: 'l99' }));
    assert.equal(badModeRes.status, 400);
    const badJsonRes = await defaultAuditPost(makeAuditRequest('{not-json'));
    assert.equal(badJsonRes.status, 400);

    assert.equal(
      fs.existsSync(path.join(tmpKb, '.kb', 'studio-state.json')),
      false,
      'failed 400/404 L3 audits must not create studio-state.json'
    );

    // 4. Forbid policy body & outside symlink are never sent to aiStreamer; missing JSON footer fails safe
    const seenPrompts: string[] = [];
    const malformedStreamer: StudioAiTextStreamer = async (req) => {
      seenPrompts.push(`${req.system}\n${req.messages.map((m) => m.content).join('\n')}`);
      async function* gen() {
        yield '### 1. 组合反推泄密审计\n模型直接输出了纯文本分析但未附 JSON verdict 块。';
      }
      return { textStream: gen(), provider: 'openai-compatible', modelId: 'stub' };
    };

    const injectedPost = createStudioAuditPostHandler({
      getCorpusManager: () => manager,
      aiStreamer: malformedStreamer,
    });

    const forbidRes = await injectedPost(makeAuditRequest({ slug: 'err-topic', mode: 'l3' }));
    assert.equal(forbidRes.status, 200);
    const forbidEvents = await readSseEvents(forbidRes);
    const forbidDone = forbidEvents.find((e) => e.done === true);
    assert.equal(forbidDone?.l3Audit?.passed, false, 'missing JSON verdict must fail safe to passed=false');
    assert.equal(
      seenPrompts[0].includes('TOP_SECRET_FORBID_BODY_NEVER_SEND'),
      false,
      'forbid doc body must not be sent to LLM'
    );

    const symRes = await injectedPost(makeAuditRequest({ slug: 'symlink-topic', mode: 'l3' }));
    assert.equal(symRes.status, 200);
    await readSseEvents(symRes);
    assert.equal(
      seenPrompts[1].includes('OUTSIDE_SYMLINK_SECRET'),
      false,
      'outside symlink content must never be read into L3 prompt'
    );
  } finally {
    process.chdir(prevCwd);
    if (prevEnv.OPENAI_API_KEY !== undefined) process.env.OPENAI_API_KEY = prevEnv.OPENAI_API_KEY;
    if (prevEnv.ANTHROPIC_API_KEY !== undefined) process.env.ANTHROPIC_API_KEY = prevEnv.ANTHROPIC_API_KEY;
    if (prevEnv.AI_PROVIDER !== undefined) process.env.AI_PROVIDER = prevEnv.AI_PROVIDER;
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('parseGate3Verdict handles sentinel comments, contradictory high/medium risks, and streamStudioL3Audit client SSE consumption', async () => {
  const commentVerdict = parseGate3Verdict(
    '分析完成\n<!-- studio:verdict {"passed":true,"summary":"有高危特征但模型误标passed","fingerprintRisks":[{"severity":"high","combination":"特定组合","reason":"可反推","suggestion":"泛化"}]} -->'
  );
  assert.equal(commentVerdict.passed, false, 'high severity risk must override passed=true');
  assert.equal(commentVerdict.fingerprintRisks.length, 1);

  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-l3-client-'));
  const origFetch = globalThis.fetch;
  try {
    writeKbFile(
      tmpKb,
      'studio/client-sse/00-brief.md',
      '---\ntitle: Client SSE\nslug: client-sse\nstage: article\nredaction_profile: strict\n---\n'
    );
    writeKbFile(tmpKb, 'studio/client-sse/01-article.md', '# Long Article\n设计目标为亚秒级响应。');
    writeKbFile(
      tmpKb,
      'studio/client-sse/02-video-script.md',
      '# Script\n> 实测线上响应稳定在毫秒级。'
    );

    const manager = new StudioCorpusManager(tmpKb);
    const handler = createStudioAuditPostHandler({
      getCorpusManager: () => manager,
      aiStreamer: async () => {
        async function* gen() {
          yield '### 1. 组合反推泄密审计\n干净。\n';
          yield '### 2. 跨稿口径漂移\n设计目标被口播改写为实测线上。\n';
          yield '```json verdict\n' +
            JSON.stringify({
              passed: false,
              summary: '口播将设计目标表述为线上实测',
              fingerprintRisks: [],
              driftRisks: [
                {
                  severity: 'medium',
                  articleClaim: '设计目标为亚秒级响应',
                  scriptClaim: '实测线上响应稳定在毫秒级',
                  reason: '限定条件丢失且口径升级',
                  suggestion: '明确标注为设计目标',
                },
              ],
            }) +
            '\n```';
        }
        return { textStream: gen(), provider: 'openai-compatible', modelId: 'client-test' };
      },
    });

    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      return handler(
        new Request('http://localhost/api/studio/audit', {
          method: init?.method ?? 'POST',
          headers: init?.headers,
          body: init?.body,
        })
      );
    }) as typeof fetch;

    let streamed = '';
    const clientRes = await streamStudioL3Audit({
      slug: 'client-sse',
      providerConfig: { provider: 'openai-compatible', model: 'client-test' },
      onDelta: (d) => {
        streamed += d;
      },
    });
    assert.ok(streamed.includes('组合反推泄密审计'));
    assert.equal(clientRes.l3Audit.passed, false);
    assert.equal(clientRes.l3Audit.driftRisks?.length, 1);
    assert.equal(clientRes.gate?.l3Status, 'flagged');
    assert.equal(clientRes.gate?.trafficLight, 'yellow');
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/audit mode=l3 scrubs blocked_terms, sensitive_patterns, and built-in secrets from 01-article.md and 02-video-script.md before calling aiStreamer while keeping L1 red trafficLight', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-l3-scrub-'));
  try {
    writeKbFile(
      tmpKb,
      '.kb/studio-redaction.local.json',
      JSON.stringify(
        {
          version: 1,
          blocked_terms: ['TopSecretCorpName', 'InternalProjCodename'],
          alias_map: {
            InternalProjCodename: '某核心调度系统',
          },
          sensitive_patterns: [
            {
              id: 'inc-ticket',
              label: '内部事故单号',
              pattern: '\\bINC-[0-9]{4,}\\b',
              flags: '',
              severity: 'warn',
            },
          ],
          project_policies: {},
        },
        null,
        2
      )
    );

    for (const profile of ['strict', 'public'] as const) {
      const slug = `l3-scrub-${profile}`;
      writeKbFile(
        tmpKb,
        `studio/${slug}/00-brief.md`,
        `---
title: 脱敏外发审查 (${profile})
slug: ${slug}
stage: video-scripting
redaction_profile: ${profile}
---
# 脱敏外发审查
`
      );

      writeKbFile(
        tmpKb,
        `studio/${slug}/01-article.md`,
        `---
title: 草稿泄露样本
---
# 草稿泄露样本

我们在 TopSecretCorpName 部署了 InternalProjCodename（工单 INC-8848）。
测试 Key：${FAKE_TEST_KEY}，内网接口：https://admin.acme.internal/ops，节点 10.24.8.15。
本机路径：/home/example-user/private-repo/key.pem。
安全工程结论：离线评测样本保持稳定收敛。
`
      );

      writeKbFile(
        tmpKb,
        `studio/${slug}/02-video-script.md`,
        `---
title: 分镜草稿泄露样本
---
# 分镜草稿泄露样本

## Scene 01 · [开场]

<!-- studio:scene id=s01 type=hook-card target_sec=15 -->

> 在 TopSecretCorpName 接入 ${FAKE_SCRIPT_KEY} 后的口播草稿。

\`\`\`yaml visual
layout: title-hook
steps:
  - at: 0s | action: show | target: "InternalProjCodename 节点 10.24.8.15"
\`\`\`
`
      );
    }

    const capturedRequests: StudioAiStreamRequest[] = [];
    const spyStreamer: StudioAiTextStreamer = async (req) => {
      capturedRequests.push(req);
      async function* gen() {
        yield '### 1. 组合反推泄密审计\n安全。\n\n```json verdict\n{"passed":true,"summary":"已基于脱敏文本完成语义核查","fingerprintRisks":[],"driftRisks":[]}\n```\n';
      }
      return { textStream: gen(), provider: 'openai-compatible', modelId: 'spy-model' };
    };

    const manager = new StudioCorpusManager(tmpKb);
    const auditPost = createStudioAuditPostHandler({
      getCorpusManager: () => manager,
      aiStreamer: spyStreamer,
    });

    for (const profile of ['strict', 'public'] as const) {
      const slug = `l3-scrub-${profile}`;
      const res = await auditPost(makeAuditRequest({ slug, mode: 'l3' }));
      assert.equal(res.status, 200);
      const events = await readSseEvents(res);
      const done = events.find((e) => e.done === true);
      assert.equal(done?.gate?.trafficLight, 'red', `L1 red light must remain red for ${slug}`);
      assert.ok((done?.gate?.summary.gate1BlockCount ?? 0) >= 1);
    }

    assert.equal(capturedRequests.length, 2);
    for (const req of capturedRequests) {
      const combined = `${req.system}\n${req.messages.map((m) => m.content).join('\n')}`;
      assert.ok(combined.includes('[REDACTED]'), 'expected [REDACTED] placeholder in scrubbed prompt');
      assert.ok(combined.includes('安全工程结论：离线评测样本保持稳定收敛'));
      for (const secret of [
        'TopSecretCorpName',
        'InternalProjCodename',
        'INC-8848',
        FAKE_TEST_KEY,
        FAKE_SCRIPT_KEY,
        'admin.acme.internal',
        '10.24.8.15',
        '/home/example-user/private-repo/key.pem',
      ]) {
        assert.equal(
          combined.includes(secret),
          false,
          `raw secret "${secret}" must NEVER leave the machine to aiStreamer`
        );
      }
    }
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
