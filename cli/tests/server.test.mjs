import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import { findAvailablePort, isPortAvailable } from '../src/lib/ports.js';
import {
  connectHostFor,
  formatServerUrl,
  normalizeHost,
  waitForServer,
} from '../src/lib/server.js';
import { buildBrowserOpenCommand, openBrowser } from '../src/lib/browser.js';

test('findAvailablePort walks forward until a probe succeeds', async () => {
  const seen = [];
  const port = await findAvailablePort(3210, {
    probe: async (candidate) => {
      seen.push(candidate);
      return candidate === 3212;
    },
  });
  assert.equal(port, 3212);
  assert.deepEqual(seen, [3210, 3211, 3212]);

  const none = await findAvailablePort(3210, {
    maxAttempts: 2,
    probe: async () => false,
  });
  assert.equal(none, null);
});

test('isPortAvailable reflects a real occupied port', async (t) => {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  assert.equal(await isPortAvailable(port, '127.0.0.1'), false);
  const free = await findAvailablePort(port, { maxAttempts: 1 });
  assert.equal(free, null);
});

test('waitForServer polls until ready, and stops when the child exits', async () => {
  let calls = 0;
  const ready = await waitForServer(
    { host: '127.0.0.1', port: 3210, timeoutMs: 1000, pollMs: 1 },
    {
      probe: async () => {
        calls += 1;
        return calls === 3;
      },
      delay: async () => {},
    }
  );
  assert.equal(ready, true);
  assert.equal(calls, 3);

  const stopped = await waitForServer(
    {
      host: '127.0.0.1',
      port: 3210,
      timeoutMs: 1000,
      pollMs: 1,
      isStopped: () => true,
    },
    { probe: async () => false, delay: async () => {} }
  );
  assert.equal(stopped, false);
});

test('server URL and probe host handle wildcard/IPv6 hosts', () => {
  assert.equal(normalizeHost(' [::1] '), '::1');
  assert.equal(normalizeHost('127.0.0.1'), '127.0.0.1');
  assert.equal(connectHostFor('0.0.0.0'), '127.0.0.1');
  assert.equal(connectHostFor('::'), '::1');
  assert.equal(formatServerUrl('127.0.0.1', 3210), 'http://127.0.0.1:3210');
  assert.equal(formatServerUrl('::1', 3210), 'http://[::1]:3210');
  assert.equal(formatServerUrl('[::1]', 3210), 'http://[::1]:3210');
});

test('browser commands are platform-native and failures degrade', () => {
  assert.deepEqual(buildBrowserOpenCommand('darwin', 'http://x'), {
    command: 'open',
    args: ['http://x'],
  });
  assert.deepEqual(buildBrowserOpenCommand('win32', 'http://x'), {
    command: 'rundll32.exe',
    args: ['url.dll,FileProtocolHandler', 'http://x'],
  });
  assert.deepEqual(buildBrowserOpenCommand('linux', 'http://x'), {
    command: 'xdg-open',
    args: ['http://x'],
  });

  let reported = null;
  const ok = openBrowser('http://x', {
    platform: 'linux',
    spawnImpl: () => ({
      on: () => {},
      unref: () => {},
    }),
    onError: (err) => {
      reported = err;
    },
  });
  assert.equal(ok, true);
  assert.equal(reported, null);
});
