#!/usr/bin/env node
// 本地端到端验证：init -> start -> update -> start，全程使用本地 runtime tarball。
// 用法：node scripts/e2e-cli.mjs --tarball dist/synova-runtime-0.1.0.tgz [--keep]
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const cliBin = path.join(repoRoot, 'cli', 'bin', 'synova.js');

const args = process.argv.slice(2);
const keep = args.includes('--keep');
const tarballArgIndex = args.indexOf('--tarball');
const tarball = tarballArgIndex >= 0 ? path.resolve(args[tarballArgIndex + 1]) : null;

if (Number.parseInt(process.versions.node.split('.')[0], 10) < 24) {
  console.error(`[e2e] 需要 Node.js >= 24，当前 ${process.versions.node}`);
  process.exit(1);
}
if (!tarball || !fs.existsSync(tarball)) {
  console.error('[e2e] 请用 --tarball 指定运行时 tarball（先运行 npm run build && node scripts/build-runtime.mjs --skip-build）。');
  process.exit(1);
}

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-e2e-'));
const kbDir = path.join(base, 'brain');
const homeDir = path.join(base, 'home');
const configDir = path.join(base, 'config');
const env = {
  ...process.env,
  SYNOVA_HOME: homeDir,
  SYNOVA_CONFIG_DIR: configDir,
  SYNOVA_RUNTIME_TARBALL: tarball,
  NEXT_TELEMETRY_DISABLED: '1',
};
delete env.KB_ROOT;
delete env.SYNOVA_RUNTIME_VERSION;

const evidence = [];
function step(message) {
  evidence.push(message);
  console.log(`[e2e] ${message}`);
}

function runCli(cliArgs, { cwd = base, timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliBin, ...cliArgs], {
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
      reject(new Error(`CLI 超时：synova ${cliArgs.join(' ')}\n${stdout}\n${stderr}`));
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

function httpGet(port, requestPath) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: requestPath, timeout: 2000 },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ status: 0, body: '' });
    });
    req.on('error', () => resolve({ status: 0, body: '' }));
  });
}

async function waitForHttp(port, child, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return null;
    const res = await httpGet(port, '/api/kb');
    if (res.status === 200) return res;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return null;
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function stopChild(child) {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
        });
      } else {
        child.kill('SIGKILL');
      }
      resolve();
    }, 10000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      child.kill('SIGTERM');
    }
  });
}

function blockedArtifacts(root) {
  const names = new Set(['package.json', 'node_modules', '.next']);
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (names.has(entry.name)) found.push(path.join(dir, entry.name));
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
    }
  };
  walk(root);
  return found;
}

function hashTree(root) {
  const parts = [];
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs, relPath);
      else if (entry.isFile()) {
        const digest = crypto
          .createHash('sha256')
          .update(fs.readFileSync(abs))
          .digest('hex');
        parts.push(`${relPath}:${digest}`);
      }
    }
  };
  walk(root, '');
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
}

async function startAndVerify(label, { useTarball = true, expectActive = false } = {}) {
  const port = await freePort();
  const startEnv = { ...env };
  if (!useTarball) delete startEnv.SYNOVA_RUNTIME_TARBALL;
  const child = spawn(
    process.execPath,
    [cliBin, 'start', '--no-open', '--port', String(port)],
    { cwd: kbDir, env: startEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  );
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });

  const response = await waitForHttp(port, child);
  if (!response) {
    await stopChild(child);
    throw new Error(`${label}: 服务未就绪或提前退出\n${output}`);
  }
  for (const id of ['wiki/e2e-smoke', 'wiki/_maps/e2e-map', 'spaces/e2e-scene']) {
    if (!response.body.includes(id)) {
      await stopChild(child);
      throw new Error(`${label}: /api/kb 未返回 ${id}\n${response.body.slice(0, 500)}`);
    }
  }
  let corpus;
  try {
    corpus = JSON.parse(response.body);
  } catch {
    await stopChild(child);
    throw new Error(`${label}: /api/kb 返回的不是 JSON\n${response.body.slice(0, 500)}`);
  }
  const route = Array.isArray(corpus.routes)
    ? corpus.routes.find((candidate) => candidate.id === 'wiki/_maps/e2e-map')
    : null;
  if (!route) {
    await stopChild(child);
    throw new Error(`${label}: /api/kb 未从 e2e-map 派生阅读路线\n${response.body.slice(0, 500)}`);
  }
  const expectedMembers = ['wiki/e2e-smoke', 'spaces/e2e-scene'];
  const memberIds = route.members.map((member) => member.docId);
  if (JSON.stringify(memberIds) !== JSON.stringify(expectedMembers)) {
    await stopChild(child);
    throw new Error(
      `${label}: 阅读路线成员不符：${JSON.stringify(memberIds)} !== ${JSON.stringify(expectedMembers)}`
    );
  }
  if (route.members.some((member) => member.broken)) {
    await stopChild(child);
    throw new Error(`${label}: 阅读路线含断链成员\n${JSON.stringify(route.members)}`);
  }
  step(`${label}: /api/kb 返回有序阅读路线成员 ${memberIds.join(' -> ')}`);
  if (expectActive && !output.includes('激活版本')) {
    await stopChild(child);
    throw new Error(`${label}: 未使用 current.json 激活版本\n${output}`);
  }
  if (!output.includes(`http://127.0.0.1:${port}`)) {
    await stopChild(child);
    throw new Error(`${label}: 未按默认 127.0.0.1 输出启动地址\n${output}`);
  }
  for (const requestPath of [
    '/',
    '/explore',
    '/review',
    '/doc/wiki/e2e-smoke',
    '/doc/wiki/_maps/e2e-map',
    '/doc/spaces/e2e-scene',
  ]) {
    const page = await httpGet(port, requestPath);
    if (page.status !== 200) {
      await stopChild(child);
      throw new Error(`${label}: ${requestPath} 返回 ${page.status}`);
    }
  }
  await stopChild(child);
  if (child.exitCode === null) {
    throw new Error(`${label}: CLI 未能退出`);
  }
  step(`${label}: http://127.0.0.1:${port} 可访问，/api/kb 含 wiki/e2e-smoke`);
}

