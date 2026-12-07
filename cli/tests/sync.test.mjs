import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runInit } from '../src/commands/init.js';
import { runSync } from '../src/commands/sync.js';
import { loadSkillManifest } from '../src/lib/assets.js';
import { getKbTemplateDir } from '../src/lib/assets.js';
import { planSync } from '../src/lib/sync-core.js';
import { captureUi, makeTempDir, writeFile } from './helpers.mjs';

async function makeInitializedKb(base) {
  const target = path.join(base, 'brain');
  await runInit([target], { noGit: true, force: false, setDefault: false }, {
    ui: captureUi().ui,
    cwd: base,
    env: { SYNOVA_CONFIG_DIR: path.join(base, 'config') },
  });
  return target;
}

test('sync reports no changes after init', async () => {
  const base = makeTempDir();
  const kb = await makeInitializedKb(base);
  const captured = captureUi();
  const code = await runSync({ kb, write: false, check: true }, {
    ui: captured.ui,
    cwd: base,
    env: { SYNOVA_CONFIG_DIR: path.join(base, 'config') },
  });
  assert.equal(code, 0);
  assert.match(captured.text(), /已是最新/);
});

test('sync shows a diff without writing, then applies with --write', async () => {
  const base = makeTempDir();
  const kb = await makeInitializedKb(base);
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };
  const userAgents = '# my locally edited rules\n';
  writeFile(path.join(kb, 'AGENTS.md'), userAgents);

  const check = captureUi();
  const driftCode = await runSync({ kb, write: false, check: true }, {
    ui: check.ui,
    cwd: base,
    env,
  });
  assert.equal(driftCode, 1);
  assert.match(check.text(), /~ AGENTS\.md/);
  assert.match(check.text(), /--- AGENTS\.md/);
  assert.match(check.text(), /\+\+\+ AGENTS\.md/);
  assert.equal(fs.readFileSync(path.join(kb, 'AGENTS.md'), 'utf8'), userAgents);

  const apply = captureUi();
  const writeCode = await runSync({ kb, write: true, check: false }, {
    ui: apply.ui,
    cwd: base,
    env,
  });
  assert.equal(writeCode, 0);
  assert.equal(
    fs.readFileSync(path.join(kb, 'AGENTS.md'), 'utf8'),
    fs.readFileSync(path.join(getKbTemplateDir(), 'AGENTS.md'), 'utf8')
  );
});

test('sync adds missing skill files and keeps unrelated local skills', async () => {
  const base = makeTempDir();
  const kb = await makeInitializedKb(base);
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };
  const skillFile = path.join(kb, '.agents', 'skills', 'synova-kb', 'SKILL.md');
  fs.unlinkSync(skillFile);
  writeFile(path.join(kb, '.agents', 'skills', 'my-local', 'SKILL.md'), '# local\n');

  const captured = captureUi();
  const code = await runSync({ kb, write: true, check: false }, {
    ui: captured.ui,
    cwd: base,
    env,
  });
  assert.equal(code, 0);
  assert.equal(fs.existsSync(skillFile), true);
  assert.equal(
    fs.readFileSync(path.join(kb, '.agents', 'skills', 'my-local', 'SKILL.md'), 'utf8'),
    '# local\n'
  );
});

test('sync preserves the target file mode and defaults new files to 0644', async (t) => {
  if (process.platform === 'win32') {
    t.skip('POSIX file modes are not meaningful on Windows');
    return;
  }
  const base = makeTempDir();
  const kb = await makeInitializedKb(base);
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };
  const agents = path.join(kb, 'AGENTS.md');
  const skillFile = path.join(kb, '.agents', 'skills', 'synova-kb', 'SKILL.md');

  fs.chmodSync(agents, 0o640);
  writeFile(agents, '# locally edited rules\n');
  fs.unlinkSync(skillFile);

  const captured = captureUi();
  const code = await runSync({ kb, write: true, check: false }, {
    ui: captured.ui,
    cwd: base,
    env,
  });
  assert.equal(code, 0);
  assert.equal(fs.statSync(agents).mode & 0o777, 0o640);
  assert.equal(fs.statSync(skillFile).mode & 0o777, 0o644);
});

test('sync refuses to write through symlinked parent directories', async (t) => {
  if (process.platform === 'win32') {
    t.skip('creating symlinks requires extra privileges on Windows');
    return;
  }
  const base = makeTempDir();
  const kb = await makeInitializedKb(base);
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };
  const outside = path.join(base, 'outside-skills');
  fs.mkdirSync(outside, { recursive: true });

  const agentsSkills = path.join(kb, '.agents', 'skills');
  fs.rmSync(agentsSkills, { recursive: true, force: true });
  fs.symlinkSync(outside, agentsSkills, 'dir');

  const captured = captureUi();
  const code = await runSync({ kb, write: true, check: false }, {
    ui: captured.ui,
    cwd: base,
    env,
  });
  assert.equal(code, 1);
  assert.match(captured.text(), /符号链接/);
  assert.equal(fs.existsSync(path.join(outside, 'synova-kb')), false);
  assert.equal(fs.existsSync(path.join(outside, 'synova-kb', 'SKILL.md')), false);
});

test('sync refuses to write through symlinks', async (t) => {
  if (process.platform === 'win32') {
    t.skip('creating symlinks requires extra privileges on Windows');
    return;
  }
  const base = makeTempDir();
  const kb = await makeInitializedKb(base);
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };
  const target = path.join(kb, 'AGENTS.md');
  const outside = path.join(base, 'outside.md');
  writeFile(outside, '# outside\n');
  fs.unlinkSync(target);
  fs.symlinkSync(outside, target);

  const captured = captureUi();
  const code = await runSync({ kb, write: true, check: false }, {
    ui: captured.ui,
    cwd: base,
    env,
  });
  assert.equal(code, 1);
  assert.match(captured.text(), /符号链接/);
  assert.equal(fs.readFileSync(outside, 'utf8'), '# outside\n');
});

test('empty skill manifests are supported', () => {
  const base = makeTempDir();
  const skillsDir = path.join(base, 'kb-skills');
  writeFile(path.join(skillsDir, 'manifest.json'), '{"version":1,"skills":[]}\n');
  const manifest = loadSkillManifest(skillsDir);
  assert.deepEqual(manifest.skills, []);

  const templateDir = path.join(base, 'kb-template');
  writeFile(path.join(templateDir, 'AGENTS.md'), '# rules\n');
  const kb = path.join(base, 'kb');
  fs.mkdirSync(kb, { recursive: true });
  const plan = planSync({ kbRoot: kb, templateDir, manifest });
  assert.equal(plan.additions, 1);
  assert.equal(plan.entries[0].rel, 'AGENTS.md');
});
