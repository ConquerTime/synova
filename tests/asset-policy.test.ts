import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAssetContentType } from '../src/lib/kb/asset-policy';

test('四层内的图片按扩展名返回 MIME（大小写不敏感）', () => {
  assert.equal(resolveAssetContentType('wiki/a.png'), 'image/png');
  assert.equal(resolveAssetContentType('sources/course/img/fig.JPG'), 'image/jpeg');
  assert.equal(resolveAssetContentType('self/nested/pic.jpeg'), 'image/jpeg');
  assert.equal(resolveAssetContentType('spaces/interview/cover.gif'), 'image/gif');
  assert.equal(resolveAssetContentType('wiki/agent/diagram.WEBP'), 'image/webp');
});

test('非图片扩展名、无扩展名与四层之外一律拒绝', () => {
  assert.equal(resolveAssetContentType('wiki/a.txt'), null);
  assert.equal(resolveAssetContentType('wiki/a'), null);
  assert.equal(resolveAssetContentType('wiki/a.png?cache=1'), null);
  assert.equal(resolveAssetContentType('studio/a.png'), null);
  assert.equal(resolveAssetContentType('docs/a.png'), null);
  assert.equal(resolveAssetContentType('/wiki/a.png'), null);
  assert.equal(resolveAssetContentType('C:/kb/wiki/a.png'), null);
});

test('越界与非法段拒绝：空段、`.`、`..`、反斜杠、NUL', () => {
  const rejected = [
    '',
    'wiki/a.png/',
    'wiki//a.png',
    'wiki/./a.png',
    'wiki/../wiki/a.png',
    '../wiki/a.png',
    'wiki\\a.png',
    'wiki/a\0.png',
    '/wiki/a.png',
  ];
  for (const rel of rejected) {
    assert.equal(resolveAssetContentType(rel), null, rel);
  }
});

test('文件名内部含 `..` 不算越界，按合法图片放行', () => {
  assert.equal(resolveAssetContentType('wiki/a..b.png'), 'image/png');
});

test('dotfile 视为普通文件：`.png` 与 `..png` 按图片放行，不做隐藏文件特判', () => {
  // 保守语义：策略只拒绝路径段恰为 `.` / `..`，不额外识别以点开头的文件名。
  assert.equal(resolveAssetContentType('wiki/.png'), 'image/png');
  assert.equal(resolveAssetContentType('wiki/..png'), 'image/png');
});
