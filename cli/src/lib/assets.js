import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CliError } from './errors.js';
import { walkFiles } from './paths.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(moduleDir, '..', '..');
const repoRoot = path.resolve(packageRoot, '..');

const ASSET_CANDIDATES = [path.join(packageRoot, 'assets'), repoRoot];

export function findAssetDir(name) {
  for (const root of ASSET_CANDIDATES) {
    const candidate = path.join(root, name);
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch {
      // try next candidate
    }
  }
  throw new CliError(
    `找不到内置资源 ${name}。请重新安装 synova-cli（npm 包应自带 assets/）。`
  );
}

export function getKbTemplateDir() {
  const dir = findAssetDir('kb-template');
  try {
    fs.statSync(path.join(dir, 'AGENTS.md'));
  } catch {
    throw new CliError(`内置 kb-template 不完整：缺少 ${path.join(dir, 'AGENTS.md')}`);
  }
  return dir;
}

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]*$/;

export function loadSkillManifest(skillsDir = findAssetDir('kb-skills')) {
  const manifestPath = path.join(skillsDir, 'manifest.json');
  let raw;
  try {
    raw = fs.readFileSync(manifestPath, 'utf8');
  } catch {
    throw new CliError(`找不到 skill manifest：${manifestPath}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new CliError(`skill manifest 不是有效 JSON：${err.message}`);
  }

  if (parsed?.version !== 1 || !Array.isArray(parsed.skills)) {
    throw new CliError('skill manifest 格式无效：需要 { "version": 1, "skills": [] }');
  }

  const names = new Set();
  const skills = parsed.skills.map((entry, index) => {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    const relPath = typeof entry?.path === 'string' && entry.path.trim()
      ? entry.path.trim()
      : name;
    if (!SKILL_NAME_RE.test(name)) {
      throw new CliError(`skill manifest 第 ${index + 1} 项的 name 非法：${name || '(空)'}`);
    }
    if (names.has(name)) {
      throw new CliError(`skill manifest 中 name 重复：${name}`);
    }
    names.add(name);
    if (
      !relPath ||
      path.isAbsolute(relPath) ||
      relPath.includes('\\') ||
      relPath.split('/').some((seg) => !seg || seg === '.' || seg === '..')
    ) {
      throw new CliError(`skill ${name} 的 path 必须是 kb-skills 内的相对路径`);
    }
    const sourceDir = path.join(skillsDir, ...relPath.split('/'));
    try {
      fs.statSync(path.join(sourceDir, 'SKILL.md'));
    } catch {
      throw new CliError(`skill ${name} 缺少 SKILL.md：${sourceDir}`);
    }
    return {
      name,
      path: relPath,
      description: typeof entry.description === 'string' ? entry.description : '',
      sourceDir,
      files: walkFiles(sourceDir).filter((file) => !file.isSymlink),
    };
  });

  return { dir: skillsDir, skills };
}