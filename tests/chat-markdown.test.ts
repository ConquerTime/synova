import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyChatLink,
  splitUnclosedMermaidFence,
} from '../src/lib/kb/chat-markdown';

test('splitUnclosedMermaidFence leaves plain text, closed mermaid, and non-mermaid fences intact', () => {
  assert.deepEqual(splitUnclosedMermaidFence('普通段落 **加粗**'), {
    closedMarkdown: '普通段落 **加粗**',
    pendingMermaid: null,
  });

  const closedMermaid = [
    '前置说明',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    '后置说明',
  ].join('\n');
  assert.deepEqual(splitUnclosedMermaidFence(closedMermaid), {
    closedMarkdown: closedMermaid,
    pendingMermaid: null,
  });

  const unclosedTs = '代码：\n```ts\nconst x = 1;';
  assert.deepEqual(splitUnclosedMermaidFence(unclosedTs), {
    closedMarkdown: unclosedTs,
    pendingMermaid: null,
  });

  // Outer 4-backtick fence containing ```mermaid should not trigger mermaid placeholder
  const nestedFence = '````markdown\n```mermaid\nA --> B\n````';
  assert.deepEqual(splitUnclosedMermaidFence(nestedFence), {
    closedMarkdown: nestedFence,
    pendingMermaid: null,
  });
});

test('splitUnclosedMermaidFence isolates trailing unclosed mermaid fence during streaming', () => {
  const streaming = [
    '### 流转图',
    '',
    '```mermaid',
    'flowchart LR',
    '  A[突发流量] --> B[隔离舱',
  ].join('\n');

  assert.deepEqual(splitUnclosedMermaidFence(streaming), {
    closedMarkdown: '### 流转图',
    pendingMermaid: 'flowchart LR\n  A[突发流量] --> B[隔离舱',
  });

  // Fence header just arrived with no body yet
  const justOpened = '前文\n```mermaid';
  assert.deepEqual(splitUnclosedMermaidFence(justOpened), {
    closedMarkdown: '前文',
    pendingMermaid: '',
  });

  // Closed mermaid followed by a second unclosed mermaid keeps the first intact
  const secondUnclosed = [
    '第一张图：',
    '```mermaid',
    'graph TD',
    '  A --> B',
    '```',
    '第二张图：',
    '```mermaid',
    'sequenceDiagram',
    '  Client->>Server: Retry',
  ].join('\n');
  assert.deepEqual(splitUnclosedMermaidFence(secondUnclosed), {
    closedMarkdown: '第一张图：\n```mermaid\ngraph TD\n  A --> B\n```\n第二张图：',
    pendingMermaid: 'sequenceDiagram\n  Client->>Server: Retry',
  });

  // CRLF line endings handled cleanly
  const crlf = '标题\r\n```mermaid\r\nflowchart LR\r\n  A --> B';
  assert.deepEqual(splitUnclosedMermaidFence(crlf), {
    closedMarkdown: '标题',
    pendingMermaid: 'flowchart LR\n  A --> B',
  });
});

test('classifyChatLink distinguishes external, hash, valid KB doc, and unresolved links', () => {
  const existing = new Set(['wiki/topic/retry', 'self/projects/gateway']);

  assert.deepEqual(
    classifyChatLink('wiki/topic/idempotency.md', 'https://sre.google', existing),
    { kind: 'external', href: 'https://sre.google' }
  );
  assert.deepEqual(
    classifyChatLink('wiki/topic/idempotency.md', 'mailto:test@example.com', existing),
    { kind: 'external', href: 'mailto:test@example.com' }
  );
  assert.deepEqual(
    classifyChatLink('wiki/topic/idempotency.md', '#section-1', existing),
    { kind: 'hash', href: '#section-1' }
  );
  // Relative path from current doc directory
  assert.deepEqual(
    classifyChatLink('wiki/topic/idempotency.md', './retry.md', existing),
    { kind: 'kb', docId: 'wiki/topic/retry' }
  );
  // KB-root relative path (common in AI output)
  assert.deepEqual(
    classifyChatLink('wiki/topic/idempotency.md', 'self/projects/gateway', existing),
    { kind: 'kb', docId: 'self/projects/gateway' }
  );
  // Unresolved / hallucinated relative path degrades to plain text
  assert.deepEqual(
    classifyChatLink('wiki/topic/idempotency.md', 'wiki/nonexistent-page', existing),
    { kind: 'unresolved' }
  );
  assert.deepEqual(
    classifyChatLink('wiki/topic/idempotency.md', '../missing.md', existing),
    { kind: 'unresolved' }
  );
});
