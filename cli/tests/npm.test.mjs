import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { resolveNpmInvocation } from '../src/lib/npm.js';
import { makeTempDir } from './helpers.mjs';

test('resolveNpmInvocation prefers npm_execpath without using a shell', () => {
  const dir = makeTempDir('synova-npm-');
  const npmCli = path.join(dir, 'npm-cli.js');
  fs.writeFileSync(npmCli, '// fake npm cli\n');
  try {
    const invocation = resolveNpmInvocation({ npm_execpath: npmCli, PATH: '' });
    assert.deepEqual(invocation, {
      command: process.execPath,
      args: [npmCli],
      useShell: false,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveNpmInvocation never falls back to a shell command', () => {
  const dir = makeTempDir('synova-npm-missing-');
  try {
    const invocation = resolveNpmInvocation({
      npm_execpath: path.join(dir, 'nope.js'),
      PATH: '',
    });
    assert.equal(invocation.useShell, false);
    assert.equal(invocation.command, process.execPath);
    assert.notEqual(invocation.command, 'npm.cmd');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
