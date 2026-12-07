import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  downloadRuntimeTarball,
  fetchLatestRuntimeVersion,
  getRuntimeDir,
  isRuntimeInstalled,
  listInstalledRuntimeVersions,
  readActiveRuntimeVersion,
  validateRuntimeVersion,
  writeActiveRuntimeVersion,
} from '../src/lib/runtime.js';
import { CliError } from '../src/lib/errors.js';
import { makeTempDir } from './helpers.mjs';

test('validateRuntimeVersion rejects path traversal and malformed versions', () => {
  for (const value of ['1.2.3', '0.1.0-beta.1', '2.0.0+build.5']) {
    assert.equal(validateRuntimeVersion(value), value);
  }
  for (const value of ['', '1.2', '../1.2.3', '1.2.3/../../x', 'latest']) {
    assert.throws(() => validateRuntimeVersion(value), (err) => err instanceof CliError);
  }
});

test('fetchLatestRuntimeVersion parses npm view JSON strings and arrays', async () => {
  const stringResult = await fetchLatestRuntimeVersion({
    runNpmImpl: async () => ({ code: 0, stdout: '"1.4.0"\n', stderr: '' }),
  });
  assert.equal(stringResult, '1.4.0');

  const arrayResult = await fetchLatestRuntimeVersion({
    runNpmImpl: async () => ({
      code: 0,
      stdout: '["1.0.0","1.4.0","2.0.0"]\n',
      stderr: '',
    }),
  });
  assert.equal(arrayResult, '2.0.0');

  await assert.rejects(
    fetchLatestRuntimeVersion({
      runNpmImpl: async () => ({ code: 1, stdout: '', stderr: 'network down' }),
    }),
    (err) => err instanceof CliError && /network down/.test(err.message)
  );
});

test('downloadRuntimeTarball copies the packed tarball into the cache', async () => {
  const home = path.join(makeTempDir(), 'home');
  const fakeTarball = path.join(makeTempDir(), 'synova-runtime-0.1.0.tgz');
  fs.writeFileSync(fakeTarball, 'tarball-bytes');

  const result = await downloadRuntimeTarball({
    version: '0.1.0',
    homeDir: home,
    runNpmImpl: async (args) => {
      const destIndex = args.indexOf('--pack-destination');
      const dest = args[destIndex + 1];
      fs.copyFileSync(fakeTarball, path.join(dest, 'synova-runtime-0.1.0.tgz'));
      return {
        code: 0,
        stdout: JSON.stringify([
          {
            name: 'synova-runtime',
            version: '0.1.0',
            filename: 'synova-runtime-0.1.0.tgz',
            integrity: 'sha512-abc',
          },
        ]),
        stderr: '',
      };
    },
  });

  assert.equal(result.version, '0.1.0');
  assert.equal(result.integrity, 'sha512-abc');
  assert.equal(fs.existsSync(result.tarballPath), true);
  assert.equal(path.dirname(result.tarballPath), path.join(home, 'cache'));
  assert.deepEqual(
    fs.readdirSync(path.join(home, 'cache')).filter((name) => name.startsWith('pack-')),
    []
  );
});

test('downloadRuntimeTarball fails closed when npm omits integrity', async () => {
  const home = path.join(makeTempDir(), 'home');
  const fakeTarball = path.join(makeTempDir(), 'synova-runtime-0.1.0.tgz');
  fs.writeFileSync(fakeTarball, 'tarball-bytes');

  await assert.rejects(
    downloadRuntimeTarball({
      version: '0.1.0',
      homeDir: home,
      runNpmImpl: async (args) => {
        const destIndex = args.indexOf('--pack-destination');
        const dest = args[destIndex + 1];
        fs.copyFileSync(fakeTarball, path.join(dest, 'synova-runtime-0.1.0.tgz'));
        return {
          code: 0,
          stdout: JSON.stringify([
            { name: 'synova-runtime', version: '0.1.0', filename: 'synova-runtime-0.1.0.tgz' },
          ]),
          stderr: '',
        };
      },
    }),
    (err) => err instanceof CliError && /integrity/.test(err.message)
  );
});

test('runtime dirs and installed versions are discovered', () => {
  const home = path.join(makeTempDir(), 'home');
  const runtimeDir = getRuntimeDir(home, '1.2.3');
  assert.equal(isRuntimeInstalled(runtimeDir), false);

  fs.mkdirSync(path.join(runtimeDir, '.next'), { recursive: true });
  fs.writeFileSync(path.join(runtimeDir, 'server.js'), 'x');
  fs.writeFileSync(path.join(runtimeDir, 'package.json'), '{"name":"synova-runtime"}');
  assert.equal(isRuntimeInstalled(runtimeDir), true);

  const newer = getRuntimeDir(home, '1.10.0');
  fs.mkdirSync(path.join(newer, '.next'), { recursive: true });
  fs.writeFileSync(path.join(newer, 'server.js'), 'x');
  fs.writeFileSync(path.join(newer, 'package.json'), '{}');
  fs.mkdirSync(path.join(home, 'runtime', 'not-a-version'));

  assert.deepEqual(listInstalledRuntimeVersions(home), ['1.2.3', '1.10.0']);
});

test('active runtime pointer is atomic and ignores missing installs', () => {
  const home = path.join(makeTempDir(), 'home');
  assert.equal(readActiveRuntimeVersion(home), null);

  const runtimeDir = getRuntimeDir(home, '1.2.3');
  fs.mkdirSync(path.join(runtimeDir, '.next'), { recursive: true });
  fs.writeFileSync(path.join(runtimeDir, 'server.js'), 'x');
  fs.writeFileSync(path.join(runtimeDir, 'package.json'), '{}');

  const written = writeActiveRuntimeVersion(home, '1.2.3');
  assert.equal(written.version, '1.2.3');
  assert.equal(readActiveRuntimeVersion(home), '1.2.3');

  fs.rmSync(runtimeDir, { recursive: true, force: true });
  assert.equal(readActiveRuntimeVersion(home), null);

  fs.writeFileSync(path.join(home, 'runtime', 'current.json'), '{not-json');
  assert.equal(readActiveRuntimeVersion(home), null);
  assert.deepEqual(
    fs.readdirSync(path.join(home, 'runtime')).filter((name) => name.endsWith('.tmp')),
    []
  );
});
