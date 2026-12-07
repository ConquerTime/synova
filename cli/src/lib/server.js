import net from 'node:net';
import { sleep } from './paths.js';

export function normalizeHost(raw) {
  const value = String(raw ?? '').trim();
  if (value.startsWith('[') && value.endsWith(']')) {
    return value.slice(1, -1);
  }
  return value;
}

export function connectHostFor(host) {
  if (host === '0.0.0.0') return '127.0.0.1';
  if (host === '::' || host === '[::]') return '::1';
  return host;
}

export function formatServerUrl(host, port) {
  return host.includes(':') && !host.startsWith('[')
    ? `http://[${host}]:${port}`
    : `http://${host}:${port}`;
}

export function probeServer(host, port, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: connectHostFor(host), port });
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

export async function waitForServer(
  { host, port, timeoutMs = 30000, pollMs = 250, isStopped = () => false },
  { probe = probeServer, delay = sleep } = {}
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (isStopped()) return false;
    if (await probe(host, port)) return true;
    if (isStopped()) return false;
    await delay(pollMs);
  }
  return false;
}