async function main() {
  step(`tarball: ${tarball}`);
  step(`临时目录: ${base}`);

  const init = await runCli(['init', kbDir, '--no-git']);
  if (init.code !== 0) throw new Error(`init 失败：\n${init.stdout}\n${init.stderr}`);
  for (const rel of ['AGENTS.md', '.gitignore', 'sources', 'wiki', 'self', 'spaces', '.agents/skills/synova-kb/SKILL.md']) {
    if (!fs.existsSync(path.join(kbDir, ...rel.split('/')))) {
      throw new Error(`init 后缺少 ${rel}`);
    }
  }
  const blockedAfterInit = blockedArtifacts(kbDir);
  if (blockedAfterInit.length > 0) {
    throw new Error(`KB 中不应出现 App 产物：${blockedAfterInit.join(', ')}`);
  }
  step('init: 四层 + AGENTS.md + skills 就绪，无 package.json/node_modules/.next');

  fs.writeFileSync(
    path.join(kbDir, 'wiki', 'e2e-smoke.md'),
    '---\ntitle: E2E Smoke Note\n---\n\n# E2E Smoke Note\n\nlocal runtime smoke test\n',
    'utf8'
  );
  fs.mkdirSync(path.join(kbDir, 'wiki', '_maps'), { recursive: true });
  fs.writeFileSync(
    path.join(kbDir, 'wiki', '_maps', 'e2e-map.md'),
    '# E2E Map\n\n## 阅读路线\n\n1. [Smoke](../e2e-smoke.md)\n2. [Scene](../../spaces/e2e-scene.md)\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(kbDir, 'spaces', 'e2e-scene.md'),
    '# E2E Scene\n\n- [Smoke](../wiki/e2e-smoke.md)\n',
    'utf8'
  );

  await startAndVerify('首次 start');

  const runtimeRoot = path.join(homeDir, 'runtime');
  const versions = fs
    .readdirSync(runtimeRoot)
    .filter((name) => /^\d+\.\d+\.\d+/.test(name));
  if (versions.length === 0) throw new Error('start 后未找到已安装运行时');
  const runtimeDir = path.join(runtimeRoot, versions[0]);
  const templateDir = path.join(runtimeDir, 'kb-template');
  for (const rel of ['AGENTS.md', '.gitignore', 'sources/.gitkeep', 'wiki/.gitkeep', 'spaces/.gitkeep']) {
    if (!fs.existsSync(path.join(templateDir, ...rel.split('/')))) {
      throw new Error(`运行时 kb-template 残缺：缺少 ${rel}`);
    }
  }
  step(`运行时安装目录: ${runtimeDir}（kb-template 完整）`);

  const before = hashTree(kbDir);
  const update = await runCli(['update']);
  if (update.code !== 0) {
    throw new Error(`update 失败：\n${update.stdout}\n${update.stderr}`);
  }
  const after = hashTree(kbDir);
  if (before !== after) throw new Error('update 改动了 KB');
  const activeRuntime = JSON.parse(
    fs.readFileSync(path.join(runtimeRoot, 'current.json'), 'utf8')
  );
  if (activeRuntime.version !== versions[0]) {
    throw new Error(`激活版本指针未更新：${activeRuntime.version} !== ${versions[0]}`);
  }
  const blockedAfterUpdate = blockedArtifacts(kbDir);
  if (blockedAfterUpdate.length > 0) {
    throw new Error(`update 后 KB 出现 App 产物：${blockedAfterUpdate.join(', ')}`);
  }
  step('update: 运行时已重装，KB 树哈希不变，KB 保持纯数据');

  await startAndVerify('更新后 start', { useTarball: false, expectActive: true });

  step('PASS: init -> start -> update -> start（激活指针）全部通过，主题地图/阅读路线/场景投影页面可达');
  if (keep) {
    step(`保留临时目录: ${base}`);
  } else {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

main().catch(async (err) => {
  console.error(`[e2e] FAIL: ${err.stack || err.message}`);
  console.error(`[e2e] 证据：\n${evidence.join('\n')}`);
  if (!keep) {
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      // best effort
    }
  } else {
    console.error(`[e2e] 临时目录保留：${base}`);
  }
  process.exit(1);
});
