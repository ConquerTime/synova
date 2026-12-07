import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { ensureRuntime } from '../src/lib/install.js';
import { runUpdate } from '../src/commands/update.js';
import { CliError } from '../src/lib/errors.js';
import { RUNTIME_PACKAGE_NAME } from '../src/lib/runtime.js';
import { captureUi, makeRuntimeTarball, makeTempDir } from './helpers.mjs';

function sha1(buffer) {
  return crypto.createHash('sha1').update(buffer).digest('hex');
}

async function startMockRegistry({ tarballPath, version, integrity, omitIntegrity = false }) {
  const tarballBytes = fs.readFileSync(tarballPath);
  const servedBytes = tarballBytes;
  const digest = integrity ?? `sha512-${crypto.createHash('sha512').update(tarballBytes).digest('base64')}`;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === `/${RUNTIME_PACKAGE_NAME}`) {
      const dist = {
        tarball: `http://127.0.0.1:${server.address().port}/${RUNTIME_PACKAGE_NAME}/-/${RUNTIME_PACKAGE_NAME}-${version}.tgz`,
        shasum: sha1(tarballBytes),
        ...(omitIntegrity ? {} : { integrity: digest }),
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          name: RUNTIME_PACKAGE_NAME,
          'dist-tags': { latest: version },
          versions: { [version]: { name: RUNTIME_PACKAGE_NAME, version, dist } },
        })
      );
      return;
    }
    if (
      url.pathname ===
      `/${RUNTIME_PACKAGE_NAME}/-/${RUNTIME_PACKAGE_NAME}-${version}.tgz`
    ) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(servedBytes);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const registry = `http://127.0.0.1:${server.address().port}`;
  return { server, registry };
}

function registryEnv(base, registry) {
  const env = {
    ...process.env,
    SYNOVA_HOME: path.join(base, 'home'),
    npm_config_registry: registry,
    npm_config_cache: path.join(base, 'npm-cache'),
    npm_config_fetch_retries: '0',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    NEXT_TELEMETRY_DISABLED: '1',
  };
  delete env.SYNOVA_RUNTIME_TARBALL;
  delete env.SYNOVA_RUNTIME_VERSION;
  return env;
}

test('ensureRuntime downloads from a mock npm registry and verifies integrity', async () => {
  const base = makeTempDir('synova-registry-');
  const { tarball } = await makeRuntimeTarball({ version: '0.1.0' });
  const { server, registry } = await startMockRegistry({
    tarballPath: tarball,
    version: '0.1.0',
  });
  try {
    const result = await ensureRuntime({
      homeDir: path.join(base, 'home'),
      version: '0.1.0',
      env: registryEnv(base, registry),
    });
    assert.equal(result.version, '0.1.0');
    assert.equal(fs.existsSync(path.join(result.dir, 'server.js')), true);
    assert.equal(
      fs.readFileSync(path.join(result.dir, '.synova-install.json'), 'utf8').includes('"source": "npm"'),
      true
    );
  } finally {
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('registry install rejects a packument whose integrity is missing', async () => {
  const base = makeTempDir('synova-registry-');
  const { tarball } = await makeRuntimeTarball({ version: '0.1.0' });
  const { server, registry } = await startMockRegistry({
    tarballPath: tarball,
    version: '0.1.0',
    omitIntegrity: true,
  });
  const home = path.join(base, 'home');
  try {
    await assert.rejects(
      ensureRuntime({
        homeDir: home,
        version: '0.1.0',
        env: registryEnv(base, registry),
      }),
      (err) => err instanceof CliError && /integrity/.test(err.message)
    );
    assert.equal(fs.existsSync(path.join(home, 'runtime', '0.1.0')), false);
  } finally {
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('update installs the latest runtime from a mock registry and updates the active pointer', async () => {
  const base = makeTempDir('synova-registry-');
  const { tarball } = await makeRuntimeTarball({ version: '0.2.0' });
  const { server, registry } = await startMockRegistry({
    tarballPath: tarball,
    version: '0.2.0',
  });
  try {
    const captured = captureUi();
    const code = await runUpdate({}, {
      ui: captured.ui,
      cwd: base,
      env: registryEnv(base, registry),
    });
    assert.equal(code, 0, captured.text());
    assert.equal(
      fs.existsSync(path.join(base, 'home', 'runtime', '0.2.0', 'server.js')),
      true
    );
    const current = JSON.parse(
      fs.readFileSync(path.join(base, 'home', 'runtime', 'current.json'), 'utf8')
    );
    assert.equal(current.version, '0.2.0');
    assert.match(captured.text(), /运行时已更新/);
  } finally {
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('registry install rejects a tarball whose integrity does not match', async () => {
  const base = makeTempDir('synova-registry-');
  const { tarball } = await makeRuntimeTarball({ version: '0.1.0' });
  const { server, registry } = await startMockRegistry({
    tarballPath: tarball,
    version: '0.1.0',
    integrity: `sha512-${crypto.createHash('sha512').update('different').digest('base64')}`,
  });
  const home = path.join(base, 'home');
  try {
    await assert.rejects(
      ensureRuntime({
        homeDir: home,
        version: '0.1.0',
        env: registryEnv(base, registry),
      })
    );
    assert.equal(fs.existsSync(path.join(home, 'runtime', '0.1.0')), false);
  } finally {
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});
