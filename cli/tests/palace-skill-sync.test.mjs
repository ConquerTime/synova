import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runInit } from '../src/commands/init.js';
import { loadSkillManifest } from '../src/lib/assets.js';
import { captureUi, makeTempDir } from './helpers.mjs';

const SKILL_NAME = 'memory-palace';
const SKILL_FILES = [
  'SKILL.md',
  'SCHEMA.md',
  'scripts/build_palace.py',
  'assets/template.html',
];

test('manifest registers memory-palace with schema, script, and template', () => {
  const manifest = loadSkillManifest();
  const skill = manifest.skills.find((entry) => entry.name === SKILL_NAME);
  assert.ok(skill, 'manifest must include memory-palace');
  assert.equal(skill.path, SKILL_NAME);
  const rels = new Set(skill.files.map((file) => file.rel));
  for (const rel of SKILL_FILES) {
    assert.ok(rels.has(rel), `manifest files missing ${rel}`);
  }
});

test('synova init writes the memory-palace skill files', async () => {
  const base = makeTempDir('synova-palace-skill-');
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
});