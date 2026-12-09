import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  PALACE_SCENES,
  PALACE_TONES,
} from '../cli/src/lib/palace/schema.js';

/**
 * `kb-skills/memory-palace` 是随 CLI 分发的 skill 副本。
 * 它的 SCHEMA.md 与 build_palace.py 必须和共享校验器同一份词表，
 * 否则会出现「脚本校验通过、App 拒收」的漂移。
 */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_DIR = path.join(REPO_ROOT, 'kb-skills', 'memory-palace');

function readSkillFile(rel: string): string {
  return fs.readFileSync(path.join(SKILL_DIR, rel), 'utf8');
}

function sorted(values: readonly string[]): string[] {
  return [...values].sort();
}

test('bundled SCHEMA.md documents exactly the shared scene and tone vocabulary', () => {
  const schemaDoc = readSkillFile('SCHEMA.md');

  const sceneLine = schemaDoc
    .split('\n')
    .find((line) => line.includes('Pick a distinct one per room from'));
  assert.ok(sceneLine, 'SCHEMA.md 缺少 scene 词表行');
  const sceneList = sceneLine.split('from:')[1] ?? '';
  const documentedScenes = [...sceneList.matchAll(/`([a-z]+)`/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(sorted(documentedScenes), sorted(PALACE_SCENES));

  const toneLine = schemaDoc
    .split('\n')
    .find((line) => line.includes('| `roofTone`'));
  assert.ok(toneLine, 'SCHEMA.md 缺少 roofTone 色调行');
  const documentedTones = [...toneLine.matchAll(/`([a-z]+)`/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(sorted(documentedTones), sorted(PALACE_TONES));
});

test('bundled SKILL.md names synova palace validate as the post-write acceptance command', () => {
  const skillDoc = readSkillFile('SKILL.md');
  assert.match(skillDoc, /synova palace validate/);
});

test('bundled build_palace.py validates against the same scene and tone vocabulary', () => {
  const script = readSkillFile('scripts/build_palace.py');

  const scenesBlock = script.match(/VALID_SCENES = \{([\s\S]*?)\}/);
  assert.ok(scenesBlock, 'build_palace.py 缺少 VALID_SCENES');
  const scriptScenes = [...scenesBlock[1].matchAll(/"([a-z]+)"/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(sorted(scriptScenes), sorted(PALACE_SCENES));

  const tonesBlock = script.match(/VALID_TONES = \{([\s\S]*?)\}/);
  assert.ok(tonesBlock, 'build_palace.py 缺少 VALID_TONES');
  const scriptTones = [...tonesBlock[1].matchAll(/"([a-z]+)"/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(sorted(scriptTones), sorted(PALACE_TONES));
});