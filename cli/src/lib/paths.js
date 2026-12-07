import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function expandHome(input, home = os.homedir()) {
  const value = String(input ?? '').trim();
  if (value === '~') return home;
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(home, value.slice(2));
  }
  return value;
}

export function resolveInputPath(input, cwd = process.cwd()) {
  return path.resolve(cwd, expandHome(input));
}

export function getSynovaHome(env = process.env, home = os.homedir()) {
  const override = env.SYNOVA_HOME?.trim();
  if (override) return path.resolve(expandHome(override, home));
  return path.join(home, '.synova');
}

export function getConfigDir(env = process.env, home = os.homedir()) {
  const override = env.SYNOVA_CONFIG_DIR?.trim();
  if (override) return path.resolve(expandHome(override, home));
  if (process.platform === 'win32') {
    const appData = env.APPDATA?.trim();
    return path.join(appData || home, 'synova');
  }
  return path.join(home, '.config', 'synova');
}

export function pathExists(target) {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

export function isDirectory(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

export function isNonEmptyDirectory(target) {
  try {
    return fs.statSync(target).isDirectory() && fs.readdirSync(target).length > 0;
  } catch {
    return false;
  }
}

export function toPosixPath(input) {
  return input.split(path.sep).join('/');
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Recursively lists regular files as POSIX-style relative paths.
 * Symlinks are reported with `isSymlink` so callers can skip them safely.
 */
export function walkFiles(root) {
  const results = [];
  const stack = [''];
  while (stack.length > 0) {
    const relDir = stack.pop();
    const absDir = path.join(root, relDir);
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name === '.DS_Store' || entry.name === '.git') continue;
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        results.push({ rel, abs: path.join(root, ...rel.split('/')), isSymlink: true });
      } else if (entry.isDirectory()) {
        stack.push(rel);
      } else if (entry.isFile()) {
        results.push({ rel, abs: path.join(root, ...rel.split('/')), isSymlink: false });
      }
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}