import path from 'node:path';

export type ExternalOpenMode = 'file' | 'cursor' | 'orca' | 'vscode';
export type WorkspaceOpenApp = 'finder' | 'cursor' | 'vscode' | 'orca';

export interface ExternalOpenCommand {
  command: string;
  args: string[];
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
    return { command: 'explorer.exe', args: ['/select,', target] };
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
    // editors ship `cursor.cmd` / `code.cmd`; cmd.exe resolves them through PATHEXT
    return {
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', CLI_APP_COMMAND[app], target],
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
  return err instanceof Error ? err.message : String(err);
}