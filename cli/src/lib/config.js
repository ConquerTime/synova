import fs from 'node:fs';
import path from 'node:path';
import { getConfigDir } from './paths.js';

export const CONFIG_VERSION = 1;

export function getUserConfigPath(env = process.env) {
  return path.join(getConfigDir(env), 'config.json');
}

export function readUserConfig(env = process.env) {
  const configPath = getUserConfigPath(env);
  let raw;
  try {
    raw = fs.readFileSync(configPath, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed?.version !== CONFIG_VERSION ||
      typeof parsed.kbRoot !== 'string' ||
      !parsed.kbRoot.trim()
    ) {
      return null;
    }
    return {
      version: CONFIG_VERSION,
      kbRoot: parsed.kbRoot.trim(),
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeUserConfig(kbRoot, env = process.env) {
  const dir = getConfigDir(env);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, 'config.json');
  const tmp = path.join(dir, `.config.json.${process.pid}.${Date.now()}.tmp`);
  const payload = {
    version: CONFIG_VERSION,
    kbRoot: path.resolve(kbRoot),
    updatedAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, target);
    fs.chmodSync(target, 0o600);
    return { path: target, config: payload };
  } finally {
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // best effort on filesystems without POSIX modes
    }
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // best effort cleanup
    }
  }
}