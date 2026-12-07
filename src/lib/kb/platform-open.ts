import path from 'node:path';
import { buildLocalOpenUri } from './ui-meta';

export type ExternalOpenMode = 'file' | 'cursor' | 'orca' | 'vscode';
export type WorkspaceOpenApp = 'finder' | 'cursor' | 'vscode' | 'orca';

export interface ExternalOpenCommand {
  command: string;
  args: string[];
  /**
   * Windows-only: pass args verbatim so `/select,` stays outside the quotes
   * around a path containing spaces.
   */
  windowsVerbatimArguments?: boolean;
}

const MAC_APP_BUNDLE: Record<Exclude<WorkspaceOpenApp, 'finder'>, string> = {
  cursor: 'Cursor',
  orca: 'Orca',
  vscode: 'Visual Studio Code',
};

const CLI_APP_COMMAND: Record<Exclude<WorkspaceOpenApp, 'finder'>, string> = {
  cursor: 'cursor',
  orca: 'orca',
  vscode: 'code',
};

function buildDefaultOpenCommand(
  platform: NodeJS.Platform,
  target: string
): ExternalOpenCommand {
  if (platform === 'darwin') {
    return { command: 'open', args: [target] };
  }
  if (platform === 'win32') {
    return { command: 'explorer.exe', args: [target] };
  }
  return { command: 'xdg-open', args: [target] };
}

function buildRevealCommand(
  platform: NodeJS.Platform,
  target: string
): ExternalOpenCommand {
  if (platform === 'darwin') {
    return { command: 'open', args: ['-R', target] };
  }
  if (platform === 'win32') {
    // Explorer's documented form is /select,<filename>; quote only the path so
    // the switch is still parsed when the path contains spaces. Node must not
    // re-quote the whole argument, hence windowsVerbatimArguments.
    return {
      command: 'explorer.exe',
      args: [`/select,"${target}"`],
      windowsVerbatimArguments: true,
    };
  }
  return { command: 'xdg-open', args: [path.dirname(target)] };
}

function buildEditorCommand(
  platform: NodeJS.Platform,
  app: Exclude<WorkspaceOpenApp, 'finder'>,
  target: string
): ExternalOpenCommand {
  if (platform === 'darwin') {
    return { command: 'open', args: ['-a', MAC_APP_BUNDLE[app], target] };
  }
  if (platform === 'win32') {
    // Never route editor launches through cmd.exe: Windows file names may
    // contain cmd metacharacters (e.g. `a&calc&.md`). A registered editor
    // scheme URI is percent-encoded and ShellExecute'd by rundll32, so it is
    // safe without a shell and does not depend on PATH lookup of .cmd shims.
    const uri = buildLocalOpenUri(app, target);
    return {
      command: 'rundll32.exe',
      args: ['url.dll,FileProtocolHandler', uri],
    };
  }
  return { command: CLI_APP_COMMAND[app], args: [target] };
}

export function buildLocalOpenCommand(
  platform: NodeJS.Platform,
  mode: ExternalOpenMode,
  absPath: string,
  options?: { reveal?: boolean }
): ExternalOpenCommand {
  if (options?.reveal) {
    return buildRevealCommand(platform, absPath);
  }
  if (mode === 'file') {
    return buildDefaultOpenCommand(platform, absPath);
  }
  return buildEditorCommand(platform, mode, absPath);
}

export function buildWorkspaceOpenCommand(
  platform: NodeJS.Platform,
  app: WorkspaceOpenApp,
  resolvedDir: string
): ExternalOpenCommand {
  if (app === 'finder') {
    return buildDefaultOpenCommand(platform, resolvedDir);
  }
  return buildEditorCommand(platform, app, resolvedDir);
}

export function describeOpenFailure(command: ExternalOpenCommand, err: unknown): string {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOENT') {
    return `未找到命令 ${command.command}。可改用默认应用打开，或安装对应编辑器的命令行工具并加入 PATH。`;
  }
  if (code === 'EEXIT') {
    return `命令 ${command.command} 执行失败（${
      err instanceof Error ? err.message : String(err)
    }）。请确认目标应用已安装并已注册对应的打开方式。`;
  }
  return err instanceof Error ? err.message : String(err);
}
