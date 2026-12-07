import assert from 'node:assert/strict';
import type { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { launchExternalCommand } from '../src/lib/kb/external-launch';

class FakeChild extends EventEmitter {
  unrefCalled = false;

  unref() {
    this.unrefCalled = true;
  }
}

test('launchExternalCommand resolves on spawn and ignores a later exit code', async () => {
  let capturedOptions: unknown = null;
  const child = new FakeChild();
  const spawnImpl = (
    _command: string,
    _args: readonly string[],
    options: Record<string, unknown>
  ) => {
    capturedOptions = options;
    setImmediate(() => child.emit('spawn'));
    setImmediate(() => child.emit('exit', 1, null));
    return child;
  };

  await launchExternalCommand(
    { command: 'explorer.exe', args: ['C:\\kb\\a&calc&.md'] },
    { spawnImpl: spawnImpl as unknown as typeof spawn, detached: true }
  );

  assert.deepEqual(capturedOptions, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  assert.equal(child.unrefCalled, true);
});

test('launchExternalCommand forwards windowsVerbatimArguments', async () => {
  let capturedOptions: unknown = null;
  const child = new FakeChild();
  const spawnImpl = (
    _command: string,
    _args: readonly string[],
    options: Record<string, unknown>
  ) => {
    capturedOptions = options;
    setImmediate(() => child.emit('spawn'));
    return child;
  };

  await launchExternalCommand(
    {
      command: 'explorer.exe',
      args: ['/select,"C:\\kb\\my notes\\a.md"'],
      windowsVerbatimArguments: true,
    },
    { spawnImpl: spawnImpl as unknown as typeof spawn, detached: true }
  );

  assert.deepEqual(capturedOptions, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: true,
  });
});

test('non-detached launches surface a non-zero exit code', async () => {
  const makeFake = (code: number) => {
    const child = new FakeChild();
    const spawnImpl = () => {
      setImmediate(() => child.emit('spawn'));
      setImmediate(() => child.emit('close', code, null));
      return child;
    };
    return spawnImpl as unknown as typeof spawn;
  };

  await launchExternalCommand(
    { command: 'open', args: ['-a', 'Missing'] },
    { spawnImpl: makeFake(0), detached: false }
  );
  await assert.rejects(
    launchExternalCommand(
      { command: 'open', args: ['-a', 'Missing'] },
      { spawnImpl: makeFake(1), detached: false }
    ),
    (err) => (err as NodeJS.ErrnoException).code === 'EEXIT'
  );
});

test('launchExternalCommand rejects when the process cannot start', async () => {
  const child = new FakeChild();
  const spawnImpl = () => {
    setImmediate(() => child.emit('error', Object.assign(new Error('not found'), { code: 'ENOENT' })));
    return child;
  };

  await assert.rejects(
    launchExternalCommand(
      { command: 'missing.exe', args: [] },
      { spawnImpl: spawnImpl as unknown as typeof spawn }
    ),
    (err) => (err as NodeJS.ErrnoException).code === 'ENOENT'
  );
});

test('launchExternalCommand rejects synchronous spawn failures', async () => {
  await assert.rejects(
    launchExternalCommand(
      { command: 'missing.exe', args: [] },
      {
        spawnImpl: (() => {
          throw new Error('spawn failed');
        }) as unknown as typeof spawn,
      }
    ),
    /spawn failed/
  );
});

test(
  'Windows explorer file/reveal launches accept a&calc filenames',
  { skip: process.platform !== 'win32' ? 'Windows-only integration check' : false },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-win-open-'));
    const file = path.join(dir, 'a&calc note.md');
    fs.writeFileSync(file, '# test\n');
    try {
      await launchExternalCommand({ command: 'explorer.exe', args: [file] });
      await launchExternalCommand({
        command: 'explorer.exe',
        args: [`/select,"${file}"`],
        windowsVerbatimArguments: true,
      });
    } finally {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // Explorer may still hold the file briefly; the temp dir is harmless.
      }
    }
  }
);
