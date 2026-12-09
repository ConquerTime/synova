import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeKb, makeTempDir, writeFile } from './helpers.mjs';
import { palaceFence, palaceNote, validPalace } from './palace-helpers.mjs';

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

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`输出不是有效 JSON：${err.message}\n${text}`);
  }
}

function makeBriefKb(base) {
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(
    path.join(kb, 'wiki/demo/core.md'),
    palaceNote(validPalace({ id: 'demo-core-palace', title: '示例核心宫殿' }))
  );
  writeFile(
    path.join(kb, 'wiki/demo/standalone.md'),
    '---\ntitle: 无宫殿孤点\nstatus: inbox\n---\n# 无宫殿孤点\n\n正文。\n'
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

1. [示例核心文档](../../wiki/demo/core.md)
`
  );
  writeFile(
    path.join(kb, '.kb/review-state.json'),
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        docs: {
          'wiki/demo/core': {
            docId: 'wiki/demo/core',
            mastery: 'partial',
            dueDate: '2026-01-02',
            dueAt: '2026-01-02T00:00:00.000Z',
            reviewCount: 1,
            streak: 0,
            fsrsCard: {},
            logs: [],
            weakSpots: {
              'h2:总览': {
                key: 'h2:总览',
                kind: 'h2',
                anchorId: '总览',
                titleSnapshot: '总览',
                status: 'active',
                stuckCount: 2,
                markedAt: '2026-01-01T00:00:00.000Z',
              },
              'mermaid:总览:0': {
                key: 'mermaid:总览:0',
                kind: 'mermaid',
                anchorId: '总览',
                titleSnapshot: '总览',
                status: 'active',
                stuckCount: 1,
                markedAt: '2026-01-01T00:00:00.000Z',
              },
              'palace:demo-core-palace:overview': {
                key: 'palace:demo-core-palace:overview',
                kind: 'palace-room',
                anchorId: 'palace:demo-core-palace:overview',
                titleSnapshot: '门厅总览台 · 核心架构',
                status: 'active',
                stuckCount: 3,
                markedAt: '2026-01-01T00:00:00.000Z',
              },
              'palace:demo-core-palace:ingest': {
                key: 'palace:demo-core-palace:ingest',
                kind: 'palace-room',
                anchorId: 'palace:demo-core-palace:ingest',
                titleSnapshot: '装载码头 · 采集入口',
                status: 'resolved',
                stuckCount: 1,
                markedAt: '2026-01-01T00:00:00.000Z',
              },
            },
          },
        },
      },
      null,
      2
    )
  );
  return kb;
}

test('study brief 的宫殿字段与 palace validate 使用同一份扫描结果', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-brief-palace-');
  const env = envFor(base);
  const kb = makeBriefKb(base);

  const validate = await runCli(['palace', 'validate', '--json', '--kb', kb], {
    cwd: base,
    env,
  });
  assert.equal(validate.code, 0, validate.stderr);
  const report = parseJson(validate.stdout);
  const validateIds = report.files
    .find((file) => file.file === 'wiki/demo/core.md')
    .palaceIds.slice()
    .sort();

  const brief = await runCli(['study', 'brief', '--json', '--kb', kb], { cwd: base, env });
  assert.equal(brief.code, 0, brief.stderr);
  const body = parseJson(brief.stdout);

  const coreDoc = body.plans[0].stages[0].coreDocs[0];
  assert.equal(coreDoc.relPath, 'wiki/demo/core.md');
  assert.equal(coreDoc.hasPalace, true);
  assert.deepEqual(coreDoc.palaceIds.slice().sort(), validateIds);
  assert.equal(coreDoc.palaceIds.includes('demo-core-palace'), true);

  assert.deepEqual(coreDoc.palaceRooms, [
    {
      key: 'palace:demo-core-palace:overview',
      title: '门厅总览台 · 核心架构',
      stuckCount: 3,
    },
  ]);

  // 章节和图块卡壳仍在原来的弱点列表里；宫殿房间卡壳以原 kind 留在那里。
  const kinds = new Set(body.weakSpots.map((spot) => spot.kind));
  assert.equal(kinds.has('h2'), true);
  assert.equal(kinds.has('mermaid'), true);
  assert.equal(kinds.has('palace-room'), true);

  const standalone = body.standalone.docs.find((doc) => doc.id === 'wiki/demo/standalone');
  assert.ok(standalone);
  assert.equal(standalone.hasPalace, false);
  assert.deepEqual(standalone.palaceIds, []);
  assert.deepEqual(standalone.palaceRooms, []);
});

test('study brief 缺复习记录时宫殿房间为空列表而不是报错，并输出一行统计', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-brief-palace-missing-');
  const env = envFor(base);
  const kb = makeBriefKb(base);
  // 删除复习记录，模拟全新知识库。
  const statePath = path.join(kb, '.kb/review-state.json');
  const fs = await import('node:fs');
  fs.rmSync(statePath, { force: true });

  const brief = await runCli(['study', 'brief', '--json', '--kb', kb], { cwd: base, env });
  assert.equal(brief.code, 0, brief.stderr);
  const body = parseJson(brief.stdout);
  assert.deepEqual(body.plans[0].stages[0].coreDocs[0].palaceRooms, []);
  assert.equal(body.plans[0].stages[0].coreDocs[0].hasPalace, true);

  const human = await runCli(['study', 'brief', '--kb', kb], { cwd: base, env });
  assert.equal(human.code, 0, human.stderr);
  assert.match(`${human.stdout}${human.stderr}`, /记忆宫殿：\d+ 座宫殿 · \d+ 个模糊房间/);
});

test('study brief 人读统计把同一篇笔记的多座宫殿加总', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-brief-palace-count-');
  const env = envFor(base);
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(
    path.join(kb, 'wiki/demo/twin.md'),
    [
      '---',
      'title: 双宫殿笔记',
      'status: inbox',
      '---',
      '# 双宫殿笔记',
      '',
      palaceFence(validPalace({ id: 'demo-palace-a', title: '示例宫殿 A' })),
      '',
      palaceFence(validPalace({ id: 'demo-palace-b', title: '示例宫殿 B' })),
      '',
    ].join('\n')
  );

  const human = await runCli(['study', 'brief', '--kb', kb], { cwd: base, env });
  assert.equal(human.code, 0, human.stderr);
  assert.match(`${human.stdout}${human.stderr}`, /记忆宫殿：2 座宫殿 · 0 个模糊房间/);
});