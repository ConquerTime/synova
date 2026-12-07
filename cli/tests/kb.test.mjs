import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  findLegacyApp,
  inspectKb,
  isKbDir,
  legacyAppNotice,
  resolveKbRoot,
} from '../src/lib/kb.js';
import { makeKb, makeTempDir, writeFile } from './helpers.mjs';

test('KB resolution priority is flag > KB_ROOT > cwd > config', () => {
  const base = makeTempDir();
  const flagKb = makeKb(path.join(base, 'flag-kb'));
  const envKb = makeKb(path.join(base, 'env-kb'));
  const cwdKb = makeKb(path.join(base, 'cwd-kb'));
  const configKb = makeKb(path.join(base, 'config-kb'));

  const config = () => ({ kbRoot: configKb, version: 1, updatedAt: '' });

  assert.deepEqual(
    resolveKbRoot({ kbFlag: flagKb, cwd: cwdKb, env: { KB_ROOT: envKb }, readConfig: config }),
    { kbRoot: flagKb, source: 'flag' }
  );
  assert.deepEqual(
    resolveKbRoot({ cwd: cwdKb, env: { KB_ROOT: envKb }, readConfig: config }),
    { kbRoot: envKb, source: 'env' }
  );
  assert.deepEqual(
    resolveKbRoot({ cwd: cwdKb, env: {}, readConfig: config }),
    { kbRoot: cwdKb, source: 'cwd' }
  );
  assert.deepEqual(
    resolveKbRoot({ cwd: base, env: {}, readConfig: config }),
    { kbRoot: configKb, source: 'config' }
  );
  assert.deepEqual(
    resolveKbRoot({ cwd: base, env: {}, readConfig: () => null }),
    { kbRoot: null, source: 'none' }
  );
});

test('cwd detection requires at least one KB layer', () => {
  const base = makeTempDir();
  const oneLayer = path.join(base, 'one-layer');
  fs.mkdirSync(path.join(oneLayer, 'wiki'), { recursive: true });
  assert.equal(isKbDir(oneLayer), true);
  assert.equal(isKbDir(base), false);
});

test('relative --kb and KB_ROOT resolve against cwd and expand tilde', () => {
  const base = makeTempDir();
  assert.deepEqual(
    resolveKbRoot({ kbFlag: 'brain', cwd: base, env: {} }),
    { kbRoot: path.join(base, 'brain'), source: 'flag' }
  );
});

test('inspectKb reports layers and accepts partial KBs', () => {
  const base = makeTempDir();
  const kb = makeKb(path.join(base, 'kb'), ['wiki']);
  const partial = inspectKb(kb);
  assert.equal(partial.ok, true);
  assert.deepEqual(partial.layers, {
    sources: false,
    wiki: true,
    self: false,
    spaces: false,
  });
  assert.deepEqual(partial.missing, ['sources', 'self', 'spaces']);

  const missing = inspectKb(path.join(base, 'missing'));
  assert.equal(missing.ok, false);
  assert.equal(missing.exists, false);
});

test('legacy <kb>/app git checkout is detected but never modified', () => {
  const base = makeTempDir();
  const kb = makeKb(path.join(base, 'kb'));
  const app = path.join(kb, 'app');
  writeFile(path.join(app, 'package.json'), '{}\n');
  writeFile(path.join(app, '.git', 'HEAD'), 'ref: refs/heads/main\n');

  const legacy = findLegacyApp(kb);
  assert.equal(legacy.path, app);
  assert.match(legacyAppNotice(kb), /不会读取或删除/);
  assert.equal(fs.existsSync(app), true);

  const noGit = makeKb(path.join(base, 'no-git'));
  fs.mkdirSync(path.join(noGit, 'app'), { recursive: true });
  assert.equal(findLegacyApp(noGit), null);
});