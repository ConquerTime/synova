import { getKbTemplateDir, loadSkillManifest } from '../lib/assets.js';
import { CliError } from '../lib/errors.js';
import {
  describeKbSource,
  inspectKb,
  legacyAppNotice,
  resolveKbRoot,
} from '../lib/kb.js';
import { applySync, formatSyncPlan, planSync } from '../lib/sync-core.js';
import { ui as defaultUi } from '../lib/ui.js';

export async function runSync(options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;

  const resolved = resolveKbRoot({ kbFlag: options.kb, cwd, env });
  if (!resolved.kbRoot) {
    throw new CliError('未找到知识库。', {
      hint: '请用 --kb 指定目录、设置 KB_ROOT、在知识库根目录运行，或先执行 synova init <dir>。',
    });
  }
  const kb = inspectKb(resolved.kbRoot);
  if (!kb.exists || !kb.ok) {
    throw new CliError(`不是有效的知识库：${resolved.kbRoot}`);
  }

  const legacy = legacyAppNotice(resolved.kbRoot);
  if (legacy) ui.warn(legacy);

  const plan = planSync({
    kbRoot: kb.kbRoot,
    templateDir: getKbTemplateDir(),
    manifest: loadSkillManifest(),
  });

  ui.print(`KB: ${kb.kbRoot}（来源：${describeKbSource(resolved.source)}）`);
  ui.print(
    `AGENTS.md / skills：新增 ${plan.additions}，更新 ${plan.updates}，未变 ${plan.unchanged}，受阻 ${plan.blocked}`
  );

  if (plan.additions + plan.updates === 0 && plan.blocked === 0) {
    ui.ok('已是最新，无差异。');
    return 0;
  }

  const formatted = formatSyncPlan(plan);
  if (formatted) ui.print(`\n${formatted}`);

  if (plan.blocked > 0) {
    ui.error('存在无法安全写入的目标（符号链接或非普通文件），请手动处理后重试。');
    return 1;
  }

  if (!options.write) {
    ui.warn('检测到差异，未写入任何文件。确认后运行 synova sync --write 应用。');
    return 1;
  }

  const written = applySync(plan);
  ui.ok(`已同步 ${written.length} 个文件。`);
  return 0;
}