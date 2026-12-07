import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  getKbSettingsPayload,
  resolveKbRoot,
  validateKbRoot,
} from '../src/lib/kb/kb-root-resolver';
import { hashKbRoot, readingRouteStorageKey } from '../src/lib/kb/kb-settings-types';
import {
  getUserConfigPath,
  readUserConfig,
  writeUserConfig,
} from '../src/lib/kb/user-config';
import {
  beginKbWrite,
  resetKbRuntimeForTests,
  subscribeKbRuntime,
  switchKbRoot,
} from '../src/lib/kb/runtime-switch';
import {
  loadReadingRouteState,
  saveReadingRouteState,
  setReadingRouteKbRoot,
} from '../src/lib/kb/reading-route';
import { GET, POST } from '../src/app/api/settings/kb/route';
import { getIndexManager } from '../src/lib/kb/index-manager';
import { GET as getKb } from '../src/app/api/kb/route';

function makeKb(base: string, name: string): string {
  const root = path.join(base, name);
  for (const layer of ['sources', 'wiki', 'self', 'spaces']) {
    fs.mkdirSync(path.join(root, layer), { recursive: true });
  }
  fs.writeFileSync(path.join(root, 'wiki', 'note.md'), '# Note\n\nbody\n', 'utf8');
  return root;
}

function withEnv<T>(key: string, value: string | undefined, fn: () => T): T {
  const prev = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env[key];
    else process.env[key] = prev;
  }
}

function request(body: unknown): Request {
  return new Request('http://localhost/api/settings/kb', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      origin: 'http://localhost',
      host: 'localhost',
    },
    body: JSON.stringify(body),
  });
}

