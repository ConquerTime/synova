import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as core from '../src/lib/revision-queue/core.js';
import { makeKb, makeTempDir, writeFile } from './helpers.mjs';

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

const PALACE_KEY = 'palace:demo-palace:overview';

function makeKbWithNote(base) {
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(path.join(kb, 'wiki/demo/note.md'), '# 示例笔记\n\n正文。\n');
  return kb;
}

test('房间提疑问与记修订写入现有队列，kind 与宫殿 key 都可见', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-room-capture-');
  const env = envFor(base);
  const kb = makeKbWithNote(base);
  try {
    let queue = core.emptyQueue();
    const question = core.addRevisionItem(queue, {
      channel: 'doc-reader',
      kind: 'question',
      relPath: 'wiki/demo/note.md',
      note: '这个房间为什么先采集再索引？',
      anchor: {
        kind: 'selection',
        quote: '门厅总览台 · 核心架构',
        headingId: PALACE_KEY,
      },
    });
    queue = question.queue;
    const revision = core.addRevisionItem(queue, {
      channel: 'doc-reader',
      kind: 'revision',
      relPath: 'wiki/demo/note.md',
      note: '这个房间的要点需要补一条取舍。',
      anchor: {
        kind: 'selection',
        quote: '门厅总览台 · 核心架构',
        headingId: PALACE_KEY,
      },
    });
    queue = revision.queue;
    core.saveQueueFile(kb, queue);

    const list = await runCli(['queue', 'list', '--json', '--kb', kb], { cwd: base, env });
    assert.equal(list.code, 0, list.stderr);
    const body = parseJson(list.stdout);
    assert.equal(body.items.length, 2);

    const byKind = new Map(body.items.map((item) => [item.kind, item]));
    assert.ok(byKind.get('question'));
    assert.ok(byKind.get('revision'));
    for (const item of body.items) {
      assert.equal(item.anchor.headingId, PALACE_KEY);
      assert.match(item.anchorLabel, /palace:demo-palace:overview/);
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('synova queue add 也接受 selection 锚点里的宫殿 heading-id', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-room-capture-cli-');
  const env = envFor(base);
  const kb = makeKbWithNote(base);
  try {
    const added = await runCli(
      [
        'queue',
        'add',
        'wiki/demo/note.md',
        '--kind',
        'revision',
        '--note',
        '补上房间里的取舍。',
        '--anchor',
        'selection',
        '--quote',
        '门厅总览台 · 核心架构',
        '--heading-id',
        PALACE_KEY,
        '--json',
        '--kb',
        kb,
      ],
      { cwd: base, env }
    );
    assert.equal(added.code, 0, added.stderr);
    const payload = parseJson(added.stdout);
    assert.equal(payload.item.kind, 'revision');
    assert.equal(payload.item.anchor.headingId, PALACE_KEY);
    assert.match(payload.item.anchorLabel, /palace:demo-palace:overview/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('没有宫殿 key 的旧选区条目仍能列出', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-room-capture-legacy-');
  const env = envFor(base);
  const kb = makeKbWithNote(base);
  try {
    let queue = core.emptyQueue();
    const legacy = core.addRevisionItem(queue, {
      channel: 'doc-reader',
      kind: 'revision',
      relPath: 'wiki/demo/note.md',
      note: '旧的正文选区修订。',
      anchor: { kind: 'selection', quote: '正文。', heading: '示例小节' },
    });
    core.saveQueueFile(kb, legacy.queue);

    const list = await runCli(['queue', 'list', '--json', '--kb', kb], { cwd: base, env });
    assert.equal(list.code, 0, list.stderr);
    const body = parseJson(list.stdout);
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].anchor.headingId, undefined);
    assert.match(body.items[0].anchorLabel, /正文选区摘录/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});