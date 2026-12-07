import { spawn } from 'node:child_process';
import path from 'node:path';
import { openBrowser } from '../lib/browser.js';
import { CliError } from '../lib/errors.js';
import { ensureRuntime } from '../lib/install.js';
import {
  describeKbSource,
  inspectKb,
  legacyAppNotice,
  resolveKbRoot,
} from '../lib/kb.js';
import { CLI_VERSION } from '../lib/package-info.js';
import { findAvailablePort } from '../lib/ports.js';
import { getSynovaHome, resolveInputPath } from '../lib/paths.js';
import {
  getRuntimeDir,
  isRuntimeInstalled,
  readActiveRuntimeVersion,
  RUNTIME_PACKAGE_NAME,
  validateRuntimeVersion,
} from '../lib/runtime.js';
import { formatServerUrl, waitForServer } from '../lib/server.js';
import { ui as defaultUi } from '../lib/ui.js';

const DEFAULT_PORT = 3210;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function isLoopback(host) {
  return LOOPBACK_HOSTS.has(host);
}

export async function runStart(options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;
  const platform = ctx.platform ?? process.platform;

  const resolved = resolveKbRoot({ kbFlag: options.kb, cwd, env });
  if (!resolved.kbRoot) {
    throw new CliError('未找到知识库。', {
      hint: '请用 --kb 指定目录、设置 KB_ROOT、在知识库根目录运行，或先执行 synova init <dir>。',
    });
  }
  const kb = inspectKb(resolved.kbRoot);
  if (!kb.exists) {
    throw new CliError(`知识库目录不存在：${resolved.kbRoot}`);
  }
  if (!kb.ok) {
    throw new CliError(
      `不是有效的知识库：${resolved.kbRoot}（缺少 ${kb.missing.join('、')}）`,
      { hint: '可用 synova init <dir> 生成四层目录骨架。' }
    );
  }

  if (kb.missing.length > 0) {
    ui.warn(`知识库缺少 ${kb.missing.join('、')}；App 仍可运行，可用 synova init . --force 补齐。`);
  }

  const legacy = legacyAppNotice(resolved.kbRoot);
  if (legacy) ui.warn(legacy);

  const homeDir = getSynovaHome(env);
  const tarballOption = options.runtimeTarball || env.SYNOVA_RUNTIME_TARBALL;
  const tarball = tarballOption ? resolveInputPath(tarballOption, cwd) : null;
  const explicitVersion = options.runtimeVersion || env.SYNOVA_RUNTIME_VERSION;
  const activeVersion =
    !explicitVersion && !tarball ? readActiveRuntimeVersion(homeDir) : null;
  const requestedVersion = validateRuntimeVersion(
    explicitVersion || activeVersion || CLI_VERSION,
    '运行时版本'
  );

  let installed;
  if (tarball) {
    ui.info(`使用本地运行时 tarball：${tarball}`);
    installed = await ensureRuntime({
      homeDir,
      version: options.runtimeVersion || env.SYNOVA_RUNTIME_VERSION || undefined,
      tarball,
      env,
    });
  } else {
    const targetDir = getRuntimeDir(homeDir, requestedVersion);
    if (isRuntimeInstalled(targetDir)) {
      ui.info(
        `使用已安装运行时：${RUNTIME_PACKAGE_NAME}@${requestedVersion}${
          activeVersion ? '（激活版本）' : ''
        }`
      );
      installed = { version: requestedVersion, dir: targetDir, installed: false };
    } else {
      ui.info(`首次启动：从 npm registry 下载 ${RUNTIME_PACKAGE_NAME}@${requestedVersion} ...`);
      installed = await ensureRuntime({ homeDir, version: requestedVersion, env });
      ui.ok(`运行时已安装：${installed.dir}`);
    }
  }

  const host = (options.host?.trim() || '127.0.0.1').trim();
  let port;
  if (options.port) {
    const free = await findAvailablePort(options.port, { host, maxAttempts: 1 });
    if (!free) {
      throw new CliError(`端口 ${options.port} 已被占用。`, {
        hint: '换一个 --port，或省略 --port 让 CLI 从 3210 自动顺延。',
      });
    }
    port = free;
  } else {
    const free = await findAvailablePort(DEFAULT_PORT, { host });
    if (!free) {
      throw new CliError(`端口 ${DEFAULT_PORT}-${DEFAULT_PORT + 19} 均被占用。`, {
        hint: '释放端口，或用 --port 指定其他起始端口。',
      });
    }
    port = free;
    if (port !== DEFAULT_PORT) {
      ui.info(`端口 ${DEFAULT_PORT} 被占用，自动改用 ${port}。`);
    }
  }

  if (!isLoopback(host)) {
    ui.warn(
      `当前监听 ${host}，局域网内其他设备可访问。仅在可信网络使用；默认请用 127.0.0.1。`
    );
  }

  const url = formatServerUrl(
    host === '0.0.0.0' ? 'localhost' : host === '::' ? '[::1]' : host,
    port
  );
  ui.print(`KB: ${kb.kbRoot}（来源：${describeKbSource(resolved.source)}）`);
  ui.print(`运行时: ${installed.version} -> ${installed.dir}`);
  ui.print(`启动: ${url}`);

  const child = spawn(process.execPath, [path.join(installed.dir, 'server.js')], {
    cwd: installed.dir,
    env: {
      ...env,
      KB_ROOT: kb.kbRoot,
      PORT: String(port),
      HOSTNAME: host,
      NODE_ENV: 'production',
      SYNOVA_RUNTIME_VERSION: installed.version,
      NEXT_TELEMETRY_DISABLED: env.NEXT_TELEMETRY_DISABLED ?? '1',
    },
    stdio: 'inherit',
    windowsHide: false,
  });

  let spawnError = null;
  child.once('error', (err) => {
    spawnError = err;
  });

  const ready = await waitForServer({
    host,
    port,
    timeoutMs: 60000,
    isStopped: () => Boolean(spawnError) || child.exitCode !== null,
  });

  if (spawnError) {
    throw new CliError(`启动运行时失败：${spawnError.message}`);
  }
  if (child.exitCode !== null) {
    return child.exitCode ?? 1;
  }
  if (!ready) {
    ui.warn(`等待服务就绪超时；若浏览器未打开，请手动访问 ${url} 并查看上方日志。`);
  } else if (options.open) {
    openBrowser(url, {
      platform,
      onError: () => ui.warn(`无法自动打开浏览器，请手动访问 ${url}`),
    });
  } else {
    ui.info('已禁用自动打开浏览器（--no-open）。');
  }

  const onSigint = () => {
    try {
      child.kill('SIGINT');
    } catch {
      // child may have exited already
    }
  };
  const onSigterm = () => {
    try {
      child.kill('SIGTERM');
    } catch {
      // child may have exited already
    }
  };
  process.once('SIGINT', onSigint);
  process.once('SIGTERM', onSigterm);

  const exit = await new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  process.removeListener('SIGINT', onSigint);
  process.removeListener('SIGTERM', onSigterm);

  if (exit.signal === 'SIGINT') return 130;
  return exit.code ?? 1;
}