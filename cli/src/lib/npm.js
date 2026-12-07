import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CliError } from './errors.js';

function npmCandidates(env) {
  const candidates = [env.npm_execpath?.trim()].filter(Boolean);
  const dirs = new Set([path.dirname(process.execPath)]);
  const pathValue = env.PATH || env.Path || '';
  for (const dir of pathValue.split(path.delimiter)) {
    if (dir) dirs.add(dir);
  }

  for (const dir of dirs) {
    candidates.push(path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'));
    candidates.push(
      path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
    );
    // `npm` is often a symlink or wrapper (Homebrew/nvm); resolve it and use
    // the real npm-cli.js when possible.
    for (const executable of ['npm', 'npm.cmd']) {
      try {
        candidates.push(fs.realpathSync(path.join(dir, executable)));
      } catch {
        // not present in this PATH directory
      }
    }
  }
  return candidates;
}

function resolveNpmCli(env) {
  for (const candidate of npmCandidates(env)) {
    try {
      if (!candidate || !fs.statSync(candidate).isFile()) continue;
      const base = path.basename(candidate).toLowerCase();
      if (base.startsWith('npm') && /\.(?:c?js|mjs)$/i.test(base)) {
        return { command: process.execPath, args: [candidate], useShell: false };
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function resolveNpmInvocation(env = process.env) {
  const resolved = resolveNpmCli(env);
  if (resolved) return resolved;
  // Never fall back to cmd.exe/shell: args include temp paths derived from the
  // user's home directory, and shell parsing would allow injection on Windows.
  throw new CliError('找不到可执行的 npm CLI。', {
    hint: '请确认已安装 npm（Node.js 安装包自带），或设置 npm_execpath 后重试。',
  });
}

export function runNpm(
  args,
  {
    cwd,
    env = process.env,
    spawnImpl = spawn,
    timeoutMs = 180000,
  } = {}
) {
  return new Promise((resolve, reject) => {
    let invocation;
    try {
      invocation = resolveNpmInvocation(env);
    } catch (err) {
      reject(err);
      return;
    }
    const commandArgs = [...invocation.args, ...args];
    let child;
    try {
      child = spawnImpl(invocation.command, commandArgs, {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        windowsHide: true,
      });
    } catch (err) {
      reject(new CliError(`无法启动 npm：${err.message}`));
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    const timer = setTimeout(() => {
      child.kill?.();
      finish(reject, new CliError(`npm 命令超时：npm ${args.join(' ')}`));
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.once('error', (err) => {
      finish(reject, new CliError(`无法启动 npm：${err.message}`));
    });
    child.once('close', (code) => {
      finish(resolve, { code: code ?? 1, stdout, stderr });
    });
  });
}
