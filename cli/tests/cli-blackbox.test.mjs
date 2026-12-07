import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CLI_VERSION } from '../src/lib/package-info.js';
import { checkNodeVersion } from '../src/lib/node-version.js';
import { makeRuntimeTarball, makeTempDir, hashTree } from './helpers.mjs';

const cliBin = fileURLToPath(new URL('../bin/synova.js', import.meta.url));
const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
const node24Only = nodeMajor >= 24 ? false : '需要 Node.js >= 24 才能执行 CLI 黑盒测试';

function runCli(args, { cwd, env, timeoutMs = 120000 } = {}) {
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

test('Node version check accepts an injectable version string', () => {
  assert.equal(checkNodeVersion('22.19.0').ok, false);
  assert.match(checkNodeVersion('22.19.0').message, />= 24/);
  assert.equal(checkNodeVersion('24.0.0').ok, true);
  assert.equal(checkNodeVersion('25.2.1').ok, true);
});

test('bin blocks Node < 24 before loading any command', async () => {
  const script =
    "Object.defineProperty(process.versions,'node',{value:'22.19.0'});" +
    "const { pathToFileURL } = await import('node:url');" +
    'await import(pathToFileURL(process.env.SYNOVA_CLI_BIN).href);';
  const result = await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--input-type=module', '-e', script],
      {
        env: { ...process.env, SYNOVA_CLI_BIN: cliBin },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.once('error', reject);
    child.once('exit', (code) => resolve({ code, stdout, stderr }));
  });

  assert.equal(result.code, 1);
  assert.match(result.stderr, /Node\.js >= 24/);
  assert.equal(result.stdout.includes('Usage'), false);
});

test('CLI black box: help/version/init/doctor/sync exit codes and KB purity', { skip: node24Only }, async () => {
  const base = makeTempDir();
  const env = envFor(base);
  const kbDir = path.join(base, 'brain');

  const help = await runCli(['--help'], { cwd: base, env });
  assert.equal(help.code, 0);
  assert.match(help.stdout, /用法:/);

  const version = await runCli(['--version'], { cwd: base, env });
  assert.equal(version.code, 0);
  assert.equal(version.stdout.trim(), CLI_VERSION);

  const doctorVersion = await runCli(['doctor', '--version'], { cwd: base, env });
  assert.equal(doctorVersion.code, 0);
  assert.equal(doctorVersion.stdout.trim(), CLI_VERSION);

  const init = await runCli(['init', kbDir, '--no-git'], { cwd: base, env });
  assert.equal(init.code, 0, init.stderr);
  for (const rel of ['AGENTS.md', '.gitignore', 'sources', 'wiki', 'self', 'spaces', '.agents/skills/synova-kb/SKILL.md']) {
    assert.equal(fs.existsSync(path.join(kbDir, ...rel.split('/'))), true, rel);
  }
  assert.deepEqual(blockedArtifacts(kbDir), []);

  const secondInit = await runCli(['init', kbDir, '--no-git'], { cwd: base, env });
  assert.equal(secondInit.code, 1);
  assert.match(secondInit.stderr, /目标目录非空/);

  const doctor = await runCli(['doctor'], { cwd: kbDir, env });
  assert.equal(doctor.code, 0, `${doctor.stdout}\n${doctor.stderr}`);
  assert.match(doctor.stdout, /\[ok\]   Node/);
  assert.match(doctor.stdout, /\[ok\]   知识库/);

  const userAgents = '# locally customized rules\n';
  fs.writeFileSync(path.join(kbDir, 'AGENTS.md'), userAgents);
  const drift = await runCli(['sync'], { cwd: kbDir, env });
  assert.equal(drift.code, 1);
  assert.match(drift.stdout, /~ AGENTS\.md/);
  assert.equal(fs.readFileSync(path.join(kbDir, 'AGENTS.md'), 'utf8'), userAgents);

  const applied = await runCli(['sync', '--write'], { cwd: kbDir, env });
  assert.equal(applied.code, 0, applied.stderr);
  assert.notEqual(fs.readFileSync(path.join(kbDir, 'AGENTS.md'), 'utf8'), userAgents);

  fs.rmSync(base, { recursive: true, force: true });
});

test('CLI black box: update switches the active runtime pointer without touching the KB', { skip: node24Only }, async () => {
  const base = makeTempDir();
  const env = envFor(base);
  const kbDir = path.join(base, 'brain');
  const init = await runCli(['init', kbDir, '--no-git'], { cwd: base, env });
  assert.equal(init.code, 0, init.stderr);
  const before = hashTree(kbDir);

  const v1 = await makeRuntimeTarball({ version: '0.1.0' });
  const first = await runCli(['update'], { cwd: base, env: { ...env, SYNOVA_RUNTIME_TARBALL: v1.tarball } });
  assert.equal(first.code, 0, first.stderr);
  let active = JSON.parse(
    fs.readFileSync(path.join(base, 'home', 'runtime', 'current.json'), 'utf8')
  );
  assert.equal(active.version, '0.1.0');
  assert.equal(hashTree(kbDir), before);

  const v2 = await makeRuntimeTarball({ version: '0.2.0' });
  const second = await runCli(['update'], { cwd: base, env: { ...env, SYNOVA_RUNTIME_TARBALL: v2.tarball } });
  assert.equal(second.code, 0, second.stderr);
  active = JSON.parse(
    fs.readFileSync(path.join(base, 'home', 'runtime', 'current.json'), 'utf8')
  );
  assert.equal(active.version, '0.2.0');
  assert.equal(
    fs.existsSync(path.join(base, 'home', 'runtime', '0.1.0', 'server.js')),
    true
  );
  assert.equal(
    fs.existsSync(path.join(base, 'home', 'runtime', '0.2.0', 'server.js')),
    true
  );
  assert.equal(hashTree(kbDir), before);
  assert.deepEqual(blockedArtifacts(kbDir), []);

  fs.rmSync(base, { recursive: true, force: true });
});
