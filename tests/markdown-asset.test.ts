import assert from 'node:assert/strict';
import test from 'node:test';
import {
  markdownImageSrc,
  resolveMarkdownImageRelPath,
} from '../src/lib/kb/markdown-asset';

const FROM =
  'sources/courses-books/bili-agent/agent-eval-practice/03-scheme-design.md';

test('相对图片解析到所在笔记目录', () => {
  assert.equal(
    resolveMarkdownImageRelPath(FROM, 'images/fig05-rule-llm-routing.jpg'),
    'sources/courses-books/bili-agent/agent-eval-practice/images/fig05-rule-llm-routing.jpg'
  );
});

test('阅读器把本地图片改写到只读接口', () => {
  assert.equal(
    markdownImageSrc(FROM, 'images/fig05-rule-llm-routing.jpg'),
    '/api/kb-asset?path=sources%2Fcourses-books%2Fbili-agent%2Fagent-eval-practice%2Fimages%2Ffig05-rule-llm-routing.jpg'
  );
});

test('外链、data URI 和非图片保持原样', () => {
  assert.equal(resolveMarkdownImageRelPath(FROM, 'https://example.com/a.jpg'), null);
  assert.equal(markdownImageSrc(FROM, 'https://example.com/a.jpg'), 'https://example.com/a.jpg');
  assert.equal(markdownImageSrc(FROM, 'data:image/png;base64,aaaa'), 'data:image/png;base64,aaaa');
  assert.equal(resolveMarkdownImageRelPath(FROM, '../index.md'), null);
});

test('拒绝逃出四层目录', () => {
  assert.equal(resolveMarkdownImageRelPath(FROM, '../../../../../../etc/passwd.jpg'), null);
  assert.equal(
    resolveMarkdownImageRelPath('sources/a.md', '/wiki/ok.png'),
    'wiki/ok.png'
  );
});
