import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLocalOpenCommand,
  buildWorkspaceOpenCommand,
} from '../src/lib/kb/platform-open';
import { buildLocalOpenUri } from '../src/lib/kb/ui-meta';

test('buildLocalOpenCommand uses platform-native commands', () => {
  assert.deepEqual(buildLocalOpenCommand('darwin', 'file', '/kb/note.md'), {
    command: 'open',
    args: ['/kb/note.md'],
  });
  assert.deepEqual(buildLocalOpenCommand('darwin', 'cursor', '/kb/note.md'), {
    command: 'open',
    args: ['-a', 'Cursor', '/kb/note.md'],
  });
  assert.deepEqual(
    buildLocalOpenCommand('darwin', 'file', '/kb/note.md', { reveal: true }),
    { command: 'open', args: ['-R', '/kb/note.md'] }
  );

  assert.deepEqual(buildLocalOpenCommand('win32', 'file', 'C:\\kb\\note.md'), {
    command: 'explorer.exe',
    args: ['C:\\kb\\note.md'],
  });
  assert.deepEqual(
    buildLocalOpenCommand('win32', 'file', 'C:\\kb\\note.md', { reveal: true }),
    {
      command: 'explorer.exe',
      args: ['/select,"C:\\kb\\note.md"'],
      windowsVerbatimArguments: true,
    }
  );
  const winEditor = buildLocalOpenCommand('win32', 'vscode', 'C:\\kb\\note.md');
  assert.deepEqual(winEditor, {
    command: 'rundll32.exe',
    args: ['url.dll,FileProtocolHandler', 'vscode://file/C:/kb/note.md'],
  });
  assert.notEqual(winEditor.command, 'cmd.exe');

  assert.deepEqual(buildLocalOpenCommand('linux', 'file', '/kb/note.md'), {
    command: 'xdg-open',
    args: ['/kb/note.md'],
  });
  assert.deepEqual(buildLocalOpenCommand('linux', 'orca', '/kb/note.md'), {
    command: 'orca',
    args: ['/kb/note.md'],
  });
});

test('buildWorkspaceOpenCommand maps finder and editors per platform', () => {
  assert.deepEqual(buildWorkspaceOpenCommand('darwin', 'finder', '/ws'), {
    command: 'open',
    args: ['/ws'],
  });
  assert.deepEqual(buildWorkspaceOpenCommand('win32', 'finder', 'C:\\ws'), {
    command: 'explorer.exe',
    args: ['C:\\ws'],
  });
  assert.deepEqual(buildWorkspaceOpenCommand('linux', 'vscode', '/ws'), {
    command: 'code',
    args: ['/ws'],
  });
});

test('Windows editor commands encode cmd metacharacters and never use a shell', () => {
  const evilPath = 'C:\\kb\\a&calc&.md';
  for (const mode of ['cursor', 'vscode', 'orca'] as const) {
    const command = buildLocalOpenCommand('win32', mode, evilPath);
    assert.equal(command.command, 'rundll32.exe');
    assert.equal(command.args[0], 'url.dll,FileProtocolHandler');
    assert.match(command.args[1], /^[a-z]+:\/\/file\//);
    assert.equal(command.args[1].includes('&'), false);
    assert.equal(command.args.some((arg) => arg === 'cmd.exe' || arg === '/c'), false);
  }

  const winFile = buildLocalOpenCommand('win32', 'file', evilPath);
  assert.equal(winFile.command, 'explorer.exe');
  assert.deepEqual(winFile.args, [evilPath]);
  const winReveal = buildLocalOpenCommand('win32', 'file', evilPath, { reveal: true });
  assert.equal(winReveal.command, 'explorer.exe');
  assert.deepEqual(winReveal.args, [`/select,"${evilPath}"`]);
  assert.equal(winReveal.windowsVerbatimArguments, true);

  const studio = buildWorkspaceOpenCommand('win32', 'cursor', 'C:\\ws\\a&calc');
  assert.equal(studio.command, 'rundll32.exe');
  assert.equal(studio.args[1], 'cursor://file/C:/ws/a%26calc');
  assert.equal(studio.args.some((arg) => arg.includes('&')), false);
});

test('Windows reveal quotes only the path and passes args verbatim', () => {
  const target = 'C:\\kb\\my notes\\a&calc&.md';
  const command = buildLocalOpenCommand('win32', 'file', target, { reveal: true });
  assert.equal(command.command, 'explorer.exe');
  assert.equal(command.args.length, 1);
  assert.equal(command.args[0], `/select,"${target}"`);
  assert.equal(command.windowsVerbatimArguments, true);
});

test('buildLocalOpenUri handles Windows drive letters, spaces, and file URIs', () => {
  assert.equal(
    buildLocalOpenUri('file', 'C:\\kb\\my note.md'),
    'file:///C:/kb/my%20note.md'
  );
  assert.equal(
    buildLocalOpenUri('cursor', 'C:\\kb\\my note.md'),
    'cursor://file/C:/kb/my%20note.md'
  );
  assert.equal(
    buildLocalOpenUri('vscode', 'file:///C:/kb/my%20note.md'),
    'vscode://file/C:/kb/my%20note.md'
  );
  assert.equal(
    buildLocalOpenUri('file', '/kb/hash#tag?.md'),
    'file:///kb/hash%23tag%3F.md'
  );
});
