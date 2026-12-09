import { runDoctor } from './commands/doctor.js';
import { runInit } from './commands/init.js';
import { runPalace } from './commands/palace.js';
import { runPlan } from './commands/plan.js';
import { runQueue } from './commands/queue.js';
import { runStart } from './commands/start.js';
import { runStudy } from './commands/study.js';
import { runSync } from './commands/sync.js';
import { runUpdate } from './commands/update.js';
import { HELP_TEXT, parseCliArgs } from './lib/args.js';
import { CliError, formatCliError } from './lib/errors.js';
import { CLI_VERSION } from './lib/package-info.js';
import { createUi } from './lib/ui.js';

export async function main(argv, ctx = {}) {
  const ui = ctx.ui ?? createUi();
  const commandCtx = { ...ctx, ui };
  try {
    const parsed = parseCliArgs(argv);
    if (parsed.command === 'help' || parsed.options.help) {
      ui.print(HELP_TEXT);
      return 0;
    }
    if (parsed.command === 'version' || parsed.options.version) {
      ui.print(CLI_VERSION);
      return 0;
    }

    switch (parsed.command) {
      case 'init':
        return await runInit(parsed.positionals, parsed.options, commandCtx);
      case 'start':
        return await runStart(parsed.options, commandCtx);
      case 'update':
        return await runUpdate(parsed.options, commandCtx);
      case 'sync':
        return await runSync(parsed.options, commandCtx);
      case 'doctor':
        return await runDoctor(parsed.options, commandCtx);
      case 'queue':
        return await runQueue(parsed.positionals, parsed.options, commandCtx);
      case 'plan':
        return await runPlan(parsed.positionals, parsed.options, commandCtx);
      case 'study':
        return await runStudy(parsed.positionals, parsed.options, commandCtx);
      case 'palace':
        return await runPalace(parsed.positionals, parsed.options, commandCtx);
      default:
        throw new CliError(`未知命令：${parsed.command}`);
    }
  } catch (err) {
    ui.error(formatCliError(err));
    return err instanceof CliError ? err.exitCode : 1;
  }
}