test('user config writes atomically with 0600 and reads back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-config-'));
  try {
    process.env.SYNOVA_CONFIG_DIR = dir;
    writeUserConfig('/tmp/example-kb');
    const config = readUserConfig();
    assert.equal(config?.version, 1);
    assert.equal(config?.kbRoot, path.resolve('/tmp/example-kb'));
    const file = getUserConfigPath();
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    }
    assert.equal(
      fs.readdirSync(path.dirname(file)).some((name) => name.endsWith('.tmp')),
      false
    );
  } finally {
    delete process.env.SYNOVA_CONFIG_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveKbRoot prefers env over config and falls back to default', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-resolve-'));
  try {
    process.env.SYNOVA_CONFIG_DIR = dir;
    writeUserConfig('/tmp/example-config');
    const configOnly = withEnv('KB_ROOT', undefined, () => resolveKbRoot());
    assert.equal(configOnly.source, 'config');
    assert.equal(configOnly.kbRoot, path.resolve('/tmp/example-config'));

    const envWins = withEnv('KB_ROOT', '/tmp/example-env', () => resolveKbRoot());
    assert.equal(envWins.source, 'env');
    assert.equal(envWins.kbRoot, path.resolve('/tmp/example-env'));

    fs.rmSync(path.join(dir, 'config.json'));
    const fallback = withEnv('KB_ROOT', undefined, () => resolveKbRoot());
    assert.equal(fallback.source, 'default');
  } finally {
    delete process.env.SYNOVA_CONFIG_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateKbRoot distinguishes not_found, not_dir, not_kb and valid KB', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-validate-'));
  try {
    const kb = makeKb(dir, 'kb');
    assert.equal(validateKbRoot(path.join(dir, 'missing')).ok, false);
    assert.equal(
      (validateKbRoot(path.join(dir, 'missing')) as { code: string }).code,
      'not_found'
    );
    const file = path.join(dir, 'file.txt');
    fs.writeFileSync(file, 'x');
    assert.equal((validateKbRoot(file) as { code: string }).code, 'not_dir');
    const broken = path.join(dir, 'broken');
    fs.mkdirSync(broken);
    assert.equal((validateKbRoot(broken) as { code: string }).code, 'not_kb');
    const valid = validateKbRoot(kb);
    assert.equal(valid.ok, true);
    assert.deepEqual((valid as { layers: object }).layers, {
      sources: true,
      wiki: true,
      self: true,
      spaces: true,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kb hash namespaces reading route storage and migrates legacy key', () => {
  const storage = new Map<string, string>();
  const mock = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
  setReadingRouteKbRoot('/tmp/example-kb-a');
  saveReadingRouteState({ 'wiki/_maps/demo': {
    lastDocId: 'wiki/a',
    completedDocIds: [],
    removedDocIds: [],
    updatedAt: new Date(0).toISOString(),
  } }, mock);
  const keyA = readingRouteStorageKey('/tmp/example-kb-a');
  assert.ok(storage.has(keyA));

  setReadingRouteKbRoot('/tmp/example-kb-b');
  assert.deepEqual(loadReadingRouteState(mock), {});
  mock.setItem('second-brain-reading-route-v1', storage.get(keyA)!);
  const legacyRead = loadReadingRouteState(mock);
  assert.ok(legacyRead['wiki/_maps/demo']);
  assert.equal(storage.has(readingRouteStorageKey('/tmp/example-kb-b')), false);
  assert.equal(storage.has('second-brain-reading-route-v1'), true);
  setReadingRouteKbRoot(null);
  assert.notEqual(hashKbRoot('/tmp/example-kb-a'), hashKbRoot('/tmp/example-kb-b'));
});

test('settings API switches KB, validates errors, env lock, busy and create', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-api-'));
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-api-config-'));
  process.env.SYNOVA_CONFIG_DIR = configDir;
  process.env.SYNOVA_WATCH = '0';
  delete process.env.KB_ROOT;
  resetKbRuntimeForTests();
  try {
    const kbA = makeKb(dir, 'kb-a');
    const kbB = makeKb(dir, 'kb-b');

    const forbidden = await POST(
      new Request('http://localhost/api/settings/kb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: kbA, mode: 'use' }),
      })
    );
    assert.equal(forbidden.status, 403);

    const bad = await POST(request({ path: '', mode: 'use' }));
    assert.equal(bad.status, 404);

    const file = path.join(dir, 'file.txt');
    fs.writeFileSync(file, 'x');
    assert.equal((await POST(request({ path: file, mode: 'use' }))).status, 400);
    const notKb = path.join(dir, 'not-kb');
    fs.mkdirSync(notKb);
    assert.equal((await POST(request({ path: notKb, mode: 'use' }))).status, 400);

    const useA = await POST(request({ path: kbA, mode: 'use' }));
    assert.equal(useA.status, 200);
    assert.equal(getKbSettingsPayload().kbRoot, kbA);
    assert.equal((await getKb()).status, 200);
    assert.equal((await getKb().then((r) => r.json())).docs.length, 1);

    const useB = await POST(request({ path: kbB, mode: 'use' }));
    assert.equal(useB.status, 200);
    assert.equal(getKbSettingsPayload().kbRoot, kbB);
    assert.equal(readUserConfig()?.kbRoot, kbB);

    const endWrite = beginKbWrite();
    const busy = await POST(request({ path: kbA, mode: 'use' }));
    assert.equal(busy.status, 423);
    endWrite?.();

    const created = await POST(
      request({ path: dir, mode: 'create', name: 'new-kb', gitInit: false })
    );
    assert.equal(created.status, 200);
    const newKb = path.join(dir, 'new-kb');
    assert.equal(fs.existsSync(path.join(newKb, '.kb', 'studio-config.example.json')), true);
    assert.equal(
      fs.existsSync(path.join(newKb, 'self', 'projects', '_interview-profile.example.json')),
      true
    );
    assert.equal(getKbSettingsPayload().kbRoot, newKb);

    const previousKbRoot = process.env.KB_ROOT;
    process.env.KB_ROOT = kbA;
    try {
      const locked = await POST(request({ path: kbB, mode: 'use' }));
      assert.equal(locked.status, 409);
      const payload = getKbSettingsPayload();
      assert.equal(payload.source, 'env');
      assert.equal(payload.lockReason, 'env');
    } finally {
      if (previousKbRoot === undefined) delete process.env.KB_ROOT;
      else process.env.KB_ROOT = previousKbRoot;
    }
  } finally {
    delete process.env.SYNOVA_CONFIG_DIR;
    delete process.env.SYNOVA_WATCH;
    resetKbRuntimeForTests();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('runtime switch notifies subscribers only after success', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-runtime-'));
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-runtime-config-'));
  process.env.SYNOVA_CONFIG_DIR = configDir;
  process.env.SYNOVA_WATCH = '0';
  delete process.env.KB_ROOT;
  resetKbRuntimeForTests();
  let notifications = 0;
  const unsubscribe = subscribeKbRuntime(() => {
    notifications += 1;
  });
  try {
    const kb = makeKb(dir, 'kb');
    assert.equal((await switchKbRoot(kb, { persist: false })).ok, true);
    assert.equal(notifications, 1);
    assert.equal((await switchKbRoot(path.join(dir, 'missing'), { persist: false })).ok, false);
    assert.equal(notifications, 1);
    assert.equal(getIndexManager().kbRoot, kb);
  } finally {
    unsubscribe();
    delete process.env.SYNOVA_CONFIG_DIR;
    delete process.env.SYNOVA_WATCH;
    resetKbRuntimeForTests();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});
