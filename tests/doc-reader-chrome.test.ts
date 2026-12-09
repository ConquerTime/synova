import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDocReaderChrome } from '../src/lib/kb/doc-reader-chrome';

test('右栏展开的原文阅读：保留 74ch 行宽，两个控件都在卡片上', () => {
  assert.deepEqual(
    resolveDocReaderChrome({
      mode: 'read',
      isHtml: false,
      fullscreen: false,
      rightPanelOpen: true,
    }),
    {
      proseMeasure: 'measure',
      outlineControl: 'card',
      panelToggle: 'card',
    }
  );
});

test('右栏收起（非全屏）：正文吃满文章宽度，只剩右侧悬浮展开图标', () => {
  assert.deepEqual(
    resolveDocReaderChrome({
      mode: 'read',
      isHtml: false,
      fullscreen: false,
      rightPanelOpen: false,
    }),
    {
      proseMeasure: 'full',
      outlineControl: 'none',
      panelToggle: 'floating',
    }
  );
});

test('全屏阅读：正文全宽，不出现大纲控件，也不出现悬浮收起按钮', () => {
  assert.deepEqual(
    resolveDocReaderChrome({
      mode: 'read',
      isHtml: false,
      fullscreen: true,
      rightPanelOpen: true,
    }),
    {
      proseMeasure: 'full',
      outlineControl: 'none',
      panelToggle: 'hidden',
    }
  );
});

test('HTML 资料页：右栏卡片可收起，但没有大纲按钮', () => {
  assert.deepEqual(
    resolveDocReaderChrome({
      mode: 'read',
      isHtml: true,
      fullscreen: false,
      rightPanelOpen: true,
    }),
    {
      proseMeasure: 'measure',
      outlineControl: 'none',
      panelToggle: 'card',
    }
  );

  assert.deepEqual(
    resolveDocReaderChrome({
      mode: 'read',
      isHtml: true,
      fullscreen: false,
      rightPanelOpen: false,
    }),
    {
      proseMeasure: 'full',
      outlineControl: 'none',
      panelToggle: 'floating',
    }
  );
});

test('非原文学习模式：卡片仍可收起，但不出现大纲按钮', () => {
  for (const mode of ['outline', 'mermaid', 'oral', 'palace'] as const) {
    assert.deepEqual(
      resolveDocReaderChrome({
        mode,
        isHtml: false,
        fullscreen: false,
        rightPanelOpen: true,
      }),
      {
        proseMeasure: 'measure',
        outlineControl: 'none',
        panelToggle: 'card',
      }
    );
  }
});

test('宫殿模式进入即收起：只给悬浮展开图标，展开后收起按钮回到卡片', () => {
  assert.deepEqual(
    resolveDocReaderChrome({
      mode: 'palace',
      isHtml: false,
      fullscreen: false,
      rightPanelOpen: false,
    }),
    {
      proseMeasure: 'full',
      outlineControl: 'none',
      panelToggle: 'floating',
    }
  );

  assert.deepEqual(
    resolveDocReaderChrome({
      mode: 'palace',
      isHtml: false,
      fullscreen: false,
      rightPanelOpen: true,
    }),
    {
      proseMeasure: 'measure',
      outlineControl: 'none',
      panelToggle: 'card',
    }
  );
});

test('旧缓存文档缺少可选字段时仍能裁决出一份默认阅读 chrome', () => {
  const legacyCachedDoc = {
    id: 'legacy-doc',
    title: '旧缓存文档',
    bodyMarkdown: '## 小节\n\n正文',
    // 旧版本缓存没有这些可选字段
    kind: undefined,
    studyMode: undefined,
    isHtml: undefined,
  };

  assert.deepEqual(
    resolveDocReaderChrome({
      mode: legacyCachedDoc.studyMode,
      isHtml: legacyCachedDoc.isHtml,
      fullscreen: undefined,
      rightPanelOpen: undefined,
    }),
    {
      proseMeasure: 'measure',
      outlineControl: 'card',
      panelToggle: 'card',
    }
  );
});