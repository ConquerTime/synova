import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SynovaUserConfig {
  version: 1;
  kbRoot: string;
  updatedAt: string;
}

export const CONFIG_VERSION = 1;

export function expandTilde(input: string): string {
  const value = input.trim();
  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(os.homedir(), value.slice(2));
  }
  return value;
}

export function getUserConfigDir(): string {
  const override = process.env.SYNOVA_CONFIG_DIR?.trim();
  if (override) return path.resolve(expandTilde(override));
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA?.trim();
    return path.join(appData || os.homedir(), 'synova');
  }
  return path.join(os.homedir(), '.config', 'synova');
}

export function getUserConfigPath(): string {
  return path.join(getUserConfigDir(), 'config.json');
}

export function readUserConfig(): SynovaUserConfig | null {
  try {
    const raw = fs.readFileSync(getUserConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<SynovaUserConfig>;
    if (
      parsed.version !== CONFIG_VERSION ||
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

export function writeUserConfig(kbRoot: string): void {
  const dir = getUserConfigDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = getUserConfigPath();
  const tmp = path.join(
    dir,
    `.config.json.${process.pid}.${Date.now()}.tmp`
  );
  const payload: SynovaUserConfig = {
    version: CONFIG_VERSION,
    kbRoot: path.resolve(kbRoot),
    updatedAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, target);
    fs.chmodSync(target, 0o600);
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
