import { ensureRuntime } from '../lib/install.js';
import { getSynovaHome, resolveInputPath } from '../lib/paths.js';
import {
  fetchLatestRuntimeVersion,
  listInstalledRuntimeVersions,
  RUNTIME_PACKAGE_NAME,
  validateRuntimeVersion,
  writeActiveRuntimeVersion,
} from '../lib/runtime.js';
import { ui as defaultUi } from '../lib/ui.js';

export async function runUpdate(options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;
  const homeDir = getSynovaHome(env);

  const tarballOption = options.runtimeTarball || env.SYNOVA_RUNTIME_TARBALL;
  const tarball = tarballOption ? resolveInputPath(tarballOption, cwd) : null;

  if (tarball) {
    ui.info(`从本地 tarball 更新运行时：${tarball}`);
    const result = await ensureRuntime({
      homeDir,
      version: options.runtimeVersion || env.SYNOVA_RUNTIME_VERSION || undefined,
      tarball,
      force: true,
      env,
    });
    writeActiveRuntimeVersion(homeDir, result.version);
    ui.ok(`运行时已就绪：${RUNTIME_PACKAGE_NAME}@${result.version}`);
    ui.print(`目录：${result.dir}`);
    ui.print('知识库未做任何改动。');
    return 0;
  }

  const targetVersion = validateRuntimeVersion(
    options.runtimeVersion || env.SYNOVA_RUNTIME_VERSION || (await fetchLatestRuntimeVersion({ env })),
    '运行时版本'
  );

  const installedBefore = listInstalledRuntimeVersions(homeDir);
  if (installedBefore.includes(targetVersion) && !options.force) {
    writeActiveRuntimeVersion(homeDir, targetVersion);
    ui.ok(`运行时已是最新：${RUNTIME_PACKAGE_NAME}@${targetVersion}`);
    ui.print('如需重新安装，加 --force。');
    return 0;
  }

  ui.info(`下载 ${RUNTIME_PACKAGE_NAME}@${targetVersion} ...`);
  const result = await ensureRuntime({
    homeDir,
    version: targetVersion,
    force: options.force,
    env,
  });
  writeActiveRuntimeVersion(homeDir, result.version);
  ui.ok(`运行时已更新：${RUNTIME_PACKAGE_NAME}@${result.version}`);
  ui.print(`目录：${result.dir}`);
  if (installedBefore.length > 0) {
    ui.print(`已安装版本：${installedBefore.join(', ')} -> ${result.version}`);
  }
  ui.print('知识库未做任何改动。');
  return 0;
}