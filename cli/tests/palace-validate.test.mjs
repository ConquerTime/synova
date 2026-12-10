import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hashTree, makeKb, makeTempDir, writeFile } from './helpers.mjs';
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

test('palace validate 无路径扫整库：合法宫殿与无宫殿笔记都通过', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-palace-validate-');
  const env = envFor(base);
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(path.join(kb, 'wiki/demo/palace-note.md'), palaceNote());
  writeFile(path.join(kb, 'wiki/demo/plain.md'), '# 普通笔记\n\n没有宫殿。\n');

  const result = await runCli(['palace', 'validate', '--json', '--kb', kb], { cwd: base, env });
  assert.equal(result.code, 0, result.stderr);
  const report = parseJson(result.stdout);

  assert.equal(report.ok, true);
  assert.equal(report.scanned, 2);
  assert.equal(report.palaceCount, 1);
  assert.deepEqual(report.failures, []);
  const palaceFile = report.files.find((file) => file.file === 'wiki/demo/palace-note.md');
  assert.ok(palaceFile);
  assert.deepEqual(palaceFile.palaceIds, ['demo-palace']);
  assert.equal(
    report.files.find((file) => file.file === 'wiki/demo/plain.md').palaceIds.length,
    0
  );

  const human = await runCli(['palace', 'validate', '--kb', kb], { cwd: base, env });
  assert.equal(human.code, 0, human.stderr);
  assert.match(`${human.stdout}${human.stderr}`, /OK/);
  assert.match(`${human.stdout}${human.stderr}`, /1 座宫殿/);
});

test('palace validate 报告非法 JSON、契约拒绝、绝对路径与缺失相对目标', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-palace-invalid-');
  const env = envFor(base);
  const kb = makeKb(path.join(base, 'brain'));

  writeFile(
    path.join(kb, 'wiki/demo/broken-json.md'),
    ['# 坏 JSON', '', '```palace', '{ this is not json', '```', ''].join('\n')
  );
  writeFile(
    path.join(kb, 'wiki/demo/bad-schema.md'),
    palaceNote(validPalace({ layout: 'tower' }))
  );
  const absolute = validPalace();
  absolute.rooms[1].docRef = '/absolute/ghost.md';
  writeFile(path.join(kb, 'wiki/demo/absolute-docref.md'), palaceNote(absolute));
  const missing = validPalace();
  missing.rooms[1].docRef = '../ghost.md';
  writeFile(path.join(kb, 'wiki/demo/missing-docref.md'), palaceNote(missing));
  writeFile(path.join(kb, 'wiki/demo/plain.md'), '# 普通笔记\n');

  const result = await runCli(['palace', 'validate', '--json', '--kb', kb], { cwd: base, env });
  assert.equal(result.code, 1, result.stderr);
  const report = parseJson(result.stdout);
  assert.equal(report.ok, false);
  assert.equal(report.failures.length, 4);

  const byFile = new Map(report.failures.map((failure) => [failure.file, failure]));
  assert.ok(byFile.get('wiki/demo/broken-json.md'));
  assert.equal(byFile.get('wiki/demo/broken-json.md').block, 1);
  assert.match(byFile.get('wiki/demo/broken-json.md').errors.join(' '), /JSON/);

  assert.match(byFile.get('wiki/demo/bad-schema.md').errors.join(' '), /未知布局/);

  assert.match(
    byFile.get('wiki/demo/absolute-docref.md').errors.join(' '),
    /相对路径/
  );

  assert.match(
    byFile.get('wiki/demo/missing-docref.md').errors.join(' '),
    /不存在/
  );
});

test('palace validate 有路径只扫该文件或目录', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-palace-scope-');
  const env = envFor(base);
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(path.join(kb, 'wiki/good/palace-note.md'), palaceNote());
  writeFile(
    path.join(kb, 'wiki/bad/broken.md'),
    ['# 坏块', '', palaceFence('{ nope')].join('\n')
  );

  const file = await runCli(
    ['palace', 'validate', 'wiki/good/palace-note.md', '--json', '--kb', kb],
    { cwd: kb, env }
  );
  assert.equal(file.code, 0, file.stderr);
  const fileReport = parseJson(file.stdout);
  assert.equal(fileReport.scanned, 1);
  assert.deepEqual(fileReport.failures, []);

  const dir = await runCli(['palace', 'validate', 'wiki/bad', '--json', '--kb', kb], {
    cwd: kb,
    env,
  });
  assert.equal(dir.code, 1, dir.stderr);
  const dirReport = parseJson(dir.stdout);
  assert.equal(dirReport.scanned, 1);
  assert.equal(dirReport.failures[0].file, 'wiki/bad/broken.md');
});

test('palace validate 不写知识库，且异常路径清晰报错', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-palace-readonly-');
  const env = envFor(base);
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(path.join(kb, 'wiki/demo/palace-note.md'), palaceNote());
  const before = hashTree(kb);

  const result = await runCli(['palace', 'validate', '--kb', kb], { cwd: base, env });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(hashTree(kb), before);

  const missing = await runCli(
    ['palace', 'validate', 'wiki/missing.md', '--json', '--kb', kb],
    { cwd: kb, env }
  );
  assert.equal(missing.code, 1);
  assert.match(`${missing.stdout}${missing.stderr}`, /不存在|找不到/);
});

test('palace validate 拒绝会崩渲染层的坏形状（cheatStrip / pipes）', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-palace-render-shape-');
  const env = envFor(base);
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(
    path.join(kb, 'wiki/demo/bad-cheatstrip.md'),
    palaceNote(validPalace({ cheatStrip: {} }))
  );
  writeFile(
    path.join(kb, 'wiki/demo/bad-pipes.md'),
    palaceNote(validPalace({ pipes: {} }))
  );

  const result = await runCli(['palace', 'validate', '--json', '--kb', kb], { cwd: base, env });
  assert.equal(result.code, 1, result.stderr);
  const report = parseJson(result.stdout);
  assert.equal(report.ok, false);
  assert.equal(report.failures.length, 2);

  const byFile = new Map(report.failures.map((failure) => [failure.file, failure]));
  assert.match(byFile.get('wiki/demo/bad-cheatstrip.md').errors.join(' '), /cheatStrip/);
  assert.match(byFile.get('wiki/demo/bad-pipes.md').errors.join(' '), /pipes/);
});