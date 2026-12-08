import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { GET } from '../src/app/api/kb-asset/route';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

function requestFor(rawPath: string): NextRequest {
  return new NextRequest(`http://localhost/api/kb-asset?path=${encodeURIComponent(rawPath)}`);
}

/**
 * 直接拼 query，保留原样百分号编码：路由只应解码一次，
 * 这类用例覆盖的就是“编码形态与解码后字符串”之间的差异。
 */
function requestWithRawPath(rawQueryValue: string): NextRequest {
  return new NextRequest(`http://localhost/api/kb-asset?path=${rawQueryValue}`);
}

async function withTempKb(run: (kbRoot: string) => Promise<void>): Promise<void> {
  const kbRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-asset-'));
  const previous = process.env.KB_ROOT;
  process.env.KB_ROOT = kbRoot;
  try {
    await run(kbRoot);
  } finally {
    if (previous === undefined) delete process.env.KB_ROOT;
    else process.env.KB_ROOT = previous;
    fs.rmSync(kbRoot, { recursive: true, force: true });
  }
}

test('/api/kb-asset 对越层、越界与非图片路径返回 403', async () => {
  const rejected = [
    '',
    '../outside.png',
    'studio/a.png',
    'docs/a.png',
    'wiki/note.md',
    'wiki/../wiki/a.png',
    'wiki\\a.png',
    '/etc/passwd.png',
  ];
  for (const rel of rejected) {
    const res = await GET(requestFor(rel));
    assert.equal(res.status, 403, rel);
  }
});

test('/api/kb-asset 对原样编码的越界与非法路径返回 403', async () => {
  // 直接放进 query，避免 encodeURIComponent 把 %2F / %00 / %5C 再编码一层，
  // 确保路由拿到的是攻击者真实发送的编码形态。
  const rejected = ['wiki%2F..%2F..%2Fx.png', 'wiki%2Fa%00.png', 'wiki%5Ca.png'];
  for (const query of rejected) {
    const res = await GET(requestWithRawPath(query));
    assert.equal(res.status, 403, query);
  }
});

test('/api/kb-asset 提供库内图片，并带 image/png 与 nosniff', async () => {
  await withTempKb(async (kbRoot) => {
    fs.mkdirSync(path.join(kbRoot, 'wiki'), { recursive: true });
    fs.writeFileSync(path.join(kbRoot, 'wiki', 'a.png'), PNG_BYTES);

    const res = await GET(requestFor('wiki/a.png'));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });
});

test('/api/kb-asset 对指向库外的 symlink 返回 404', async (t) => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'synova-asset-outside-'));
  try {
    const target = path.join(outside, 'outside.png');
    fs.writeFileSync(target, PNG_BYTES);
    await withTempKb(async (kbRoot) => {
      fs.mkdirSync(path.join(kbRoot, 'wiki'), { recursive: true });
      try {
        fs.symlinkSync(target, path.join(kbRoot, 'wiki', 'escape.png'));
      } catch {
        t.skip('当前平台不允许创建 symlink');
        return;
      }
      const res = await GET(requestFor('wiki/escape.png'));
      assert.equal(res.status, 404);
    });
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('/api/kb-asset 不对 query 二次解码：二次编码的越界路径按缺失文件返回 404', async () => {
  await withTempKb(async () => {
    // 一次解码后得到 wiki/..%2F..%2Fx.png：策略看到的是字面段而不是 `..`，
    // guard 也不会把 %2F 再解码成 `/`，最终按“文件不存在”返回 404。
    const res = await GET(requestWithRawPath('wiki/..%252F..%252Fx.png'));
    assert.equal(res.status, 404);
  });
});
