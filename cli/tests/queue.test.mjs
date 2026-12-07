import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as core from '../src/lib/revision-queue/core.js';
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

function makeQueueKb(base) {
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(
    path.join(kb, 'wiki/demo/note.md'),
    '# 主题笔记\n\n## 小节一\n\n正文内容。\n'
  );
  writeFile(
    path.join(kb, 'self/projects/demo.md'),
    '# 示例项目\n\n个人经历口径。\n'
  );
  writeFile(
    path.join(kb, 'sources/articles/raw.md'),
    '# 原始资料\n\n外部文章正文。\n'
  );
  writeFile(
    path.join(kb, 'sources/articles/archive.html'),
    '<html><body><p>归档资料</p></body></html>\n'
  );
  return kb;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`输出不是有效 JSON：${err.message}\n${text}`);
  }
}

test('App 建单 → CLI 消费推进 → App 读回验收，跨进程共享同一队列契约', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-queue-cli-');
  const env = envFor(base);
  const kb = makeQueueKb(base);
  try {
    // App side: same shared core the HTTP API uses.
    let queue = core.emptyQueue();
    const created = core.addRevisionItem(queue, {
      channel: 'doc-reader',
      relPath: 'wiki/demo/note.md',
      anchor: { kind: 'section', heading: '小节一', headingId: '小节一' },
      intent: 'deepen',
      note: '补一段对比说明',
    });
    queue = created.queue;
    core.saveQueueFile(kb, queue);
    const id = created.item.id;

    const list = await runCli(['queue', 'list', '--status', 'open', '--json', '--kb', kb], {
      cwd: base,
      env,
    });
    assert.equal(list.code, 0, list.stderr);
    const listBody = parseJson(list.stdout);
    assert.equal(listBody.counts.open, 1);
    assert.equal(listBody.items[0].id, id);
    assert.equal(listBody.items[0].relPath, 'wiki/demo/note.md');
    assert.equal(listBody.items[0].anchorLabel.includes('小节一'), true);

    const show = await runCli(['queue', 'show', id, '--json', '--kb', kb], { cwd: base, env });
    assert.equal(show.code, 0, show.stderr);
    const showBody = parseJson(show.stdout);
    assert.equal(showBody.item.intentLabel, '补充深化');
    assert.equal(showBody.item.guardrails.noFabrication, false);

    // Offline root resolution through the current directory (no --kb).
    const apply = await runCli(
      ['queue', 'apply', id, '--summary', '补充对比表', '--files', 'wiki/demo/note.md', '--json'],
      { cwd: kb, env }
    );
    assert.equal(apply.code, 0, apply.stderr);
    const applyBody = parseJson(apply.stdout);
    assert.equal(applyBody.item.status, 'applied');
    assert.deepEqual(applyBody.item.changedFiles, ['wiki/demo/note.md']);

    const appRead = core.loadQueueFile(kb);
    assert.equal(appRead.recovered, null);
    const appliedItem = appRead.queue.items.find((item) => item.id === id);
    assert.equal(appliedItem.status, 'applied');
    assert.equal(appliedItem.changeSummary, '补充对比表');

    // App-side acceptance writes back through the same core.
    core.transitionRevisionItem(appRead.queue, id, 'accept');
    core.saveQueueFile(kb, appRead.queue);

    const resolved = await runCli(
      ['queue', 'list', '--status', 'resolved', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(resolved.code, 0, resolved.stderr);
    assert.equal(parseJson(resolved.stdout).items[0].status, 'resolved');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('synova queue add / ask 与退出码契约', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-queue-cli-');
  const env = envFor(base);
  const kb = makeQueueKb(base);
  try {
    const added = await runCli(
      [
        'queue',
        'add',
        'self/projects/demo.md',
        '--note',
        '补真实指标',
        '--intent',
        'verify',
        '--json',
      ],
      { cwd: kb, env }
    );
    assert.equal(added.code, 0, added.stderr);
    const addedBody = parseJson(added.stdout);
    const id = addedBody.item.id;
    assert.equal(addedBody.item.layer, 'self');
    assert.equal(addedBody.item.guardrails.noFabrication, true);
    assert.equal(addedBody.item.intentLabel, '修正核实');

    const asked = await runCli(
      ['queue', 'ask', id, '--question', '这里的数字来自哪次实测？', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(asked.code, 0, asked.stderr);
    assert.equal(parseJson(asked.stdout).item.status, 'needs-info');

    const illegalApply = await runCli(
      ['queue', 'apply', id, '--summary', '未回答就完成', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(illegalApply.code, 1);
    assert.match(illegalApply.stderr, /不能从 needs-info 执行 apply/);

    const missing = await runCli(['queue', 'show', 'rq_missing', '--json', '--kb', kb], {
      cwd: base,
      env,
    });
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /未找到修订项/);

    const studio = await runCli(
      ['queue', 'add', 'studio/private/x.md', '--note', '越界', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(studio.code, 1);
    assert.match(studio.stderr, /studio\/ 创作层/);

    const htmlSelection = await runCli(
      [
        'queue',
        'add',
        'sources/articles/archive.html',
        '--note',
        '划词',
        '--anchor',
        'selection',
        '--quote',
        '归档',
        '--json',
        '--kb',
        kb,
      ],
      { cwd: base, env }
    );
    assert.equal(htmlSelection.code, 1);
    assert.match(htmlSelection.stderr, /仅支持整篇文档级锚点/);

    const list = await runCli(['queue', 'list', '--json', '--kb', kb], { cwd: base, env });
    assert.equal(list.code, 0);
    assert.equal(parseJson(list.stdout).counts.total, 1);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('synova queue apply 拒绝越界改动文件并保持条目可重试', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-queue-files-');
  const env = envFor(base);
  const kb = makeQueueKb(base);
  try {
    const added = await runCli(
      ['queue', 'add', 'wiki/demo/note.md', '--note', '补对比', '--json', '--kb', kb],
      { cwd: base, env }
    );
    assert.equal(added.code, 0, added.stderr);
    const id = parseJson(added.stdout).item.id;

    for (const file of ['../outside.md', '/abs/path.md', 'studio/private/x.md']) {
      const bad = await runCli(
        ['queue', 'apply', id, '--summary', '越界改动', '--files', file, '--json', '--kb', kb],
        { cwd: base, env }
      );
      assert.equal(bad.code, 1);
      assert.match(bad.stderr, /改动文件必须是四层内合法相对路径/);
    }

    const stillOpen = await runCli(['queue', 'show', id, '--json', '--kb', kb], {
      cwd: base,
      env,
    });
    assert.equal(parseJson(stillOpen.stdout).item.status, 'open');

    const good = await runCli(
      [
        'queue',
        'apply',
        id,
        '--summary',
        '合法改动',
        '--files',
        'wiki/demo/note.md,sources/articles/raw.md',
        '--json',
        '--kb',
        kb,
      ],
      { cwd: base, env }
    );
    assert.equal(good.code, 0, good.stderr);
    assert.deepEqual(parseJson(good.stdout).item.changedFiles, [
      'wiki/demo/note.md',
      'sources/articles/raw.md',
    ]);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('synova sync 检测并同步包含修订队列规范的 Skill 与知识库协议模板', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-queue-sync-');
  const env = envFor(base);
  const kb = path.join(base, 'brain');
  try {
    const init = await runCli(['init', kb, '--no-git'], { cwd: base, env });
    assert.equal(init.code, 0, `${init.stdout}\n${init.stderr}`);

    const agentsPath = path.join(kb, 'AGENTS.md');
    const skillPath = path.join(kb, '.agents/skills/synova-kb/SKILL.md');
    const agents = readFile(agentsPath);
    const skill = readFile(skillPath);
    assert.match(agents, /修订队列协作/);
    assert.match(agents, /synova queue apply/);
    assert.match(agents, /不阻断整批/);
    assert.match(agents, /不自动执行 `git commit`/);
    assert.match(skill, /修订队列（Read-to-Action Bridge）/);
    assert.match(skill, /synova queue list --status open --json/);
    assert.match(skill, /按目标文档归组处理/);
    assert.match(skill, /不要手工编辑/);

    writeFile(agentsPath, '# 本地旧协议\n');
    const check = await runCli(['sync', '--check', '--kb', kb], { cwd: base, env });
    assert.equal(check.code, 1);
    assert.match(check.stdout, /~ AGENTS\.md/);
    assert.match(check.stdout, /修订队列/);

    const write = await runCli(['sync', '--write', '--kb', kb], { cwd: base, env });
    assert.equal(write.code, 0, write.stderr);
    assert.equal(readFile(agentsPath), agents);
    assert.equal(readFile(skillPath), skill);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});