import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runInit } from '../src/commands/init.js';
import { CliError } from '../src/lib/errors.js';
import { readUserConfig } from '../src/lib/config.js';
import { captureUi, makeTempDir, writeFile } from './helpers.mjs';

function blockFiles(root) {
  const blocked = new Set(['package.json', 'node_modules', '.next']);
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (blocked.has(entry.name)) found.push(path.join(dir, entry.name));
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
    }
  };
  walk(root);
  return found;
}

test('init writes a pure-data KB with AGENTS.md and skills', async () => {
  const base = makeTempDir();
  const target = path.join(base, 'brain');
  const configDir = path.join(base, 'config');
  const captured = captureUi();

  const code = await runInit([target], { noGit: true, force: false, setDefault: false }, {
    ui: captured.ui,
    cwd: base,
    env: { SYNOVA_CONFIG_DIR: configDir },
  });

  assert.equal(code, 0);
  assert.equal(fs.existsSync(path.join(target, 'AGENTS.md')), true);
  const gitignore = fs.readFileSync(path.join(target, '.gitignore'), 'utf8');
  assert.match(gitignore, /\.kb\//);
  for (const layer of ['sources', 'wiki', 'self', 'spaces']) {
    assert.equal(fs.statSync(path.join(target, layer)).isDirectory(), true);
  }
  assert.equal(
    fs.existsSync(path.join(target, '.agents', 'skills', 'synova-kb', 'SKILL.md')),
    true
  );
  assert.deepEqual(blockFiles(target), []);
  assert.equal(fs.existsSync(path.join(configDir, 'config.json')), false);
  assert.match(captured.text(), /KB 已生成/);
});

test('init refuses a non-empty directory unless --force, then preserves user files', async () => {
  const base = makeTempDir();
  const target = path.join(base, 'brain');
  writeFile(path.join(target, 'AGENTS.md'), '# my custom rules\n');
  writeFile(path.join(target, 'wiki', 'user-note.md'), '# user note\n');
  writeFile(path.join(target, 'self', 'projects', '_interview-profile.md'), '');
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };

  await assert.rejects(
    runInit([target], { noGit: true, force: false, setDefault: false }, {
      ui: captureUi().ui,
      cwd: base,
      env,
    }),
    (err) => err instanceof CliError
  );

  const captured = captureUi();
  const code = await runInit([target], { noGit: true, force: true, setDefault: false }, {
    ui: captured.ui,
    cwd: base,
    env,
  });

  assert.equal(code, 0);
  assert.equal(
    fs.readFileSync(path.join(target, 'AGENTS.md'), 'utf8'),
    '# my custom rules\n'
  );
  assert.equal(
    fs.readFileSync(path.join(target, 'wiki', 'user-note.md'), 'utf8'),
    '# user note\n'
  );
  assert.ok(
    fs.readFileSync(path.join(target, 'self', 'projects', '_interview-profile.md'), 'utf8')
      .length > 0
  );
  assert.equal(fs.existsSync(path.join(target, 'README.md')), true);
});

test('init refuses symlinked layer and .agents parents', async (t) => {
  if (process.platform === 'win32') {
    t.skip('creating symlinks requires extra privileges on Windows');
    return;
  }
  const base = makeTempDir();
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };

  const layerTarget = path.join(base, 'layer-target');
  const outsideLayer = path.join(base, 'outside-layer');
  fs.mkdirSync(layerTarget, { recursive: true });
  fs.mkdirSync(outsideLayer, { recursive: true });
  fs.symlinkSync(outsideLayer, path.join(layerTarget, 'sources'), 'dir');
  await assert.rejects(
    runInit([layerTarget], { noGit: true, force: true, setDefault: false }, {
      ui: captureUi().ui,
      cwd: base,
      env,
    }),
    (err) => err instanceof CliError && /符号链接/.test(err.message)
  );
  assert.deepEqual(fs.readdirSync(outsideLayer), []);

  const agentsTarget = path.join(base, 'agents-target');
  const outsideAgents = path.join(base, 'outside-agents');
  fs.mkdirSync(agentsTarget, { recursive: true });
  fs.mkdirSync(outsideAgents, { recursive: true });
  fs.symlinkSync(outsideAgents, path.join(agentsTarget, '.agents'), 'dir');
  await assert.rejects(
    runInit([agentsTarget], { noGit: true, force: true, setDefault: false }, {
      ui: captureUi().ui,
      cwd: base,
      env,
    }),
    (err) => err instanceof CliError && /符号链接/.test(err.message)
  );
  assert.deepEqual(fs.readdirSync(outsideAgents), []);
});

test('init --set-default writes the user config and warns about legacy app checkouts', async () => {
  const base = makeTempDir();
  const target = path.join(base, 'brain');
  writeFile(path.join(target, 'app', '.git', 'HEAD'), 'ref: refs/heads/main\n');
  const configDir = path.join(base, 'config');
  const env = { SYNOVA_CONFIG_DIR: configDir };

  const captured = captureUi();
  const code = await runInit([target], { noGit: true, force: true, setDefault: true }, {
    ui: captured.ui,
    cwd: base,
    env,
  });

  assert.equal(code, 0);
  const config = readUserConfig(env);
  assert.equal(config.kbRoot, target);
  assert.match(captured.text(), /旧模型 A 残留/);
  assert.equal(fs.existsSync(path.join(target, 'app', '.git', 'HEAD')), true);
});
