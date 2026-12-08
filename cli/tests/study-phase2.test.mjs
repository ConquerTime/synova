import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempDir, makeKb, writeFile } from './helpers.mjs';

const cliBin = fileURLToPath(new URL('../bin/synova.js', import.meta.url));
const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
const node24Only = nodeMajor >= 24 ? false : '需要 Node.js >= 24 才能执行 CLI 黑盒测试';

function runCli(args, { cwd, env, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliBin, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`CLI 超时：synova ${args.join(' ')}\n${stdout}\n${stderr}`));
    }, timeoutMs);
    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function envFor(base) {
  return {
    ...process.env,
    SYNOVA_HOME: path.join(base, 'home'),
    SYNOVA_CONFIG_DIR: path.join(base, 'config'),
    NEXT_TELEMETRY_DISABLED: '1',
  };
}

function makePhase2Kb(base) {
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(
    path.join(kb, 'wiki/demo/standalone.md'),
    '---\ntitle: 待消化单篇\nstatus: inbox\n---\n# 待消化单篇\n\n正文。\n'
  );
  writeFile(
    path.join(kb, 'wiki/demo/plan-doc.md'),
    '---\ntitle: 计划核心文档\nstatus: inbox\n---\n# 计划核心文档\n\n正文。\n'
  );
  writeFile(
    path.join(kb, 'spaces/study-plans/demo.md'),
    `---
title: 示例学习计划
plan_status: active
---
# 示例学习计划

## 学习阶段

### 阶段一

1. [计划核心文档](../../wiki/demo/plan-doc.md)
`
  );

  const makeItem = (id, channel, relPath, status) => ({
    id,
    channel,
    kind: 'question',
    planId: null,
    relPath,
    layer: 'self',
    docKind: 'md',
    anchor: { kind: 'document' },
    targetPath: null,
    intent: 'deepen',
    note: '示例短板',
    aiSnapshot: null,
    dedupeKey: null,
    status,
    changeSummary: null,
    changedFiles: [],
    history: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    closedAt: null,
  });
  writeFile(
    path.join(kb, '.kb/revision-queue.json'),
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        items: [
          makeItem('rq_gap', 'interview-debrief', 'self/interviews/demo.md', 'open'),
          makeItem('rq_doc', 'doc-reader', 'wiki/demo/standalone.md', 'open'),
          makeItem('rq_closed', 'interview-debrief', 'self/interviews/demo.md', 'resolved'),
        ],
      },
      null,
      2
    )
  );
  return kb;
}

test('study brief --json 汇聚孤点与面试复盘短板', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-study-phase2-');
  const env = envFor(base);
  const kb = makePhase2Kb(base);
  const brief = await runCli(['study', 'brief', '--json', '--kb', kb], { cwd: base, env });
  assert.equal(brief.code, 0, brief.stderr);
  const body = JSON.parse(brief.stdout);

  assert.equal(body.standalone.total, 1);
  assert.equal(body.standalone.docs[0].id, 'wiki/demo/standalone');
  assert.equal(body.standalone.docs[0].status, 'inbox');

  assert.equal(body.interviewGaps.length, 1);
  assert.equal(body.interviewGaps[0].id, 'rq_gap');
  assert.ok(body.interviewGaps.every((item) => item.kind === 'question'));
});

test('queue add 校验 channel：拒绝非法渠道并接受 interview-debrief', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-study-channel-');
  const env = envFor(base);
  const kb = makePhase2Kb(base);

  const rejected = await runCli(
    [
      'queue',
      'add',
      'wiki/demo/standalone.md',
      '--note',
      '非法渠道',
      '--channel',
      'not-a-channel',
      '--json',
      '--kb',
      kb,
    ],
    { cwd: base, env }
  );
  assert.notEqual(rejected.code, 0);
  assert.match(`${rejected.stdout}${rejected.stderr}`, /未知的修订来源渠道/);

  const accepted = await runCli(
    [
      'queue',
      'add',
      'wiki/demo/standalone.md',
      '--note',
      '面试复盘回流',
      '--channel',
      'interview-debrief',
      '--kind',
      'question',
      '--intent',
      'deepen',
      '--json',
      '--kb',
      kb,
    ],
    { cwd: base, env }
  );
  assert.equal(accepted.code, 0, accepted.stderr);
  const payload = JSON.parse(accepted.stdout);
  assert.equal(payload.item.channel, 'interview-debrief');
  assert.equal(payload.item.channelLabel, '面试复盘');
});