import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import os from 'node:os';

export type PickerErrorCode =
  | 'picker_unavailable'
  | 'picker_failed'
  | 'picker_timeout'
  | 'picker_busy';

export type PickerResult =
  | { path: string }
  | { cancelled: true }
  | { error: PickerErrorCode };

export type PickerKind = 'macos' | 'windows' | 'linux-zenity' | 'linux-kdialog';

export interface PickerCommand {
  kind: PickerKind;
  command: string;
  args: string[];
}

export interface PickerDeps {
  platform?: NodeJS.Platform;
  spawnImpl?: typeof spawn;
  commandExists?: (command: string) => boolean;
  timeoutMs?: number;
}

const PICKER_PROMPT = '选择 Synova 知识库目录';
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

let pickerInFlight = false;
let testDeps: PickerDeps | null = null;

function defaultCommandExists(command: string): boolean {
  const result = spawnSync('which', [command], { stdio: 'ignore' });
  return result.status === 0;
}

export function buildPickerCommand(
  platform: NodeJS.Platform = process.platform,
  commandExists: (command: string) => boolean = defaultCommandExists
): PickerCommand | null {
  if (platform === 'darwin') {
    return {
      kind: 'macos',
      command: 'osascript',
      args: ['-e', `POSIX path of (choose folder with prompt "${PICKER_PROMPT}")`],
    };
  }
  if (platform === 'win32') {
    const script = [
      '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
      '$OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
      `$dialog.Description = '${PICKER_PROMPT}'`,
      '$dialog.ShowNewFolderButton = $true',
      'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath }',
    ].join('; ');
    return {
      kind: 'windows',
      command: 'powershell.exe',
      args: ['-NoProfile', '-STA', '-Command', script],
    };
  }
  if (commandExists('zenity')) {
    return {
      kind: 'linux-zenity',
      command: 'zenity',
      args: ['--file-selection', '--directory', `--title=${PICKER_PROMPT}`],
    };
  }
  if (commandExists('kdialog')) {
    return {
      kind: 'linux-kdialog',
      command: 'kdialog',
      args: ['--getexistingdirectory', os.homedir(), '--title', PICKER_PROMPT],
    };
  }
  return null;
}

export function parsePickerOutput(
  kind: PickerKind,
  stdout: string,
  stderr: string,
  exitCode: number | null
): PickerResult {
  const text = stdout.replace(/\uFEFF/g, '').trim();
  if (exitCode === 0 && text) {
    return { path: text.split('\n').filter(Boolean).pop()!.trim() };
  }
  if (kind === 'macos' && /user canceled|user cancelled/i.test(stderr)) {
    return { cancelled: true };
  }
  if (kind === 'windows' && exitCode === 0 && !text) {
    return { cancelled: true };
  }
  if ((kind === 'linux-zenity' || kind === 'linux-kdialog') && exitCode === 1 && !text) {
    return { cancelled: true };
  }
  return { error: 'picker_failed' };
}

function runPicker(command: PickerCommand, deps: PickerDeps): Promise<PickerResult> {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let child: ChildProcess | null = null;
    const finish = (result: PickerResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try {
        child?.kill('SIGKILL');
      } catch {
        // best effort
      }
      finish({ error: 'picker_timeout' });
    }, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    try {
      child = (deps.spawnImpl ?? spawn)(command.command, command.args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch {
      finish({ error: 'picker_unavailable' });
      return;
    }

    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
      if (stdout.length > 8192) stdout = stdout.slice(-8192);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
      if (stderr.length > 8192) stderr = stderr.slice(-8192);
    });
    child.once('error', (err: NodeJS.ErrnoException) => {
      finish({
        error: err.code === 'ENOENT' ? 'picker_unavailable' : 'picker_failed',
      });
    });
    child.once('close', (code) => {
      finish(parsePickerOutput(command.kind, stdout, stderr, code));
    });
  });
}

export async function pickDirectory(deps?: PickerDeps): Promise<PickerResult> {
  if (pickerInFlight) return { error: 'picker_busy' };
  pickerInFlight = true;
  try {
    const effective = deps ?? testDeps ?? {};
    const command = buildPickerCommand(
      effective.platform ?? process.platform,
      effective.commandExists ?? defaultCommandExists
    );
    if (!command) return { error: 'picker_unavailable' };
    return await runPicker(command, effective);
  } finally {
    pickerInFlight = false;
  }
}

export function isPickerBusy(): boolean {
  return pickerInFlight;
}

export function setDirectoryPickerForTests(deps: PickerDeps | null): void {
  testDeps = deps;
  pickerInFlight = false;
}
