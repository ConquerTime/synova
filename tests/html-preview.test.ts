import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createHtmlPreviewGetHandler } from '../src/lib/kb/html-preview';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { MAX_HTML_BYTES } from '../src/lib/kb/parser';

function writeText(root: string, relPath: string, content: string): void {
  const absPath = path.join(root, ...relPath.split('/'));
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}

function makeHtml(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8" /><title>${title}</title></head><body><p>${body}</p></body></html>`;
}

function makeRequest(segments: string[]): [
  Request,
  { params: Promise<{ path: string[] }> },
] {
  return [
    new Request(`http://localhost/api/html/${segments.join('/')}`),
    { params: Promise.resolve({ path: segments }) },
  ];
}

interface HtmlPreviewFixture {
  root: string;
  outsideDir: string;
  manager: KbIndexManager;
  handler: ReturnType<typeof createHtmlPreviewGetHandler>;
}

function setupFixture(): HtmlPreviewFixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-html-preview-'));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-html-outside-'));

  writeText(
    root,
    'sources/docs/sample.html',
    makeHtml('沙箱预览样本', '预览正文')
  );
  writeText(
    root,
    'sources/docs/legacy.htm',
    makeHtml('Legacy 预览', 'legacy 正文')
  );
  writeText(root, 'sources/docs/not-html.md', '# 不是 HTML');
  writeText(root, 'wiki/bad.html', makeHtml('Wiki HTML', '不能预览'));
  writeText(
    root,
    'sources/docs/big.html',
    `<html><body>${'x'.repeat(MAX_HTML_BYTES)}</body></html>`
  );
  writeText(outsideDir, 'outside.html', makeHtml('外部文件', '不应被读取'));
  fs.symlinkSync(
    path.join(outsideDir, 'outside.html'),
    path.join(root, 'sources/docs/link.html')
  );

  const originalWarn = console.warn;
  console.warn = () => {};
  let manager: KbIndexManager;
  try {
    manager = new KbIndexManager(root, { watchEnabled: false });
  } finally {
    console.warn = originalWarn;
  }

  // Written after the index snapshot so the preview route sees an on-disk file
  // that is not part of the corpus.
  writeText(root, 'sources/docs/unindexed.html', makeHtml('未索引', '后写入'));

  return {
    root,
    outsideDir,
    manager,
    handler: createHtmlPreviewGetHandler({ getIndexManager: () => manager }),
  };
}

function cleanupFixture(fixture: HtmlPreviewFixture): void {
  fixture.manager.close();
  fs.rmSync(fixture.root, { recursive: true, force: true });
  fs.rmSync(fixture.outsideDir, { recursive: true, force: true });
}

test('GET HTML preview serves indexed sources HTML with sandbox CSP headers', async () => {
  const fixture = setupFixture();
  try {
    const [req, ctx] = makeRequest(['sources', 'docs', 'sample.html']);
    const res = await fixture.handler(req, ctx);

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');

    const csp = res.headers.get('content-security-policy') ?? '';
    assert.ok(csp.includes('sandbox allow-scripts'));
    assert.ok(!csp.includes('allow-same-origin'));
    assert.ok(csp.includes("connect-src 'none'"));
    assert.ok(csp.includes("form-action 'none'"));
    assert.ok(csp.includes("default-src 'none'"));

    const body = await res.text();
    assert.ok(body.includes('沙箱预览样本'));
  } finally {
    cleanupFixture(fixture);
  }
});

test('GET HTML preview supports .htm files', async () => {
  const fixture = setupFixture();
  try {
    const [req, ctx] = makeRequest(['sources', 'docs', 'legacy.htm']);
    const res = await fixture.handler(req, ctx);
    assert.equal(res.status, 200);
    assert.ok((await res.text()).includes('Legacy 预览'));
  } finally {
    cleanupFixture(fixture);
  }
});

test('GET HTML preview rejects traversal, non-sources, non-HTML, unindexed, and oversized files', async () => {
  const fixture = setupFixture();
  try {
    const cases: Array<{ segments: string[]; status: number }> = [
      { segments: ['sources', 'docs', '..', '..', 'etc', 'passwd'], status: 403 },
      { segments: ['sources', 'docs', '%2e%2e', 'wiki', 'bad.html'], status: 403 },
      { segments: ['sources', 'docs', '%2e%2e%2f', 'x.html'], status: 403 },
      { segments: ['wiki', 'bad.html'], status: 404 },
      { segments: ['sources', 'docs', 'not-html.md'], status: 404 },
      { segments: ['sources', 'docs', 'unindexed.html'], status: 404 },
      { segments: ['sources', 'docs', 'missing.html'], status: 404 },
      { segments: ['sources', 'docs', 'link.html'], status: 404 },
      { segments: ['sources', 'docs', 'big.html'], status: 413 },
    ];

    for (const item of cases) {
      const [req, ctx] = makeRequest(item.segments);
      const res = await fixture.handler(req, ctx);
      const body = await res.text();
      assert.equal(
        res.status,
        item.status,
        `${item.segments.join('/')} should return ${item.status}, got ${res.status}`
      );
      assert.ok(
        !body.includes(fixture.root),
        'error responses must not leak the KB root path'
      );
    }
  } finally {
    cleanupFixture(fixture);
  }
});