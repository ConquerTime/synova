import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runInit } from '../src/commands/init.js';
import { loadSkillManifest } from '../src/lib/assets.js';
import { captureUi, makeTempDir, makeKb, writeFile } from './helpers.mjs';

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

function makeStudyKb(base) {
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(path.join(kb, 'wiki/demo/01.md'), '# 第一篇\n\n## 小节一\n\n正文。\n');
  writeFile(path.join(kb, 'wiki/demo/02.md'), '# 第二篇\n\n正文。\n');
  writeFile(
    path.join(kb, 'spaces/study-plans/demo.md'),
    `---
title: 示例学习计划
plan_status: active
journal: ../../self/journal/demo.md
lab_ref: lab/example-starter
---
# 示例学习计划

## 学习阶段

### 阶段一：基础

- [ ] 练习一
1. [第一篇](../../wiki/demo/01.md)
2. [第二篇](../../wiki/demo/02.md)
`
  );
  writeFile(path.join(kb, 'self/journal/demo.md'), '# 学习日志\n\n记录。\n');

  const queue = {
    version: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    items: [
      {
        id: 'rq_question',
        channel: 'doc-reader',
        kind: 'question',
        planId: 'spaces/study-plans/demo',
        relPath: 'wiki/demo/01.md',
        layer: 'wiki',
        docKind: 'md',
        anchor: { kind: 'section', heading: '小节一' },
        targetPath: null,
        intent: 'explain',
        note: '为什么先标红再消红？',
        aiSnapshot: null,
        dedupeKey: null,
        status: 'open',
        changeSummary: null,
        changedFiles: [],
        history: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        closedAt: null,
      },
      {
        id: 'rq_legacy',
        channel: 'doc-reader',
        relPath: 'wiki/demo/02.md',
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
      },
    ],
  };
  writeFile(path.join(kb, '.kb/revision-queue.json'), JSON.stringify(queue, null, 2));
  const reviewState = {
    version: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    docs: {
      'wiki/demo/01': {
        docId: 'wiki/demo/01',
        mastery: 'partial',
        dueDate: '2099-01-01',
        dueAt: '2099-01-01T00:00:00.000Z',
        reviewCount: 1,
        streak: 1,
        fsrsCard: {
          due: '2099-01-01T00:00:00.000Z',
          stability: 1,
          difficulty: 5,
          scheduled_days: 1,
          reps: 1,
          lapses: 0,
          learning_steps: 0,
          state: 2,
        },
        logs: [],
        weakSpots: {
          'h2:小节一': {
            key: 'h2:小节一',
            kind: 'h2',
            anchorId: '小节一',
            titleSnapshot: '小节一',
            status: 'active',
            stuckCount: 2,
            markedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      },
    },
  };
  writeFile(path.join(kb, '.kb/review-state.json'), JSON.stringify(reviewState, null, 2));
  return kb;
}

test('synova study brief 聚合计划、伴学条目与弱点；queue 支持 --kind/--plan', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-study-cli-');
  const env = envFor(base);
  const kb = makeStudyKb(base);
  try {
    const brief = await runCli(['study', 'brief', '--json', '--kb', kb], { cwd: base, env });
    assert.equal(brief.code, 0, brief.stderr);
    const body = parseJson(brief.stdout);
    assert.equal(body.plans.length, 1);
    assert.equal(body.plans[0].id, 'spaces/study-plans/demo');
    assert.equal(body.plans[0].status, 'active');
    assert.equal(body.plans[0].journal, '../../self/journal/demo.md');
    assert.equal(body.plans[0].labRef, 'lab/example-starter');
    assert.equal(body.pendingStudyItems.length, 1);
    assert.equal(body.pendingStudyItems[0].kind, 'question');
    assert.equal(body.pendingStudyItems[0].planId, 'spaces/study-plans/demo');
    assert.equal(body.weakSpots.length, 1);
    assert.equal(body.weakSpots[0].key, 'h2:小节一');

    const scoped = await runCli(['study', 'brief', '--plan', 'demo', '--json', '--kb', kb], {
      cwd: base,
      env,
    });
    assert.equal(scoped.code, 0, scoped.stderr);
    assert.equal(parseJson(scoped.stdout).plans.length, 1);

    const addNote = await runCli(
      [
        'queue',
        'add',
        'wiki/demo/01.md',
        '--note',
        '记一个类比',
        '--kind',
        'note',
        '--plan',
        'demo',
        '--intent',
        'pitfall-note',
        '--json',
        '--kb',
        kb,
      ],
      { cwd: base, env }
    );
    assert.equal(addNote.code, 0, addNote.stderr);
    const noteBody = parseJson(addNote.stdout);
    assert.equal(noteBody.item.kind, 'note');
    assert.equal(noteBody.item.kindLabel, '伴学笔记');
    assert.equal(noteBody.item.planId, 'spaces/study-plans/demo');

    const questionList = await runCli(
      ['queue', 'list', '--kind', 'question', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(questionList.code, 0, questionList.stderr);
    const questionBody = parseJson(questionList.stdout);
    assert.equal(questionBody.items.length, 1);
    assert.equal(questionBody.items[0].id, 'rq_question');

    const revisionList = await runCli(
      ['queue', 'list', '--kind', 'revision', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(revisionList.code, 0, revisionList.stderr);
    const revisionBody = parseJson(revisionList.stdout);
    assert.equal(revisionBody.items.length, 1);
    assert.equal(revisionBody.items[0].id, 'rq_legacy');
    assert.equal(revisionBody.items[0].kindLabel, '文档修订');

    const planned = await runCli(
      ['queue', 'list', '--plan', 'demo', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(planned.code, 0, planned.stderr);
    assert.equal(parseJson(planned.stdout).items.length, 2);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('manifest 与 synova init 覆盖 synova-study 技能与 AGENTS 学习阶段约定', async () => {
  const manifest = loadSkillManifest();
  const skill = manifest.skills.find((entry) => entry.name === 'synova-study');
  assert.ok(skill, 'manifest must include synova-study');
  assert.equal(skill.path, 'synova-study');
  assert.ok(skill.files.some((file) => file.rel === 'SKILL.md'));

  const base = makeTempDir('synova-study-sync-');
  const target = path.join(base, 'brain');
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };
  try {
    const code = await runInit([target], { noGit: true, force: false, setDefault: false }, {
      ui: captureUi().ui,
      cwd: base,
      env,
    });
    assert.equal(code, 0);
    const skillPath = path.join(target, '.agents', 'skills', 'synova-study', 'SKILL.md');
    assert.equal(fs.existsSync(skillPath), true);
    const skillText = fs.readFileSync(skillPath, 'utf8');
    assert.ok(skillText.includes('synova study brief'));
    assert.ok(skillText.includes('synova plan check'));
    assert.ok(skillText.includes('不要手改 `.kb/*.json`'));
    assert.ok(skillText.includes('map: ../../wiki/_maps/example-map.md'));

    const agents = fs.readFileSync(path.join(target, 'AGENTS.md'), 'utf8');
    assert.ok(agents.includes('## 学习阶段'));
    assert.ok(agents.includes('spaces/study-plans/'));
    assert.ok(agents.includes('synova study brief'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});