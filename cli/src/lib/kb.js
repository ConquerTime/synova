import fs from 'node:fs';
import path from 'node:path';
import { readUserConfig } from './config.js';
import { expandHome, isDirectory } from './paths.js';

export const KB_LAYERS = ['sources', 'wiki', 'self', 'spaces'];

export function isKbDir(dir) {
  return KB_LAYERS.some((layer) => isDirectory(path.join(dir, layer)));
}

export function resolveKbRoot({
  kbFlag,
  cwd = process.cwd(),
  env = process.env,
  readConfig = () => readUserConfig(env),
} = {}) {
  const flag = typeof kbFlag === 'string' ? kbFlag.trim() : '';
  if (flag) {
    return {
      kbRoot: path.resolve(cwd, expandHome(flag)),
      source: 'flag',
    };
  }

  const envKb = env.KB_ROOT?.trim();
  if (envKb) {
    return {
      kbRoot: path.resolve(cwd, expandHome(envKb)),
      source: 'env',
    };
  }

  const cwdAbs = path.resolve(cwd);
  if (isKbDir(cwdAbs)) {
    return { kbRoot: cwdAbs, source: 'cwd' };
  }

  const config = readConfig();
  if (config?.kbRoot) {
    return {
      kbRoot: path.resolve(cwd, expandHome(config.kbRoot)),
      source: 'config',
    };
  }

  return { kbRoot: null, source: 'none' };
}

export function inspectKb(kbRoot) {
  const layers = {};
  const missing = [];
  const exists = Boolean(kbRoot) && isDirectory(kbRoot);
  for (const layer of KB_LAYERS) {
    const present = exists && isDirectory(path.join(kbRoot, layer));
    layers[layer] = present;
    if (!present) missing.push(layer);
  }
  return {
    ok: exists && missing.length < KB_LAYERS.length,
    exists,
    kbRoot,
    layers,
    missing,
  };
}

export function describeKbSource(source) {
  switch (source) {
    case 'flag':
      return '--kb';
    case 'env':
      return 'KB_ROOT';
    case 'cwd':
      return '当前目录';
    case 'config':
      return '用户配置';
    default:
      return '未找到';
  }
}

export function findLegacyApp(kbRoot) {
  if (!kbRoot) return null;
  const appDir = path.join(kbRoot, 'app');
  let hasGit = false;
  try {
    fs.lstatSync(path.join(appDir, '.git'));
    hasGit = true;
  } catch {
    hasGit = false;
  }
  if (!hasGit) return null;
  return { path: appDir };
}

export function legacyAppNotice(kbRoot) {
  const legacy = findLegacyApp(kbRoot);
  if (!legacy) return null;
  return `检测到旧模型 A 残留：${legacy.path} 是一个 Git checkout。Synova CLI 不会读取或删除它；确认新方式可正常启动后，可自行备份并移除该目录。`;
}