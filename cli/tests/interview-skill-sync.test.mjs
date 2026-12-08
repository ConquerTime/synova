import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInit } from '../src/commands/init.js';
import { runSync } from '../src/commands/sync.js';
import { loadSkillManifest } from '../src/lib/assets.js';
import { captureUi, makeTempDir } from './helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SKILL_NAME = 'synova-interview';
const SKILL_FILES = [
  'SKILL.md',
  'references/debrief.md',
  'references/plan.md',
  'references/company-intel.md',
  'references/weekly-digest.md',
  'scripts/story-provenance-check.mjs',
  'scripts/weekly-digest.mjs',
];

test('manifest registers synova-interview with nested references and scripts', () => {
  const manifest = loadSkillManifest();
  const skill = manifest.skills.find((entry) => entry.name === SKILL_NAME);
  assert.ok(skill, 'manifest must include synova-interview');
  assert.equal(skill.path, SKILL_NAME);
  const rels = new Set(skill.files.map((file) => file.rel));
  for (const rel of SKILL_FILES) {
    assert.ok(rels.has(rel), `manifest files missing ${rel}`);
  }
});

test('synova init writes the nested synova-interview skill files', async () => {
  const base = makeTempDir('synova-skill-sync-');
  const target = path.join(base, 'brain');
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };
  const captured = captureUi();

  const code = await runInit([target], { noGit: true, force: false, setDefault: false }, {
    ui: captured.ui,
    cwd: base,
    env,
  });

  assert.equal(code, 0);
  for (const rel of SKILL_FILES) {
    const abs = path.join(target, '.agents', 'skills', SKILL_NAME, ...rel.split('/'));
    assert.equal(fs.existsSync(abs), true, `missing ${rel}`);
    assert.ok(fs.readFileSync(abs, 'utf8').length > 0, `empty ${rel}`);
  }

  const agents = fs.readFileSync(path.join(target, 'AGENTS.md'), 'utf8');
  assert.ok(agents.includes('self/profile.md'));
  assert.ok(agents.includes('self/interviews/'));
  assert.ok(agents.includes('倒排时间表'));
  assert.ok(agents.includes('轻量轮次映射'));
});

test('synova sync reports and restores a nested skill file', async () => {
  const base = makeTempDir('synova-skill-sync-');
  const target = path.join(base, 'brain');
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };

  await runInit([target], { noGit: true, force: false, setDefault: false }, {
    ui: captureUi().ui,
    cwd: base,
    env,
  });

  const nested = path.join(
    target,
    '.agents',
    'skills',
    SKILL_NAME,
    'references',
    'plan.md'
  );
  fs.unlinkSync(nested);

  const check = captureUi();
  const checkCode = await runSync({ kb: target, write: false, check: true }, {
    ui: check.ui,
    cwd: base,
    env,
  });
  assert.equal(checkCode, 1);
  assert.ok(
    check.text().includes(`+ .agents/skills/${SKILL_NAME}/references/plan.md`),
    'sync should report the nested file as an addition'
  );
  assert.equal(fs.existsSync(nested), false);

  const apply = captureUi();
  const writeCode = await runSync({ kb: target, write: true, check: false }, {
    ui: apply.ui,
    cwd: base,
    env,
  });
  assert.equal(writeCode, 0);
  assert.equal(fs.existsSync(nested), true);
  assert.equal(
    fs.readFileSync(nested, 'utf8'),
    fs.readFileSync(
      path.join(REPO_ROOT, 'kb-skills', SKILL_NAME, 'references', 'plan.md'),
      'utf8'
    )
  );
});

test('synova sync patches a modified nested skill file', async () => {
  const base = makeTempDir('synova-skill-sync-');
  const target = path.join(base, 'brain');
  const env = { SYNOVA_CONFIG_DIR: path.join(base, 'config') };

  await runInit([target], { noGit: true, force: false, setDefault: false }, {
    ui: captureUi().ui,
    cwd: base,
    env,
  });

  const nested = path.join(
    target,
    '.agents',
    'skills',
    SKILL_NAME,
    'scripts',
    'weekly-digest.mjs'
  );
  fs.writeFileSync(nested, '// locally edited\n', 'utf8');

  const check = captureUi();
  const checkCode = await runSync({ kb: target, write: false, check: true }, {
    ui: check.ui,
    cwd: base,
    env,
  });
  assert.equal(checkCode, 1);
  assert.ok(
    check.text().includes(`~ .agents/skills/${SKILL_NAME}/scripts/weekly-digest.mjs`),
    'sync should report the modified nested file'
  );
  assert.equal(fs.readFileSync(nested, 'utf8'), '// locally edited\n');

  const apply = captureUi();
  const writeCode = await runSync({ kb: target, write: true, check: false }, {
    ui: apply.ui,
    cwd: base,
    env,
  });
  assert.equal(writeCode, 0);
  assert.equal(
    fs.readFileSync(nested, 'utf8'),
    fs.readFileSync(
      path.join(REPO_ROOT, 'kb-skills', SKILL_NAME, 'scripts', 'weekly-digest.mjs'),
      'utf8'
    )
  );
});