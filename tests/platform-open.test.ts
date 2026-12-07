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
    { command: 'explorer.exe', args: ['/select,', 'C:\\kb\\note.md'] }
  );
  assert.deepEqual(buildLocalOpenCommand('win32', 'vscode', 'C:\\kb\\note.md'), {
    command: 'cmd.exe',
    args: ['/d', '/s', '/c', 'code', 'C:\\kb\\note.md'],
  });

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