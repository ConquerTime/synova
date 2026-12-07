import { spawn } from 'node:child_process';

export function buildBrowserOpenCommand(platform, url) {
  if (platform === 'darwin') {
    return { command: 'open', args: [url] };
  }
  if (platform === 'win32') {
    return { command: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] };
  }
  return { command: 'xdg-open', args: [url] };
}

export function openBrowser(
  url,
  { platform = process.platform, spawnImpl = spawn, onError = () => {} } = {}
) {
  const { command, args } = buildBrowserOpenCommand(platform, url);
  try {
    const child = spawnImpl(command, args, { detached: true, stdio: 'ignore' });
    child.on?.('error', (err) => onError(err));
    child.unref?.();
    return true;
  } catch (err) {
    onError(err);
    return false;
  }
}