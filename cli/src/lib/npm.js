import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CliError } from './errors.js';

function resolveNpmCli(env) {
  const candidates = [
    env.npm_execpath?.trim(),
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(
      path.dirname(process.execPath),
      '..',
      'lib',
      'node_modules',
      'npm',
      'bin',
      'npm-cli.js'
    ),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (!fs.statSync(candidate).isFile()) continue;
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
  if (process.platform === 'win32') {
    return { command: 'npm.cmd', args: [], useShell: true };
  }
  return { command: 'npm', args: [], useShell: false };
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
  const invocation = resolveNpmInvocation(env);
  const commandArgs = [...invocation.args, ...args];
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl(invocation.command, commandArgs, {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: invocation.useShell,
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