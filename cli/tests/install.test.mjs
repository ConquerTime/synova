import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  acquireInstallLock,
  computeIntegrity,
  installFromTarball,
  verifyIntegrity,
} from '../src/lib/install.js';
import { CliError } from '../src/lib/errors.js';
import { makeRuntimeTarball, makeTempDir } from './helpers.mjs';

async function runtimeHome() {
  const base = makeTempDir('synova-install-');
  return { home: path.join(base, 'home'), base };
}

test('installs a runtime tarball atomically and reuses it without --force', async () => {
  const { home } = await runtimeHome();
  const { tarball } = await makeRuntimeTarball({ version: '1.2.3' });

  const first = await installFromTarball(tarball, { homeDir: home });
  assert.equal(first.installed, true);
  assert.equal(first.version, '1.2.3');
  assert.equal(fs.existsSync(path.join(first.dir, 'server.js')), true);
  assert.equal(fs.existsSync(path.join(first.dir, '.next', 'BUILD_ID')), true);
  const meta = JSON.parse(
    fs.readFileSync(path.join(first.dir, '.synova-install.json'), 'utf8')
  );
  assert.equal(meta.version, '1.2.3');
  assert.equal(meta.source, 'local');

  const runtimeRoot = path.join(home, 'runtime');
  assert.deepEqual(
    fs.readdirSync(runtimeRoot).filter((name) => name.startsWith('.tmp-')),
    []
  );
  assert.equal(fs.existsSync(path.join(runtimeRoot, '.install.lock')), false);

  const marker = path.join(first.dir, '.reuse-marker');
  fs.writeFileSync(marker, 'keep\n');
  const second = await installFromTarball(tarball, { homeDir: home });
  assert.equal(second.installed, false);
  assert.equal(fs.existsSync(marker), true);

  const forced = await installFromTarball(tarball, { homeDir: home, force: true });
  assert.equal(forced.installed, true);
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.existsSync(path.join(forced.dir, 'server.js')), true);
});

test('stale temp directories from interrupted installs are cleaned up', async () => {
  const { home } = await runtimeHome();
  const runtimeRoot = path.join(home, 'runtime');
  const orphan = path.join(runtimeRoot, '.tmp-interrupted');
  fs.mkdirSync(orphan, { recursive: true });
  fs.writeFileSync(path.join(orphan, 'partial.bin'), 'partial');

  const { tarball } = await makeRuntimeTarball({ version: '1.0.0' });
  const result = await installFromTarball(tarball, { homeDir: home });
  assert.equal(result.installed, true);
  assert.equal(fs.existsSync(orphan), false);
  assert.equal(fs.existsSync(path.join(result.dir, 'server.js')), true);
});

test('failed extraction leaves no target or temp directory behind', async () => {
  const { home } = await runtimeHome();
  const { tarball } = await makeRuntimeTarball({ withServer: false });

  await assert.rejects(
    installFromTarball(tarball, { homeDir: home }),
    (err) => err instanceof CliError && /server\.js/.test(err.message)
  );

  const runtimeRoot = path.join(home, 'runtime');
  assert.deepEqual(
    fs.readdirSync(runtimeRoot).filter((name) => name.startsWith('.tmp-')),
    []
  );
  assert.equal(fs.existsSync(path.join(runtimeRoot, '0.1.0')), false);
  assert.equal(fs.existsSync(path.join(runtimeRoot, '.install.lock')), false);
});

test('rejects package name/version mismatches and integrity failures', async () => {
  const { home } = await runtimeHome();
  const wrongName = await makeRuntimeTarball({ name: 'not-synova' });
  await assert.rejects(
    installFromTarball(wrongName.tarball, { homeDir: home }),
    (err) => err instanceof CliError && /包名不匹配/.test(err.message)
  );

  const { tarball } = await makeRuntimeTarball({ version: '2.0.0' });
  await assert.rejects(
    installFromTarball(tarball, { homeDir: home, expectedVersion: '2.0.1' }),
    (err) => err instanceof CliError && /版本不匹配/.test(err.message)
  );

  const badIntegrity = 'sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  await assert.rejects(
    installFromTarball(tarball, { homeDir: home, integrity: badIntegrity }),
    (err) => err instanceof CliError && /完整性校验失败/.test(err.message)
  );
  assert.equal(fs.existsSync(path.join(home, 'runtime', '2.0.0')), false);
});

test('npm-sourced installs require an integrity value', async () => {
  const { home } = await runtimeHome();
  const { tarball } = await makeRuntimeTarball();
  await assert.rejects(
    installFromTarball(tarball, { homeDir: home, source: 'npm' }),
    (err) => err instanceof CliError && /integrity/.test(err.message)
  );
  assert.equal(fs.existsSync(path.join(home, 'runtime')), false);
});

test('verifyIntegrity accepts the computed SRI value', async () => {
  const { tarball } = await makeRuntimeTarball();
  const integrity = computeIntegrity(tarball);
  assert.doesNotThrow(() => verifyIntegrity(tarball, integrity));
  assert.doesNotThrow(() => verifyIntegrity(tarball, `sha1-ignored ${integrity}`));
  assert.throws(() => verifyIntegrity(tarball, 'sha512-AAAA'));
});

test('install lock serializes concurrent installs and recovers from stale locks', async () => {
  const { home } = await runtimeHome();
  const { tarball } = await makeRuntimeTarball();
  const runtimeRoot = path.join(home, 'runtime');
  fs.mkdirSync(runtimeRoot, { recursive: true });
  const lockPath = path.join(runtimeRoot, '.install.lock');

  fs.writeFileSync(lockPath, 'held');
  await assert.rejects(
    acquireInstallLock(lockPath, { timeoutMs: 80, pollMs: 10 }),
    (err) => err instanceof CliError && /正在安装/.test(err.message)
  );
  fs.unlinkSync(lockPath);

  const old = new Date(Date.now() - 10 * 60 * 1000);
  fs.writeFileSync(lockPath, 'stale');
  fs.utimesSync(lockPath, old, old);
  const release = await acquireInstallLock(lockPath, { timeoutMs: 500, pollMs: 10 });
  assert.equal(fs.existsSync(lockPath), true);
  release();
  assert.equal(fs.existsSync(lockPath), false);

  const [a, b] = await Promise.all([
    installFromTarball(tarball, { homeDir: home }),
    installFromTarball(tarball, { homeDir: home }),
  ]);
  assert.ok([a.installed, b.installed].includes(true));
  assert.equal(fs.existsSync(path.join(home, 'runtime', '0.1.0', 'server.js')), true);
  assert.deepEqual(
    fs.readdirSync(path.join(home, 'runtime')).filter((name) => name.startsWith('.tmp-')),
    []
  );
});
