import { CliError } from '../lib/errors.js';
import { describeKbSource, inspectKb, resolveKbRoot } from '../lib/kb.js';
import { scanPalaces } from '../lib/palace/scan.js';
import { ui as defaultUi } from '../lib/ui.js';

function resolveKbOrThrow(options, cwd, env) {
  const resolved = resolveKbRoot({ kbFlag: options.kb, cwd, env });
  if (!resolved.kbRoot) {
    throw new CliError('未找到知识库。', {
      hint: '请用 --kb 指定目录、设置 KB_ROOT、在知识库根目录运行，或先执行 synova init <dir>。',
    });
  }
  const inspected = inspectKb(resolved.kbRoot);
  if (!inspected.exists || !inspected.ok) {
    throw new CliError(`不是有效的知识库：${inspected.kbRoot}`);
  }
  return { kbRoot: inspected.kbRoot, source: resolved.source };
}

function printJson(ui, payload) {
  ui.print(JSON.stringify(payload, null, 2));
}

export async function runPalace(positionals, options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;

  const [sub, target] = positionals;
  if (sub !== 'validate') {
    throw new CliError(`未知的 palace 子命令：${sub ?? '(空)'}`, {
      hint: '可用：synova palace validate [路径] [--json]',
    });
  }

  const { kbRoot, source } = resolveKbOrThrow(options, cwd, env);
  if (!options.json) {
    ui.info(`KB: ${kbRoot}（来源：${describeKbSource(source)}）`);
  }

  let report;
  try {
    report = scanPalaces({ kbRoot, target, cwd });
  } catch (err) {
    throw new CliError(err instanceof Error ? err.message : String(err));
  }

  if (options.json) {
    printJson(ui, {
      ok: report.ok,
      command: 'palace validate',
      scanned: report.scanned,
      palaceCount: report.palaceCount,
      files: report.files,
      failures: report.failures,
    });
    return report.ok ? 0 : 1;
  }

  if (report.ok) {
    ui.ok(`OK：扫描 ${report.scanned} 篇 Markdown，${report.palaceCount} 座宫殿，全部通过。`);
    return 0;
  }

  ui.warn(
    `发现 ${report.failures.length} 处宫殿校验失败（扫描 ${report.scanned} 篇 Markdown）：`
  );
  for (const failure of report.failures) {
    const where = failure.block > 0 ? `第 ${failure.block} 个宫殿块` : '文件';
    ui.print(`  ✗ ${failure.file} ${where}`);
    for (const error of failure.errors) {
      ui.print(`      - ${error}`);
    }
  }
  return 1;
}