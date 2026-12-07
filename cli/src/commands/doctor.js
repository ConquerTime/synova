import fs from 'node:fs';
import { getKbTemplateDir, loadSkillManifest } from '../lib/assets.js';
import { getUserConfigPath, readUserConfig } from '../lib/config.js';
import { CliError } from '../lib/errors.js';
import { describeKbSource, inspectKb, legacyAppNotice, resolveKbRoot } from '../lib/kb.js';
import { checkNodeVersion, MIN_NODE_MAJOR } from '../lib/node-version.js';
import { runNpm } from '../lib/npm.js';
import { CLI_VERSION } from '../lib/package-info.js';
import { getSynovaHome } from '../lib/paths.js';
import { findAvailablePort } from '../lib/ports.js';
import {
  getRuntimeDir,
  isRuntimeInstalled,
  listInstalledRuntimeVersions,
  readActiveRuntimeVersion,
  RUNTIME_PACKAGE_NAME,
} from '../lib/runtime.js';
import { ui as defaultUi } from '../lib/ui.js';

export async function runDoctor(options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;
  const platform = ctx.platform ?? process.platform;

  let failures = 0;
  let warnings = 0;
  const ok = (label, detail = '') => ui.print(`[ok]   ${label}${detail ? `：${detail}` : ''}`);
  const info = (label, detail = '') => ui.print(`[info] ${label}${detail ? `：${detail}` : ''}`);
  const warn = (label, detail = '') => {
    warnings += 1;
    ui.print(`[warn] ${label}${detail ? `：${detail}` : ''}`);
  };
  const fail = (label, detail = '') => {
    failures += 1;
    ui.print(`[fail] ${label}${detail ? `：${detail}` : ''}`);
  };

  ui.print('Synova doctor');
  ui.print('');

  const node = checkNodeVersion();
  if (node.ok) ok('Node', node.version);
  else fail('Node', `需要 >= ${MIN_NODE_MAJOR}，当前 ${node.version}`);

  info('平台', `${platform} ${process.arch}`);
  info('CLI 版本', CLI_VERSION);

  const npm = await runNpm(['--version'], { env }).catch((err) => ({
    code: 1,
    stdout: '',
    stderr: err.message,
  }));
  if (npm.code === 0) ok('npm', npm.stdout.trim());
  else warn('npm', npm.stderr.trim() || '不可用；start/update 需要 npm 下载运行时');

  const resolved = resolveKbRoot({ kbFlag: options.kb, cwd, env });
  if (!resolved.kbRoot) {
    fail('知识库', '未找到；用 --kb 指定或先运行 synova init <dir>');
  } else {
    const kb = inspectKb(resolved.kbRoot);
    if (!kb.exists) {
      fail('知识库', `目录不存在：${resolved.kbRoot}`);
    } else if (!kb.ok) {
      fail('知识库', `缺少四层结构；可在 KB 根目录运行 synova init . --force 补齐`);
    } else if (kb.missing.length > 0) {
      fail(
        '知识库',
        `${kb.kbRoot} 缺少层级：${kb.missing.join('、')}；可运行 synova init . --force 补齐`
      );
      const legacy = legacyAppNotice(kb.kbRoot);
      if (legacy) warn('旧模型 A', legacy);
    } else {
      ok('知识库', `${kb.kbRoot}（来源：${describeKbSource(resolved.source)}）`);
      const legacy = legacyAppNotice(kb.kbRoot);
      if (legacy) warn('旧模型 A', legacy);
    }
  }

  const configPath = getUserConfigPath(env);
  const config = readUserConfig(env);
  if (config) {
    info('用户配置', `${configPath} -> ${config.kbRoot}`);
  } else if (fs.existsSync(configPath)) {
    warn('用户配置', `${configPath} 存在但无法解析；可删除后重新运行 synova init --set-default`);
  } else {
    info('用户配置', '未设置（可选）');
  }

  try {
    getKbTemplateDir();
    const manifest = loadSkillManifest();
    ok('内置资产', `kb-template + ${manifest.skills.length} 个 skill`);
  } catch (err) {
    fail('内置资产', err instanceof CliError ? err.message : String(err));
  }

  const homeDir = getSynovaHome(env);
  const versions = listInstalledRuntimeVersions(homeDir);
  const activeVersion = readActiveRuntimeVersion(homeDir);
  const selectedVersion = activeVersion || CLI_VERSION;
  const selected = getRuntimeDir(homeDir, selectedVersion);
  if (isRuntimeInstalled(selected)) {
    ok(
      '运行时',
      `${RUNTIME_PACKAGE_NAME}@${selectedVersion}${activeVersion ? '（激活版本）' : ''} -> ${selected}`
    );
  } else if (versions.length > 0) {
    warn(
      '运行时',
      `已安装 ${versions.join(', ')}，但当前使用的 ${selectedVersion} 尚未安装；start 会自动下载`
    );
  } else {
    warn('运行时', '尚未安装；首次 start 会从 npm registry 下载');
  }
  if (versions.length > 0) {
    info('已安装运行时', versions.join(', '));
  }

  const startPort = options.port ?? 3210;
  const freePort = await findAvailablePort(startPort, {
    host: '127.0.0.1',
    maxAttempts: 1,
  });
  if (freePort) {
    ok('端口', `${startPort} 可用（监听 127.0.0.1）`);
  } else {
    warn('端口', `${startPort} 已被占用；start 会自动顺延到下一个可用端口`);
  }

  ui.print('');
  ui.print(`结果：失败 ${failures}，警告 ${warnings}`);
  return failures > 0 ? 1 : 0;
}