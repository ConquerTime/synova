import { spawn } from 'node:child_process';

export interface LaunchCommand {
  command: string;
  args: string[];
  /** Windows-only: do not let Node quote/escape the already-formed argv. */
  windowsVerbatimArguments?: boolean;
}

export interface LaunchOptions {
  spawnImpl?: typeof spawn;
  /**
   * Windows explorer.exe returns 1 even on success, so Windows launches are
   * detached (resolve on spawn). Other platforms wait for exit 0 so a missing
   * editor application is still reported.
   */
  detached?: boolean;
}

/**
 * Launches a detached process without a shell and resolves as soon as the OS
 * created it, without waiting for its exit code. This matters on Windows where
 * explorer.exe routinely returns 1 even when the file/folder opened fine.
 */
export function launchExternalCommand(
  command: LaunchCommand,
  { spawnImpl = spawn, detached = process.platform === 'win32' }: LaunchOptions = {}
): Promise<void> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl(command.command, command.args, {
        detached,
        stdio: 'ignore',
        windowsHide: true,
        ...(command.windowsVerbatimArguments
          ? { windowsVerbatimArguments: true }
          : {}),
      });
    } catch (err) {
      reject(err);
      return;
    }

    let settled = false;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      settle();
    };

    child.once('error', (err) => finish(() => reject(err)));
    if (detached) {
      child.once('spawn', () => {
        child.unref?.();
        finish(() => resolve());
      });
      return;
    }
    child.once('close', (code, signal) => {
      if (code === 0) {
        finish(() => resolve());
        return;
      }
      const err = Object.assign(
        new Error(signal ? `进程被信号 ${signal} 终止` : `命令退出码 ${code ?? 'unknown'}`),
        { code: 'EEXIT', exitCode: code, signal }
      );
      finish(() => reject(err));
    });
  });
}
