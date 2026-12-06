import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  buildPickerCommand,
  parsePickerOutput,
  pickDirectory,
  setDirectoryPickerForTests,
  type PickerDeps,
} from '../src/lib/kb/directory-picker';
import { POST as pickPost } from '../src/app/api/settings/kb/pick/route';

class FakeChild extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  killed = false;
  kill() {
    this.killed = true;
    return true;
  }
}

function fakeDeps(overrides: Partial<PickerDeps> = {}): PickerDeps {
  return {
    platform: 'darwin',
    commandExists: () => true,
    spawnImpl: (() => new FakeChild()) as never,
    ...overrides,
  };
}

function request(origin = 'http://localhost'): Request {
  return new Request('http://localhost/api/settings/kb/pick', {
    method: 'POST',
    headers: {
      ...(origin ? { origin } : {}),
      host: 'localhost',
    },
  });
}

test('picker commands are fixed per platform', () => {
  assert.equal(buildPickerCommand('darwin')?.command, 'osascript');
  const windowsCommand = buildPickerCommand('win32');
  assert.equal(windowsCommand?.command, 'powershell.exe');
  assert.ok(
    windowsCommand?.args.join(' ').includes('[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)')
  );
  assert.equal(buildPickerCommand('linux', () => false), null);
  const linuxZenity = buildPickerCommand('linux', (cmd) => cmd === 'zenity');
  assert.equal(linuxZenity?.kind, 'linux-zenity');
  const linuxKdialog = buildPickerCommand('linux', (cmd) => cmd === 'kdialog');
  assert.equal(linuxKdialog?.kind, 'linux-kdialog');
  assert.equal(buildPickerCommand('linux', () => false), null);
});

test('picker output parses success, cancellation and failure', () => {
  assert.deepEqual(parsePickerOutput('macos', '/tmp/example-kb\n', '', 0), {
    path: '/tmp/example-kb',
  });
  assert.deepEqual(
    parsePickerOutput('macos', '', 'execution error: User canceled. (-128)', 1),
    { cancelled: true }
  );
  assert.deepEqual(parsePickerOutput('windows', '', '', 0), { cancelled: true });
  assert.deepEqual(parsePickerOutput('windows', '\uFEFF/tmp/example-kb\r\n', '', 0), {
    path: '/tmp/example-kb',
  });
  assert.deepEqual(parsePickerOutput('windows', '', 'boom', 1), {
    error: 'picker_failed',
  });
  assert.deepEqual(parsePickerOutput('linux-zenity', '', 'warning', 1), {
    cancelled: true,
  });
  assert.deepEqual(parsePickerOutput('linux-zenity', '', 'boom', 2), {
    error: 'picker_failed',
  });
  assert.deepEqual(
    parsePickerOutput('macos', '  /tmp/example dir/"quoted"/知识库  \n', '', 0),
    { path: '/tmp/example dir/"quoted"/知识库' }
  );
});

test('pickDirectory resolves a path and handles timeout, unavailable and busy', async () => {
  setDirectoryPickerForTests(null);
  const child = new FakeChild();
  const deps = fakeDeps({ spawnImpl: (() => child) as never });
  const pending = pickDirectory(deps);
  const busy = await pickDirectory(deps);
  assert.deepEqual(busy, { error: 'picker_busy' });
  child.stdout.emit('data', Buffer.from('/tmp/example-kb\n'));
  child.emit('close', 0);
  assert.deepEqual(await pending, { path: '/tmp/example-kb' });

  const timeoutChild = new FakeChild();
  const timedOut = await pickDirectory(
    fakeDeps({ spawnImpl: (() => timeoutChild) as never, timeoutMs: 5 })
  );
  assert.deepEqual(timedOut, { error: 'picker_timeout' });
  assert.equal(timeoutChild.killed, true);

  const unavailable = await pickDirectory(
    fakeDeps({ platform: 'linux', commandExists: () => false })
  );
  assert.deepEqual(unavailable, { error: 'picker_unavailable' });

  const enoentChild = new FakeChild();
  const enoentPromise = pickDirectory(
    fakeDeps({ spawnImpl: (() => enoentChild) as never })
  );
  enoentChild.emit('error', Object.assign(new Error('missing'), { code: 'ENOENT' }));
  assert.deepEqual(await enoentPromise, { error: 'picker_unavailable' });

  assert.equal(
    buildPickerCommand('linux', (cmd) => cmd === 'kdialog')?.kind,
    'linux-kdialog'
  );
});

test('pick API enforces same-origin, cancellation, unavailable and busy', async () => {
  setDirectoryPickerForTests(null);
  const forbidden = await pickPost(request('http://evil.example'));
  assert.equal(forbidden.status, 403);
  const missingOrigin = await pickPost(request(''));
  assert.equal(missingOrigin.status, 403);

  setDirectoryPickerForTests(
    fakeDeps({
      commandExists: () => false,
      platform: 'linux',
    })
  );
  const unavailable = await pickPost(request());
  assert.equal(unavailable.status, 501);

  const cancelChild = new FakeChild();
  setDirectoryPickerForTests(
    fakeDeps({ spawnImpl: (() => cancelChild) as never })
  );
  const cancelPromise = pickPost(request());
  cancelChild.stderr.emit('data', Buffer.from('User canceled'));
  cancelChild.emit('close', 1);
  const cancelled = await cancelPromise;
  assert.equal(cancelled.status, 200);
  assert.deepEqual(await cancelled.json(), { cancelled: true });

  const busyChild = new FakeChild();
  setDirectoryPickerForTests(
    fakeDeps({ spawnImpl: (() => busyChild) as never })
  );
  const first = pickPost(request());
  const second = await pickPost(request());
  assert.equal(second.status, 423);
  busyChild.stdout.emit('data', Buffer.from('/tmp/example-kb\n'));
  busyChild.emit('close', 0);
  assert.equal((await first).status, 200);

  const timeoutChild = new FakeChild();
  setDirectoryPickerForTests(
    fakeDeps({ spawnImpl: (() => timeoutChild) as never, timeoutMs: 5 })
  );
  assert.equal((await pickPost(request())).status, 504);

  const failedChild = new FakeChild();
  setDirectoryPickerForTests(
    fakeDeps({ spawnImpl: (() => failedChild) as never })
  );
  const failedPromise = pickPost(request());
  failedChild.stderr.emit('data', Buffer.from('boom'));
  failedChild.emit('close', 2);
  assert.equal((await failedPromise).status, 500);

  setDirectoryPickerForTests(null);
});
