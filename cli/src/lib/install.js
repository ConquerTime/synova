import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CliError } from './errors.js';
import { pathExists, sleep } from './paths.js';
import {
  downloadRuntimeTarball,
  getRuntimeDir,
  getRuntimeRoot,
  isRuntimeInstalled,
  readRuntimePackage,
  RUNTIME_PACKAGE_NAME,
  validateRuntimeVersion,
} from './runtime.js';

export function computeIntegrity(filePath, algorithm = 'sha512') {
  const digest = crypto
    .createHash(algorithm)
    .update(fs.readFileSync(filePath))
    .digest('base64');
  return `${algorithm}-${digest}`;
}

export function verifyIntegrity(filePath, expected) {
  if (!expected) return;
  const tokens = String(expected).trim().split(/\s+/);
  const supported = new Set(['sha512', 'sha256', 'sha1']);
  let lastError = null;
  for (const token of tokens) {
    const dash = token.indexOf('-');
    if (dash < 0) continue;
    const algorithm = token.slice(0, dash);
    if (!supported.has(algorithm)) continue;
    const expectedDigest = token.slice(dash + 1).split('?')[0];
    const actual = crypto
      .createHash(algorithm)
      .update(fs.readFileSync(filePath))
      .digest('base64');
    if (actual === expectedDigest) return;
    lastError = `${algorithm} 不匹配`;
  }
  throw new CliError(`运行时 tarball 完整性校验失败${lastError ? `（${lastError}）` : ''}`);
}

export async function acquireInstallLock(
  lockPath,
  { timeoutMs = 120000, staleMs = 300000, pollMs = 200 } = {}
) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeFileSync(
          fd,
          `${JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() })}\n`
        );
      } finally {
        fs.closeSync(fd);
      }
      let released = false;
      return () => {
        if (released) return;
        released = true;
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // best effort: another process may have removed a stale lock
        }
      };
    } catch (err) {
      if (err?.code !== 'EEXIST') {
        throw new CliError(`无法创建安装锁 ${lockPath}：${err.message}`);
      }
      let stat;
      try {
        stat = fs.statSync(lockPath);
      } catch {
        continue;
      }
      if (Date.now() - stat.mtimeMs > staleMs) {
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // retry loop
        }
        continue;
      }
      if (Date.now() >= deadline) {
        throw new CliError('另一个 Synova 进程正在安装运行时，请稍后重试。', {
          hint: `如果确认没有其他进程，可删除锁文件：${lockPath}`,
        });
      }
      await sleep(pollMs);
    }
  }
}

async function loadTar() {
  try {
    const tar = await import('tar');
    if (typeof tar.x !== 'function') throw new Error('tar.x 不可用');
    return tar;
  } catch (err) {
    throw new CliError(`缺少解压依赖 tar：${err.message}`, {
      hint: '请重新安装 synova-cli，确保其依赖被完整安装。',
    });
  }
}

async function extractRuntimePackage(tarballPath, targetDir) {
  const tar = await loadTar();
  await tar.x({
    file: tarballPath,
    cwd: targetDir,
    strip: 1,
    filter: (entryPath) =>
      entryPath === 'package' || entryPath.startsWith('package/'),
  });
}

/**
 * Installs a runtime tarball atomically:
 * download/extract into a temp directory next to the target, validate, then rename.
 * A cross-process lock serializes concurrent installs; failures clean up temp state.
 */
