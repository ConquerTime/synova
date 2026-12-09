import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { OrcaBot } from './orca-handoff';

/**
 * The Orca CLI bridge is the only seam where the Synova App touches the local
 * `orca` command. Command lookup and the process runner are injectable so tests
 * never spawn the real CLI.
 */
export interface OrcaProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type OrcaRunProcess = (
  command: string,
  args: string[],
  options?: { timeoutMs?: number }
) => Promise<OrcaProcessResult>;

export interface OrcaBridgeOptions {
  env?: Record<string, string | undefined>;
  isExecutable?: (filePath: string) => boolean;
  runProcess?: OrcaRunProcess;
  timeoutMs?: number;
}

export class OrcaBridgeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'OrcaBridgeError';
    this.code = code;
  }
}

function defaultIsExecutable(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile() && (fs.accessSync(filePath, fs.constants.X_OK), true);
  } catch {
    return false;
  }
}

function defaultRunProcess(
  command: string,
  args: string[],
  options?: { timeoutMs?: number }
): Promise<OrcaProcessResult> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        timeout: options?.timeoutMs ?? 30_000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          if (typeof error.code === 'number') {
            resolve({ code: error.code, stdout, stderr });
          } else {
            // A string code (ENOENT, EACCES…) or a killed/timeout error means
            // the command did not complete.
            reject(error);
          }
          return;
        }
        resolve({ code: 0, stdout, stderr });
      }
    );
  });
}

function resolveDeps(options: OrcaBridgeOptions) {
  return {
    env: options.env ?? process.env,
    isExecutable: options.isExecutable ?? defaultIsExecutable,
    runProcess: options.runProcess ?? defaultRunProcess,
    timeoutMs: options.timeoutMs ?? 30_000,
  };
}

function executableNames(env: Record<string, string | undefined>): string[] {
  if (process.platform !== 'win32') return ['orca'];
  const extensions = (env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM')
    .split(';')
    .map((ext) => ext.trim())
    .filter(Boolean);
  return ['orca', ...extensions.map((ext) => `orca${ext.toLowerCase()}`)];
}

/**
 * Resolve the Orca executable: `ORCA_CLI_COMMAND` when it points at an
 * executable file, otherwise the first `orca` found on `PATH`.
 */
export function resolveOrcaCommand(options: OrcaBridgeOptions = {}): string | null {
  const { env, isExecutable } = resolveDeps(options);
  const configured = env.ORCA_CLI_COMMAND?.trim();
  if (configured && isExecutable(configured)) return configured;

  const names = executableNames(env);
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

interface RawOrcaBot {
  id?: unknown;
  name?: unknown;
  paused?: unknown;
  specialty?: unknown;
}

function parseBotList(stdout: string): OrcaBot[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new OrcaBridgeError('orca-list-failed', 'orca bot list 返回的不是 JSON');
  }
  const bots = (parsed as { result?: { bots?: unknown } } | null)?.result?.bots;
  if (!Array.isArray(bots)) {
    throw new OrcaBridgeError('orca-list-failed', 'orca bot list 缺少 result.bots');
  }
  const result: OrcaBot[] = [];
  for (const raw of bots as RawOrcaBot[]) {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) continue;
    if (raw.paused === true) continue;
    const bot: OrcaBot = { name: raw.name };
    if (typeof raw.id === 'string') bot.id = raw.id;
    if (typeof raw.specialty === 'string') bot.specialty = raw.specialty;
    result.push(bot);
  }
  return result;
}

/** List reachable Orca bots, skipping paused ones. */
export async function listOrcaBots(
  options: OrcaBridgeOptions = {}
): Promise<{ command: string; bots: OrcaBot[] }> {
  const { runProcess, timeoutMs } = resolveDeps(options);
  const command = resolveOrcaCommand(options);
  if (!command) {
    throw new OrcaBridgeError('orca-unavailable', '未找到 orca 命令');
  }
  let result: OrcaProcessResult;
  try {
    result = await runProcess(command, ['bot', 'list', '--json'], { timeoutMs });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new OrcaBridgeError('orca-list-failed', `运行 orca bot list 失败：${message}`);
  }
  if (result.code !== 0) {
    const detail = result.stderr.trim() || `退出码 ${result.code ?? '未知'}`;
    throw new OrcaBridgeError('orca-list-failed', `orca bot list 失败：${detail}`);
  }
  return { command, bots: parseBotList(result.stdout) };
}
export interface SendOrcaHandoffInput {
  /** Bot name exactly as it appeared in the current `bot list` result. */
  botName: string;
  subject: string;
  body: string;
  bots: OrcaBot[];
}

/**
 * Hand the already-rendered handoff body to an Orca bot's brand-new chat.
 *
 * The bot name must exactly match the caller's current bot list; a mismatch is
 * rejected before any temp file is written or process is spawned. The CLI is
 * invoked with an argument array (never a shell), so names with spaces or
 * punctuation stay a single `--to` value.
 */
export async function sendOrcaHandoff(
  input: SendOrcaHandoffInput,
  options: OrcaBridgeOptions = {}
): Promise<{ command: string; args: string[] }> {
  const { runProcess, timeoutMs } = resolveDeps(options);
  const command = resolveOrcaCommand(options);
  if (!command) {
    throw new OrcaBridgeError('orca-unavailable', '未找到 orca 命令');
  }
  if (!input.bots.some((bot) => bot.name === input.botName)) {
    throw new OrcaBridgeError(
      'bot-not-listed',
      `Orca bot「${input.botName}」不在当前列表中，未发送`
    );
  }

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'synova-orca-handoff-'));
  try {
    const bodyPath = path.join(tempDir, 'handoff.md');
    await fs.promises.writeFile(bodyPath, input.body, 'utf8');
    const args = [
      'orchestration',
      'send',
      '--to',
      `bot:${input.botName}`,
      '--type',
      'handoff',
      '--chat',
      'new',
      '--subject',
      input.subject,
      '--body-file',
      bodyPath,
    ];

    let result: OrcaProcessResult;
    try {
      result = await runProcess(command, args, { timeoutMs });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new OrcaBridgeError('send-failed', `发送到 Orca 失败：${message}`);
    }
    if (result.code !== 0) {
      const detail = result.stderr.trim() || `退出码 ${result.code ?? '未知'}`;
      throw new OrcaBridgeError('send-failed', `发送到 Orca 失败：${detail}`);
    }
    return { command, args };
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  }
}