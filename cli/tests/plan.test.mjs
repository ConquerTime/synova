import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempDir, makeKb, writeFile, readFile } from './helpers.mjs';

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

function makePlanKb(base) {
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(path.join(kb, 'sources/demo/raw.md'), '# 原始资料\n\n外部正文。\n');
  writeFile(path.join(kb, 'wiki/demo/01.md'), '# 第一篇\n\n## 小节一\n\n正文。\n');
  writeFile(path.join(kb, 'wiki/demo/02.md'), '# 第二篇\n\n正文。\n');
  writeFile(
    path.join(kb, 'wiki/_maps/demo-map.md'),
    '# 示例地图\n\n## 阅读路线\n\n1. [第一篇](../demo/01.md)\n2. [第二篇](../demo/02.md)\n'
  );
  writeFile(
    path.join(kb, 'self/journal/demo.md'),
    '# 学习日志\n\n记录一次实验。\n'
  );
  writeFile(
    path.join(kb, 'spaces/study-plans/demo.md'),
    `---
title: 示例学习计划
domain: demo
plan_status: active
journal: ../../self/journal/demo.md
lab_ref: lab/example-starter
map: ../../wiki/_maps/demo-map.md
---

# 示例学习计划

## 学习阶段

### 阶段一：基础

- 资料：[原始资料](../../sources/demo/raw.md)
- [ ] 练习一

1. [第一篇](../../wiki/demo/01.md)
2. [断链](../../wiki/demo/missing.md)

### 阶段二：实践

1. [第二篇](../../wiki/demo/02.md)
- [ ] 练习二
`
  );
  writeFile(
    path.join(kb, 'spaces/study-plans/legacy.md'),
    `---
title: 旧计划
status: stale
map: ../../wiki/_maps/demo-map.md
---
# 旧计划

没有显式学习阶段。
`
  );
  writeFile(path.join(kb, 'spaces/study-plans/_draft.md'), '# 草稿\n');
  return kb;
}