export async function installFromTarball(
  tarballPath,
  {
    homeDir,
    expectedVersion,
    integrity,
    force = false,
    source = 'local',
    lockOptions,
  } = {}
) {
  const resolvedTarball = path.resolve(tarballPath);
  if (!pathExists(resolvedTarball)) {
    throw new CliError(`找不到运行时 tarball：${resolvedTarball}`);
  }
  if (source === 'npm' && !integrity) {
    throw new CliError('npm 来源的运行时缺少 integrity，拒绝安装');
  }
  verifyIntegrity(resolvedTarball, integrity);
  const computedIntegrity = computeIntegrity(resolvedTarball);

  const runtimeRoot = getRuntimeRoot(homeDir);
  fs.mkdirSync(runtimeRoot, { recursive: true });
  const releaseLock = await acquireInstallLock(
    path.join(runtimeRoot, '.install.lock'),
    lockOptions
  );

  let tmpDir = null;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // best effort cleanup
      }
      tmpDir = null;
    }
    releaseLock();
  };
  const onSignal = (signal) => {
    cleanup();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    // We hold the install lock, so leftover temp dirs belong to interrupted runs.
    for (const entry of fs.readdirSync(runtimeRoot)) {
      if (entry.startsWith('.tmp-')) {
        fs.rmSync(path.join(runtimeRoot, entry), { recursive: true, force: true });
      }
    }
    tmpDir = fs.mkdtempSync(path.join(runtimeRoot, '.tmp-'));
    await extractRuntimePackage(resolvedTarball, tmpDir);

    const pkg = readRuntimePackage(tmpDir);
    if (!pkg) {
      throw new CliError('运行时 tarball 缺少有效的 package.json');
    }
    if (pkg.name !== RUNTIME_PACKAGE_NAME) {
      throw new CliError(
        `运行时 tarball 包名不匹配：期望 ${RUNTIME_PACKAGE_NAME}，实际 ${pkg.name ?? '(空)'}`
      );
    }
    const version = validateRuntimeVersion(pkg.version, '运行时 tarball 版本');
    if (expectedVersion && version !== expectedVersion) {
      throw new CliError(
        `运行时 tarball 版本不匹配：期望 ${expectedVersion}，实际 ${version}`
      );
    }
    if (!isRuntimeInstalled(tmpDir)) {
      throw new CliError('运行时 tarball 缺少 server.js、.next 或 package.json，无法启动');
    }

    const targetDir = getRuntimeDir(homeDir, version);
    if (isRuntimeInstalled(targetDir) && !force) {
      return { version, dir: targetDir, installed: false, integrity: computedIntegrity };
    }

    fs.writeFileSync(
      path.join(tmpDir, '.synova-install.json'),
      `${JSON.stringify(
        {
          name: RUNTIME_PACKAGE_NAME,
          version,
          source,
          integrity: computedIntegrity,
          installedAt: new Date().toISOString(),
        },
        null,
        2
      )}\n`,
      'utf8'
    );

    let backupDir = null;
    if (pathExists(targetDir)) {
      backupDir = path.join(
        runtimeRoot,
        `.old-${version}-${process.pid}-${Date.now()}`
      );
      try {
        fs.renameSync(targetDir, backupDir);
      } catch (err) {
        throw new CliError(
          `无法替换已安装的运行时（文件可能正被占用）：${err.message}`,
          { hint: '请先停止正在运行的 synova 进程后重试。' }
        );
      }
    }
    try {
      fs.renameSync(tmpDir, targetDir);
      tmpDir = null;
    } catch (err) {
      if (backupDir && !pathExists(targetDir)) {
        try {
          fs.renameSync(backupDir, targetDir);
          backupDir = null;
        } catch {
          // keep backup for manual recovery
        }
      }
      throw new CliError(`安装运行时失败：${err.message}`);
    }
    if (backupDir) {
      try {
        fs.rmSync(backupDir, { recursive: true, force: true });
      } catch {
        // best effort cleanup of the previous install
      }
    }

    return { version, dir: targetDir, installed: true, integrity: computedIntegrity };
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    cleanup();
  }
}

export async function ensureRuntime({
  homeDir,
  version,
  tarball,
  force = false,
  env = process.env,
  runNpmImpl,
} = {}) {
  if (tarball) {
    const resolved = path.resolve(tarball);
    return installFromTarball(resolved, {
      homeDir,
      expectedVersion: version ? validateRuntimeVersion(version) : undefined,
      force,
      source: 'tarball',
    });
  }

  const resolvedVersion = validateRuntimeVersion(version, '运行时版本');
  const targetDir = getRuntimeDir(homeDir, resolvedVersion);
  if (isRuntimeInstalled(targetDir) && !force) {
    return { version: resolvedVersion, dir: targetDir, installed: false };
  }

  const downloaded = await downloadRuntimeTarball({
    version: resolvedVersion,
    homeDir,
    env,
    ...(runNpmImpl ? { runNpmImpl } : {}),
  });
  return installFromTarball(downloaded.tarballPath, {
    homeDir,
    expectedVersion: resolvedVersion,
    integrity: downloaded.integrity,
    force,
    source: 'npm',
  });
}
