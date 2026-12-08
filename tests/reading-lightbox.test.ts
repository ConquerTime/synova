import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_LIGHTBOX_ZOOM,
  MIN_LIGHTBOX_ZOOM,
  classifyLightboxLink,
  handleLightboxDoubleClick,
  openLightbox,
  panLightbox,
  resetLightboxView,
  resolveLightboxEscape,
  setLightboxZoom,
  zoomLightbox,
} from '../src/lib/kb/reading-lightbox';

const FROM = 'wiki/agent/reading.md';
const EXISTING = new Set(['wiki/agent/next', 'wiki/agent/index']);

test('图片载荷带上解析后的地址与 caption', () => {
  const session = openLightbox(
    {
      kind: 'image',
      src: '/api/kb-asset?path=wiki%2Fagent%2Fpic.png',
      alt: ' 架构图 ',
      title: '标题',
    },
    { currentRelPath: FROM, existingDocIds: EXISTING }
  );
  assert.ok(session);
  assert.equal(session.source.kind, 'image');
  assert.equal(session.source.src, '/api/kb-asset?path=wiki%2Fagent%2Fpic.png');
  assert.equal(session.caption, '架构图');
  assert.equal(session.zoom, MIN_LIGHTBOX_ZOOM);
  assert.deepEqual(session.pan, { x: 0, y: 0 });
  assert.equal(session.link, null);
});

test('Mermaid 载荷默认没有 caption', () => {
  const session = openLightbox(
    { kind: 'mermaid', svg: '<svg>draw</svg>' },
    { currentRelPath: FROM, existingDocIds: EXISTING }
  );
  assert.ok(session);
  assert.equal(session.source.kind, 'mermaid');
  assert.equal(session.source.svg, '<svg>draw</svg>');
  assert.equal(session.caption, null);
});

test('Mermaid 只有在显式提供 alt 时才显示 caption', () => {
  const session = openLightbox(
    { kind: 'mermaid', svg: '<svg />', alt: ' 流程图 ' },
    { currentRelPath: FROM, existingDocIds: EXISTING }
  );
  assert.ok(session);
  assert.equal(session.caption, '流程图');
});

test('caption 优先 alt，其次 title，全空时不显示', () => {
  const ctx = { currentRelPath: FROM, existingDocIds: EXISTING };
  const fromTitle = openLightbox(
    { kind: 'image', src: 'x.png', alt: '   ', title: ' 标题 ' },
    ctx
  );
  assert.equal(fromTitle?.caption, '标题');
  const blank = openLightbox(
    { kind: 'image', src: 'x.png', alt: '  ', title: '\n' },
    ctx
  );
  assert.equal(blank?.caption, null);
});

test('链接分类：外链、站内文档与不提供', () => {
  const ctx = { currentRelPath: FROM, existingDocIds: EXISTING };
  assert.deepEqual(classifyLightboxLink('https://example.com/a', FROM, EXISTING), {
    kind: 'external',
    href: 'https://example.com/a',
  });
  assert.deepEqual(classifyLightboxLink('http://example.com/b', FROM, EXISTING), {
    kind: 'external',
    href: 'http://example.com/b',
  });
  assert.deepEqual(classifyLightboxLink('./next.md', FROM, EXISTING), {
    kind: 'internal',
    docId: 'wiki/agent/next',
  });
  assert.equal(classifyLightboxLink('../missing.md', FROM, EXISTING), null);
  assert.equal(classifyLightboxLink('#anchor', FROM, EXISTING), null);
  assert.equal(classifyLightboxLink('mailto:a@b.c', FROM, EXISTING), null);
  assert.equal(classifyLightboxLink('ftp://example.com/x', FROM, EXISTING), null);
  assert.equal(classifyLightboxLink('', FROM, EXISTING), null);
  assert.equal(classifyLightboxLink(null, FROM, EXISTING), null);
  assert.equal(classifyLightboxLink(undefined, FROM, EXISTING), null);

  const linked = openLightbox(
    { kind: 'image', src: 'x.png', linkHref: 'https://example.com/a' },
    ctx
  );
  assert.deepEqual(linked?.link, { kind: 'external', href: 'https://example.com/a' });
});

test('缩放夹紧在 1 到 4，按钮、滚轮与捏合共用同一路径', () => {
  const base = openLightbox({ kind: 'image', src: 'x.png' }, {
    currentRelPath: FROM,
    existingDocIds: EXISTING,
  });
  assert.ok(base);
  assert.equal(MAX_LIGHTBOX_ZOOM, 4);
  assert.equal(MIN_LIGHTBOX_ZOOM, 1);

  assert.equal(zoomLightbox(base, 0.5).zoom, 1.5);
  assert.equal(zoomLightbox(base, 99).zoom, 4);
  assert.equal(zoomLightbox(base, -99).zoom, 1);
  assert.equal(setLightboxZoom(base, 2.5).zoom, 2.5);
  // 捏合以起始倍率乘以比例传入，同样夹紧。
  assert.equal(setLightboxZoom(base, 2 * 10).zoom, 4);
  assert.equal(setLightboxZoom(base, 2 * 0.1).zoom, 1);
  assert.equal(setLightboxZoom(base, 0).zoom, 1);
  assert.equal(setLightboxZoom(base, Number.NaN).zoom, 1);
});

test('重置与双击回到贴合尺寸并清空平移', () => {
  const base = openLightbox({ kind: 'image', src: 'x.png' }, {
    currentRelPath: FROM,
    existingDocIds: EXISTING,
  });
  assert.ok(base);
  const moved = panLightbox(setLightboxZoom(base, 2), 30, -20);
  assert.equal(moved.zoom, 2);
  assert.deepEqual(moved.pan, { x: 30, y: -20 });

  const reset = resetLightboxView(moved);
  assert.equal(reset.zoom, 1);
  assert.deepEqual(reset.pan, { x: 0, y: 0 });

  const doubleClicked = handleLightboxDoubleClick(moved);
  assert.equal(doubleClicked.zoom, 1);
  assert.deepEqual(doubleClicked.pan, { x: 0, y: 0 });
});

test('平移只改 offset，不改缩放', () => {
  const base = openLightbox({ kind: 'image', src: 'x.png' }, {
    currentRelPath: FROM,
    existingDocIds: EXISTING,
  });
  assert.ok(base);
  const panned = panLightbox(panLightbox(base, 10, 5), -4, 3);
  assert.equal(panned.zoom, 1);
  assert.deepEqual(panned.pan, { x: 6, y: 8 });
});

test('Esc 优先关闭已打开的会话，未打开时交给全屏', () => {
  const base = openLightbox({ kind: 'image', src: 'x.png' }, {
    currentRelPath: FROM,
    existingDocIds: EXISTING,
  });
  assert.ok(base);
  assert.equal(resolveLightboxEscape(base), 'close-lightbox');
  assert.equal(resolveLightboxEscape(null), 'pass-through');
});

test('渲染中或失败兜底的 Mermaid 不能打开', () => {
  const ctx = { currentRelPath: FROM, existingDocIds: EXISTING };
  assert.equal(openLightbox({ kind: 'mermaid', svg: '' }, ctx), null);
  assert.equal(openLightbox({ kind: 'mermaid', svg: '   ' }, ctx), null);
  assert.equal(openLightbox({ kind: 'image', src: '  ' }, ctx), null);
});