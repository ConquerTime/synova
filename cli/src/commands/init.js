import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getKbTemplateDir, loadSkillManifest } from '../lib/assets.js';
import { readUserConfig, writeUserConfig } from '../lib/config.js';
import {
  copyFilesSafely,
  ensureSafeParent,
  skillSources,
  templateSources,
} from '../lib/copy.js';
import { CliError } from '../lib/errors.js';
import { KB_LAYERS, legacyAppNotice } from '../lib/kb.js';
import {
  isDirectory,
  isNonEmptyDirectory,
  pathExists,
  resolveInputPath,
} from '../lib/paths.js';
import { ui as defaultUi } from '../lib/ui.js';

function runGitInit(target, ui) {
  if (pathExists(path.join(target, '.git'))) {
    ui.info('检测到已有 Git 仓库，跳过 git init');
    return;
  }
  const result = spawnSync('git', ['init'], {
    cwd: target,
    stdio: 'ignore',
    windowsHide: true,
  });
  if (result.error?.code === 'ENOENT') {
    ui.warn('未找到 git，跳过 git init（可稍后手动初始化）');
    return;
  }
  if (result.status !== 0) {
    ui.warn('git init 失败，可稍后手动初始化');
    return;
  }
  ui.ok('已初始化 Git 仓库');
}

export async function runInit(positionals, options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;
  const target = resolveInputPath(positionals[0] ?? '.', cwd);

  if (pathExists(target) && !isDirectory(target)) {
    throw new CliError(`目标路径已存在且不是目录：${target}`);
  }
  if (isNonEmptyDirectory(target) && !options.force) {
    throw new CliError(`目标目录非空：${target}`, {
      hint: '为避免覆盖已有资料，默认拒绝；确认可合并时加 --force（只补齐缺失/空文件）。',
    });
  }

  fs.mkdirSync(target, { recursive: true });

  for (const layer of KB_LAYERS) {
    if (!ensureSafeParent(target, layer)) {
      throw new CliError(`目标路径包含符号链接或非目录层级：${layer}`);
    }
  }
  if (!ensureSafeParent(target, '.agents/skills')) {
    throw new CliError('目标路径包含符号链接或非目录层级：.agents/skills');
  }

  const templateDir = getKbTemplateDir();
  const manifest = loadSkillManifest();
  const summary = copyFilesSafely({
    sources: [...templateSources(templateDir), ...skillSources(manifest)],
    targetRoot: target,
  });

  if (!options.noGit) {
    runGitInit(target, ui);
  }

  if (options.setDefault) {
    const written = writeUserConfig(target, env);
    ui.ok(`已写入默认配置：${written.path}`);
  } else if (!readUserConfig(env)) {
    ui.info('提示：如需在任意目录直接运行 synova，可执行 synova init --set-default，或在知识库根目录启动。');
  }

  ui.ok(`KB 已生成：${target}`);
  ui.print(
    `  模板文件：新增/填充 ${summary.copied} 个，跳过 ${summary.skippedExisting} 个已存在文件`
  );
  ui.print(`  skills：${manifest.skills.length} 个（写入 .agents/skills/）`);
  for (const rel of summary.blocked) {
    ui.warn(`跳过越界或非法路径：${rel}`);
  }

  const legacy = legacyAppNotice(target);
  if (legacy) ui.warn(legacy);

  ui.blank();
  ui.print('下一步：');
  ui.print(`  cd "${target}"`);
  ui.print('  synova            # 未全局安装时用 npx synova-cli');
  return 0;
}
