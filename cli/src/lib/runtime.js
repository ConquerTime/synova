import fs from 'node:fs';
import path from 'node:path';
import { CliError } from './errors.js';
import { runNpm } from './npm.js';
import { isDirectory, pathExists } from './paths.js';

export const RUNTIME_PACKAGE_NAME = 'synova-runtime';
export const RUNTIME_DIR_NAME = 'runtime';

const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function validateRuntimeVersion(version, label = '运行时版本') {
  const value = String(version ?? '').trim();
  if (!VERSION_RE.test(value)) {
    throw new CliError(`${label}无效：${value || '(空)'}`, {
      hint: '版本号应形如 1.2.3。',
    });
  }
  return value;
}

export function getRuntimeRoot(homeDir) {
  return path.join(homeDir, RUNTIME_DIR_NAME);
}

export function getRuntimeDir(homeDir, version) {
  return path.join(getRuntimeRoot(homeDir), validateRuntimeVersion(version));
}

export function getActiveRuntimePath(homeDir) {
  return path.join(getRuntimeRoot(homeDir), 'current.json');
}

export function readActiveRuntimeVersion(homeDir) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(getActiveRuntimePath(homeDir), 'utf8'));
  } catch {
    return null;
  }
  if (typeof parsed?.version !== 'string' || !VERSION_RE.test(parsed.version)) {
    return null;
  }
  return isRuntimeInstalled(getRuntimeDir(homeDir, parsed.version))
    ? parsed.version
    : null;
}

