import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeFloatingOutlineBottomOffset,
  computeOutlineRelativeTop,
  computeOutlineScrollTarget,
  computeOutlineThreshold,
  DOC_OUTLINE_NARROW_MEDIA_QUERY,
  DOC_OUTLINE_STORAGE_KEY,
  findActiveOutlineId,
  FLOATING_OUTLINE_DEFAULT_FOOTER_HEIGHT,
  FLOATING_OUTLINE_EDGE_GAP,
  isOutlinePanelVisible,
  resolveDocEscapeAction,
  resolveOutlinePresentation,
  shouldAutoCloseFloatingOutline,
  toOutlineItems,
} from '../src/lib/kb/doc-outline';

test('toOutlineItems keeps only navigable H2/H3 with ids', () => {
  const items = toOutlineItems([
    { id: 'title', text: '文档标题', level: 1 },
    { id: '背景', text: ' 背景 ', level: 2 },
    { id: '', text: '无 id', level: 2 },
    { id: '空标题', text: '   ', level: 2 },
    { id: '小节', text: '小节', level: 3 },
    { id: '更深', text: '更深', level: 4 },
  ]);

  assert.deepEqual(items, [
    { id: '背景', text: '背景', level: 2 },
    { id: '小节', text: '小节', level: 3 },
  ]);
});

test('toOutlineItems skips the auto-related section', () => {
  const items = toOutlineItems([
    { id: '正文', text: '正文', level: 2 },
    { id: '关联知识', text: '关联知识', level: 2 },
  ]);

  assert.deepEqual(items, [{ id: '正文', text: '正文', level: 2 }]);
});

test('findActiveOutlineId returns null before the first heading crosses the threshold', () => {
  assert.equal(
    findActiveOutlineId(
      [
        { id: 'a', top: 120 },
        { id: 'b', top: 400 },
      ],
      96
    ),
    null
  );
});

test('findActiveOutlineId picks the last crossed heading', () => {
  assert.equal(
    findActiveOutlineId(
      [
        { id: 'a', top: 20 },
        { id: 'b', top: 300 },
        { id: 'c', top: 900 },
      ],
      200
    ),
    'a'
  );
});

test('findActiveOutlineId counts a heading exactly on the threshold as crossed', () => {
  assert.equal(findActiveOutlineId([{ id: 'a', top: 96 }], 96), 'a');
});

test('findActiveOutlineId keeps the last heading at the end of the document', () => {
  assert.equal(
    findActiveOutlineId(
      [
        { id: 'a', top: -900 },
        { id: 'b', top: -100 },
      ],
      96
    ),
    'b'
  );
});

test('findActiveOutlineId returns null for an empty outline', () => {
  assert.equal(findActiveOutlineId([], 96), null);
});

test('outline constants keep storage key and lg breakpoint aligned', () => {
  assert.equal(DOC_OUTLINE_STORAGE_KEY, 'second-brain-doc-outline-open-v1');
  assert.equal(DOC_OUTLINE_NARROW_MEDIA_QUERY, '(max-width: 1023px)');
});

test('resolveOutlinePresentation returns none for HTML, non-read modes, or docs without headings', () => {
  assert.equal(
    resolveOutlinePresentation({
      isHtml: true,
      effectiveMode: 'read',
      hasOutline: true,
      fullscreenActive: false,
      isNarrow: false,
    }),
    'none'
  );
  for (const mode of ['outline', 'mermaid', 'oral'] as const) {
    assert.equal(
      resolveOutlinePresentation({
        isHtml: false,
        effectiveMode: mode,
        hasOutline: true,
        fullscreenActive: false,
        isNarrow: true,
      }),
      'none'
    );
  }
  assert.equal(
    resolveOutlinePresentation({
      isHtml: false,
      effectiveMode: 'read',
      hasOutline: false,
      fullscreenActive: true,
      isNarrow: false,
    }),
    'none'
  );
});

test('resolveOutlinePresentation picks sidebar on wide non-fullscreen and floating on fullscreen or narrow', () => {
  assert.equal(
    resolveOutlinePresentation({
      isHtml: false,
      effectiveMode: 'read',
      hasOutline: true,
      fullscreenActive: false,
      isNarrow: false,
    }),
    'sidebar'
  );
  assert.equal(
    resolveOutlinePresentation({
      isHtml: false,
      effectiveMode: 'read',
      hasOutline: true,
      fullscreenActive: true,
      isNarrow: false,
    }),
    'floating'
  );
  assert.equal(
    resolveOutlinePresentation({
      isHtml: false,
      effectiveMode: 'read',
      hasOutline: true,
      fullscreenActive: false,
      isNarrow: true,
    }),
    'floating'
  );
  assert.equal(
    resolveOutlinePresentation({
      isHtml: false,
      effectiveMode: 'read',
      hasOutline: true,
      fullscreenActive: true,
      isNarrow: true,
    }),
    'floating'
  );
});

