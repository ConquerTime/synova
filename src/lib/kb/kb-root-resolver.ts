import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  hashKbRoot,
  type KbLayerStatus,
  type KbRootSource,
  type KbSettingsError,
  type KbSettingsErrorCode,
  type KbSettingsPayload,
} from './kb-settings-types';
import { expandTilde, readUserConfig } from './user-config';

const LAYER_NAMES = ['sources', 'wiki', 'self', 'spaces'] as const;

export interface ResolvedKbRoot {
  kbRoot: string;
  source: KbRootSource;
  configured: boolean;
}

export interface ValidatedKbRoot {
  ok: true;
  kbRoot: string;
  layers: KbLayerStatus;
}

export interface InvalidKbRoot {
  ok: false;
  code: KbSettingsErrorCode;
  message: string;
  layers: KbLayerStatus;
}

export type KbRootValidation = ValidatedKbRoot | InvalidKbRoot;

function emptyLayers(): KbLayerStatus {
  return { sources: false, wiki: false, self: false, spaces: false };
}

function resolveConfiguredPath(input: string): string {
  return path.resolve(expandTilde(input));
}

export function resolveKbRoot(): ResolvedKbRoot {
  const env = process.env.KB_ROOT?.trim();
  if (env) {
    return { kbRoot: resolveConfiguredPath(env), source: 'env', configured: true };
  }
  const config = readUserConfig();
  if (config) {
    return {
      kbRoot: resolveConfiguredPath(config.kbRoot),
      source: 'config',
      configured: true,
    };
  }
  return {
    kbRoot: path.resolve(process.cwd(), '..'),
    source: 'default',
    configured: false,
  };
}

export function validateKbRoot(input: string): KbRootValidation {
  const layers = emptyLayers();
  const raw = input.trim();
  if (!raw || !path.isAbsolute(expandTilde(raw))) {
    return {
      ok: false,
      code: 'not_found',
      message: '请使用绝对路径',
      layers,
    };
  }
  const kbRoot = resolveConfiguredPath(raw);

  let stat: fs.Stats;
  try {
    stat = fs.statSync(kbRoot);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return {
      ok: false,
      code: code === 'EACCES' ? 'no_permission' : 'not_found',
      message: code === 'EACCES' ? '没有读取该目录的权限' : '目录不存在',
      layers,
    };
  }
  if (!stat.isDirectory()) {
    return { ok: false, code: 'not_dir', message: '路径不是目录', layers };
  }

  let missing = false;
  for (const name of LAYER_NAMES) {
    try {
      const entry = fs.statSync(path.join(kbRoot, name));
      if (entry.isDirectory()) {
        layers[name] = true;
      } else {
        missing = true;
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EACCES') {
        return {
          ok: false,
          code: 'no_permission',
          message: '没有读取该目录的权限',
          layers,
        };
      }
      missing = true;
    }
  }

  if (missing) {
    return {
      ok: false,
      code: 'not_kb',
      message: '该目录缺少 sources/ wiki/ self/ spaces/ 四层结构',
      layers,
    };
  }
  return { ok: true, kbRoot, layers };
}

export function getKbSettingsPayload(): KbSettingsPayload {
  const resolved = resolveKbRoot();
  const validation = validateKbRoot(resolved.kbRoot);
  return {
    configured: resolved.configured,
    kbRoot: resolved.kbRoot,
    source: resolved.source,
    valid: validation.ok,
    layers: validation.layers,
    ...(resolved.source === 'env' ? { lockReason: 'env' } : {}),
    kbHash: hashKbRoot(resolved.kbRoot),
  };
}

export function toKbSettingsError(
  code: KbSettingsErrorCode,
  message: string
): KbSettingsError {
  return { error: code, message };
}

function templateDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'kb-template'),
    path.resolve(process.cwd(), '..', 'kb-template'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

export function createKbFromTemplate(
  target: string,
  options?: { gitInit?: boolean }
): KbSettingsError | null {
  const template = templateDir();
  if (!template) {
    return toKbSettingsError('not_kb', '找不到内置 kb-template 模板');
  }
  if (fs.existsSync(target)) {
    return toKbSettingsError('not_kb', '目标目录已存在');
  }

  try {
    fs.cpSync(template, target, {
      recursive: true,
      force: false,
      errorOnExist: false,
      filter: (src) => {
        const rel = path.relative(template, src);
        if (!rel) return true;
        const first = rel.split(path.sep)[0];
        return first !== 'node_modules' && first !== '.git';
      },
    });
  } catch {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch {
      // best effort cleanup of a partial copy
    }
    return toKbSettingsError('no_permission', '复制模板失败，请检查目录权限');
  }

  if (options?.gitInit) {
    try {
      execFileSync('git', ['init'], { cwd: target, stdio: 'ignore' });
    } catch {
      // Optional step: a missing git binary should not fail KB creation.
    }
  }
  return null;
}

export function defaultKbParent(): string {
  return path.join(os.homedir(), 'Documents');
}