test('synova plan list/show/check/checkpoint 离线推进计划并回写侧车', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-plan-cli-');
  const env = envFor(base);
  const kb = makePlanKb(base);
  try {
    const list = await runCli(['plan', 'list', '--json', '--kb', kb], { cwd: base, env });
    assert.equal(list.code, 0, list.stderr);
    const listBody = parseJson(list.stdout);
    assert.equal(listBody.total, 1);
    assert.equal(listBody.plans.some((plan) => plan.id.endsWith('/legacy')), false);
    const demo = listBody.plans.find((plan) => plan.id.endsWith('/demo'));
    assert.equal(demo.learning.total, 2);
    assert.equal(demo.learning.checkpointsTotal, 2);
    assert.equal(demo.structureMode, 'explicit');

    const all = await runCli(['plan', 'list', '--status', 'all', '--json', '--kb', kb], {
      cwd: base,
      env,
    });
    assert.equal(all.code, 0, all.stderr);
    const allBody = parseJson(all.stdout);
    assert.equal(allBody.total, 2);
    const legacy = allBody.plans.find((plan) => plan.id.endsWith('/legacy'));
    assert.equal(legacy.structureMode, 'fallback');
    assert.equal(legacy.learning.total, 2);

    const show = await runCli(['plan', 'show', 'demo', '--json', '--kb', kb], { cwd: base, env });
    assert.equal(show.code, 0, show.stderr);
    const showBody = parseJson(show.stdout);
    assert.equal(showBody.plan.id, 'spaces/study-plans/demo');
    assert.equal(showBody.progress.learning.learned, 0);
    assert.equal(showBody.progress.learning.nextDoc.docId, 'wiki/demo/01');
    assert.deepEqual(
      showBody.stages[0].coreDocs.map((doc) => doc.orderNumber),
      [1, null]
    );

    const check = await runCli(
      [
        'plan',
        'check',
        'demo',
        '--doc',
        'wiki/demo/01.md',
        '--status',
        'learned',
        '--enroll-review',
        '--json',
        '--kb',
        kb,
      ],
      { cwd: base, env }
    );
    assert.equal(check.code, 0, check.stderr);
    const checkBody = parseJson(check.stdout);
    assert.equal(checkBody.docId, 'wiki/demo/01');
    assert.equal(checkBody.enrolled, true);
    assert.equal(checkBody.learning.learned, 1);

    const learningState = JSON.parse(readFile(path.join(kb, '.kb/learning-state.json')));
    assert.equal(learningState.docs['wiki/demo/01'].status, 'learned');
    assert.equal(learningState.docs['wiki/demo/01'].lastPlanId, 'spaces/study-plans/demo');
    const reviewState = JSON.parse(readFile(path.join(kb, '.kb/review-state.json')));
    assert.ok(reviewState.docs['wiki/demo/01'].enrolledAt);
    assert.equal(reviewState.docs['wiki/demo/01'].reviewCount, 0);

    const checkpoint = await runCli(
      ['plan', 'checkpoint', 'demo', '--key', '1.1', '--done', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(checkpoint.code, 0, checkpoint.stderr);
    const checkpointBody = parseJson(checkpoint.stdout);
    assert.deepEqual(checkpointBody.completedCheckpoints, ['1.1']);

    const undone = await runCli(
      ['plan', 'checkpoint', 'demo', '--index', '1.1', '--undone', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(undone.code, 0, undone.stderr);
    assert.deepEqual(parseJson(undone.stdout).completedCheckpoints, []);

    // 统一到期谓词：reviewEnabled=false 时 CLI 与 App 都不计入 dueCount。
    const learningPath = path.join(kb, '.kb/learning-state.json');
    const learning = JSON.parse(readFile(learningPath));
    learning.docs['wiki/demo/01'].reviewEnabled = false;
    writeFile(learningPath, JSON.stringify(learning, null, 2));
    const reviewPath = path.join(kb, '.kb/review-state.json');
    const review = JSON.parse(readFile(reviewPath));
    review.docs['wiki/demo/01'].dueDate = '2020-01-01';
    review.docs['wiki/demo/01'].dueAt = '2020-01-01T00:00:00.000Z';
    writeFile(reviewPath, JSON.stringify(review, null, 2));

    const disabledShow = await runCli(['plan', 'show', 'demo', '--json', '--kb', kb], {
      cwd: base,
      env,
    });
    assert.equal(disabledShow.code, 0, disabledShow.stderr);
    assert.equal(parseJson(disabledShow.stdout).progress.review.dueCount, 0);

    const disabledBrief = await runCli(
      ['study', 'brief', '--plan', 'demo', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(disabledBrief.code, 0, disabledBrief.stderr);
    assert.equal(parseJson(disabledBrief.stdout).plans[0].review.dueCount, 0);

    const outsidePlan = await runCli(
      ['plan', 'check', 'demo', '--doc', 'self/journal/demo.md', '--status', 'learned', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(outsidePlan.code, 1);

    const unknownDoc = await runCli(
      ['plan', 'check', 'demo', '--doc', 'wiki/demo/none.md', '--status', 'learned', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(unknownDoc.code, 1);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('plan 参数护栏：未知状态与缺失检查点报错', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-plan-args-');
  const env = envFor(base);
  const kb = makePlanKb(base);
  try {
    const badStatus = await runCli(['plan', 'list', '--status', 'nope', '--kb', kb], {
      cwd: base,
      env,
    });
    assert.equal(badStatus.code, 1);

    const missingCheckpoint = await runCli(
      ['plan', 'checkpoint', 'demo', '--key', '9.9', '--done', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(missingCheckpoint.code, 1);

    const noToggle = await runCli(['plan', 'checkpoint', 'demo', '--key', '1.1', '--kb', kb], {
      cwd: base,
      env,
    });
    assert.equal(noToggle.code, 1);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});