export function writeActiveRuntimeVersion(homeDir, version) {
  const resolved = validateRuntimeVersion(version);
  const runtimeRoot = getRuntimeRoot(homeDir);
  fs.mkdirSync(runtimeRoot, { recursive: true });
  const target = getActiveRuntimePath(homeDir);
  const tmp = path.join(runtimeRoot, `.current.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(
      tmp,
      `${JSON.stringify(
        { version: resolved, updatedAt: new Date().toISOString() },
        null,
        2
      )}\n`,
      'utf8'
    );
    fs.renameSync(tmp, target);
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // best effort cleanup
    }
  }
  return { path: target, version: resolved };
}

export function isRuntimeInstalled(runtimeDir) {
  return (
    isDirectory(path.join(runtimeDir, '.next')) &&
    pathExists(path.join(runtimeDir, 'server.js')) &&
    pathExists(path.join(runtimeDir, 'package.json'))
  );
}

export function readRuntimePackage(runtimeDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(runtimeDir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

function compareVersions(a, b) {
  const pa = a.split(/[.-]/).map((part) => Number.parseInt(part, 10));
  const pb = b.split(/[.-]/).map((part) => Number.parseInt(part, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const na = Number.isFinite(pa[i]) ? pa[i] : 0;
    const nb = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (na !== nb) return na - nb;
  }
  return a.localeCompare(b);
}

export function listInstalledRuntimeVersions(homeDir) {
  const root = getRuntimeRoot(homeDir);
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && VERSION_RE.test(entry.name))
    .filter((entry) => isRuntimeInstalled(path.join(root, entry.name)))
    .map((entry) => entry.name)
    .sort(compareVersions);
}

function parseJsonOutput(stdout, label) {
  const trimmed = stdout.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // npm may print notices before the JSON payload
  }
  const arrayStart = trimmed.indexOf('[');
  const arrayEnd = trimmed.lastIndexOf(']');
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    try {
      return JSON.parse(trimmed.slice(arrayStart, arrayEnd + 1));
    } catch {
      // fall through
    }
  }
  const objectStart = trimmed.indexOf('{');
  const objectEnd = trimmed.lastIndexOf('}');
  if (objectStart >= 0 && objectEnd > objectStart) {
    try {
      return JSON.parse(trimmed.slice(objectStart, objectEnd + 1));
    } catch {
      // fall through
    }
  }
  throw new CliError(`${label}输出无法解析：${trimmed.slice(0, 300)}`);
}

export async function fetchLatestRuntimeVersion({
  env = process.env,
  runNpmImpl = runNpm,
} = {}) {
  const result = await runNpmImpl(
    ['view', RUNTIME_PACKAGE_NAME, 'version', '--json'],
    { env }
  );
  if (result.code !== 0) {
    throw new CliError(
      `无法从 npm registry 查询 ${RUNTIME_PACKAGE_NAME} 最新版本：${
        result.stderr.trim() || `退出码 ${result.code}`
      }`,
      { hint: '检查网络与 npm registry 配置，或使用 --runtime-tarball 指定本地运行时。' }
    );
  }
  let parsed;
  try {
    parsed = parseJsonOutput(result.stdout, 'npm view');
  } catch {
    parsed = result.stdout.trim().replace(/^"|"$/g, '');
  }
  const version = Array.isArray(parsed) ? parsed[parsed.length - 1] : String(parsed);
  return validateRuntimeVersion(version, 'registry 返回的运行时版本');
}

function parseIntegrityValue(stdout) {
  const trimmed = stdout.trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null;
  let parsed;
  try {
    parsed = parseJsonOutput(trimmed, 'npm view');
  } catch {
    parsed = trimmed.replace(/^"|"$/g, '');
  }
  if (typeof parsed !== 'string') return null;
  const integrity = parsed.trim();
  return integrity || null;
}

export async function fetchRuntimeIntegrity({
  version,
  env = process.env,
  runNpmImpl = runNpm,
} = {}) {
  const resolvedVersion = validateRuntimeVersion(version, '运行时版本');
  const result = await runNpmImpl(
    ['view', `${RUNTIME_PACKAGE_NAME}@${resolvedVersion}`, 'dist.integrity', '--json', '--loglevel=error'],
    { env }
  );
  if (result.code !== 0) {
    throw new CliError(
      `无法从 npm registry 查询 ${RUNTIME_PACKAGE_NAME}@${resolvedVersion} 的 integrity：${
        result.stderr.trim() || `退出码 ${result.code}`
      }`,
      { hint: '检查网络与 npm registry 配置，或使用 --runtime-tarball 指定本地运行时。' }
    );
  }
  const integrity = parseIntegrityValue(result.stdout);
  if (!integrity) {
    throw new CliError(
      `registry 未提供 ${RUNTIME_PACKAGE_NAME}@${resolvedVersion} 的 integrity，拒绝安装。`,
      { hint: '请检查 registry 镜像是否返回完整的包元数据。' }
    );
  }
  return integrity;
}

export async function downloadRuntimeTarball({
  version,
  homeDir,
  env = process.env,
  runNpmImpl = runNpm,
}) {
  const resolvedVersion = validateRuntimeVersion(version);
  // Require the registry-advertised digest as the trust anchor: `npm pack`
  // computes an integrity value from the bytes it just wrote, which cannot
  // detect a registry that serves a tarball without ever advertising one.
  const integrity = await fetchRuntimeIntegrity({
    version: resolvedVersion,
    env,
    runNpmImpl,
  });
  const cacheRoot = path.join(homeDir, 'cache');
  fs.mkdirSync(cacheRoot, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(cacheRoot, 'pack-'));

  try {
    const result = await runNpmImpl(
      [
        'pack',
        `${RUNTIME_PACKAGE_NAME}@${resolvedVersion}`,
        '--pack-destination',
        tmpDir,
        '--json',
        '--loglevel=error',
      ],
      { env }
    );
    if (result.code !== 0) {
      throw new CliError(
        `下载运行时 ${RUNTIME_PACKAGE_NAME}@${resolvedVersion} 失败：${
          result.stderr.trim() || `退出码 ${result.code}`
        }`,
        { hint: '检查网络与 npm registry 镜像配置，或使用 --runtime-tarball 指定本地运行时。' }
      );
    }

    const parsed = parseJsonOutput(result.stdout, 'npm pack');
    const entries = Array.isArray(parsed) ? parsed : [parsed];
    const meta = entries.find((entry) => entry?.name === RUNTIME_PACKAGE_NAME);
    if (!meta?.filename || typeof meta.filename !== 'string') {
      throw new CliError('npm pack 未返回运行时 tarball 文件名');
    }
    if (meta.version && meta.version !== resolvedVersion) {
      throw new CliError(
        `registry 返回的运行时版本不匹配：期望 ${resolvedVersion}，实际 ${meta.version}`
      );
    }

    const filename = path.basename(meta.filename);
    const downloaded = path.join(tmpDir, filename);
    if (!pathExists(downloaded)) {
      throw new CliError(`npm pack 未生成预期的 tarball：${downloaded}`);
    }

    const cached = path.join(cacheRoot, filename);
    fs.copyFileSync(downloaded, cached);
    return {
      version: resolvedVersion,
      tarballPath: cached,
      integrity,
      shasum: typeof meta.shasum === 'string' ? meta.shasum : null,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
