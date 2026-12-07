import net from 'node:net';

export function isPortAvailable(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen(port, host, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function findAvailablePort(
  startPort,
  {
    host = '127.0.0.1',
    maxAttempts = 20,
    probe = isPortAvailable,
  } = {}
) {
  for (let offset = 0; offset < maxAttempts; offset += 1) {
    const port = startPort + offset;
    if (port > 65535) break;
    if (await probe(port, host)) return port;
  }
  return null;
}