import assert from 'node:assert/strict';
import test from 'node:test';
import { isSafeAbsoluteConfigRoot } from '../src/lib/studio/workspace-bridge';

test('workspace config root validation is platform-correct', () => {
  assert.equal(isSafeAbsoluteConfigRoot('/workspace/demo', 'linux'), true);
  assert.equal(isSafeAbsoluteConfigRoot('/workspace/../etc', 'linux'), false);
  assert.equal(isSafeAbsoluteConfigRoot('/workspace\\demo', 'linux'), false);
  assert.equal(isSafeAbsoluteConfigRoot('relative/path', 'linux'), false);
  assert.equal(isSafeAbsoluteConfigRoot('', 'linux'), false);

  assert.equal(isSafeAbsoluteConfigRoot('C:\\workspace\\demo', 'win32'), true);
  assert.equal(isSafeAbsoluteConfigRoot('C:\\workspace\\..\\etc', 'win32'), false);
  assert.equal(isSafeAbsoluteConfigRoot('C:\\workspace\\.\\demo', 'win32'), false);
  assert.equal(isSafeAbsoluteConfigRoot('relative\\path', 'win32'), false);
  assert.equal(isSafeAbsoluteConfigRoot('C:relative', 'win32'), false);
});