test('isOutlinePanelVisible decouples sidebarOpen and floatingOpen by presentation', () => {
  assert.equal(
    isOutlinePanelVisible({
      presentation: 'none',
      sidebarOpen: true,
      floatingOpen: true,
    }),
    false
  );
  assert.equal(
    isOutlinePanelVisible({
      presentation: 'sidebar',
      sidebarOpen: true,
      floatingOpen: false,
    }),
    true
  );
  assert.equal(
    isOutlinePanelVisible({
      presentation: 'sidebar',
      sidebarOpen: false,
      floatingOpen: true,
    }),
    false
  );
  assert.equal(
    isOutlinePanelVisible({
      presentation: 'floating',
      sidebarOpen: true,
      floatingOpen: false,
    }),
    false
  );
  assert.equal(
    isOutlinePanelVisible({
      presentation: 'floating',
      sidebarOpen: false,
      floatingOpen: true,
    }),
    true
  );
});

test('shouldAutoCloseFloatingOutline auto-closes on narrow viewports only', () => {
  assert.equal(shouldAutoCloseFloatingOutline(true), true);
  assert.equal(shouldAutoCloseFloatingOutline(false), false);
});

test('resolveDocEscapeAction closes floating outline before exiting fullscreen', () => {
  assert.equal(
    resolveDocEscapeAction({
      presentation: 'floating',
      floatingOpen: true,
      fullscreenActive: true,
    }),
    'close-floating-outline'
  );
  assert.equal(
    resolveDocEscapeAction({
      presentation: 'floating',
      floatingOpen: false,
      fullscreenActive: true,
    }),
    'exit-fullscreen'
  );
  assert.equal(
    resolveDocEscapeAction({
      presentation: 'none',
      floatingOpen: true,
      fullscreenActive: true,
    }),
    'exit-fullscreen'
  );
  assert.equal(
    resolveDocEscapeAction({
      presentation: 'floating',
      floatingOpen: true,
      fullscreenActive: false,
    }),
    'close-floating-outline'
  );
  assert.equal(
    resolveDocEscapeAction({
      presentation: 'floating',
      floatingOpen: false,
      fullscreenActive: false,
    }),
    'none'
  );
  assert.equal(
    resolveDocEscapeAction({
      presentation: 'sidebar',
      floatingOpen: false,
      fullscreenActive: false,
    }),
    'none'
  );
});

test('computeOutlineThreshold and computeOutlineRelativeTop support both window and container scroll', () => {
  assert.equal(computeOutlineThreshold(0), 18);
  assert.equal(computeOutlineThreshold(80), 98);
  assert.equal(computeOutlineThreshold(-10), 18);

  assert.equal(computeOutlineRelativeTop({ elementTop: 140 }), 140);
  assert.equal(
    computeOutlineRelativeTop({ elementTop: 140, containerTop: 20 }),
    120
  );
});

test('computeOutlineScrollTarget calculates clamped scroll positions for window and fullscreen containers', () => {
  // Window scroll with sticky header
  assert.equal(
    computeOutlineScrollTarget({
      elementTop: 500,
      currentScrollTop: 200,
      topBarHeight: 80,
    }),
    604
  );

  // Fullscreen scroll container without route bar
  assert.equal(
    computeOutlineScrollTarget({
      elementTop: 320,
      containerTop: 0,
      currentScrollTop: 400,
      topBarHeight: 0,
    }),
    704
  );

  // Fullscreen scroll container with compact route bar
  assert.equal(
    computeOutlineScrollTarget({
      elementTop: 320,
      containerTop: 0,
      currentScrollTop: 400,
      topBarHeight: 44,
    }),
    660
  );

  // Clamped to 0 when heading is near top of document
  assert.equal(
    computeOutlineScrollTarget({
      elementTop: 20,
      containerTop: 0,
      currentScrollTop: 0,
      topBarHeight: 80,
    }),
    0
  );
});

test('computeFloatingOutlineBottomOffset clears sticky footer in narrow non-fullscreen and sits near bottom in fullscreen', () => {
  assert.equal(
    computeFloatingOutlineBottomOffset({
      fullscreenActive: true,
      measuredFooterHeight: 96,
    }),
    FLOATING_OUTLINE_EDGE_GAP
  );
  assert.equal(
    computeFloatingOutlineBottomOffset({
      fullscreenActive: false,
      measuredFooterHeight: null,
    }),
    FLOATING_OUTLINE_DEFAULT_FOOTER_HEIGHT + FLOATING_OUTLINE_EDGE_GAP
  );
  assert.equal(
    computeFloatingOutlineBottomOffset({
      fullscreenActive: false,
      measuredFooterHeight: 0,
    }),
    FLOATING_OUTLINE_DEFAULT_FOOTER_HEIGHT + FLOATING_OUTLINE_EDGE_GAP
  );
  assert.equal(
    computeFloatingOutlineBottomOffset({
      fullscreenActive: false,
      measuredFooterHeight: 103.2,
    }),
    104 + FLOATING_OUTLINE_EDGE_GAP
  );
});