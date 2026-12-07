import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSelectionAnchor,
  docIdForRevision,
  extractSelectionContext,
  isRevisionDocMissing,
  normalizeSelectionQuote,
  resolveAnchorLocation,
} from '../src/lib/kb/revision-queue/anchors';
import {
  batchPromptIds,
  countActiveItemsForDoc,
  filterItemsForDoc,
  findActiveRevisionByDedupe,
  groupRevisionItems,
  latestAgentQuestion,
  queueBadgeCount,
} from '../src/lib/kb/revision-queue/drawer';
import type { RevisionItem } from '../src/lib/kb/revision-queue/types';

const headings = [
  { id: '背景', text: '背景' },
  { id: '方案对比', text: '方案对比' },
];

test('选区锚点优先精确匹配，原文漂移时优雅降级到所属小节或文档顶部', () => {
  const exact = resolveAnchorLocation(
    { kind: 'selection', quote: '方案 A 的取舍', heading: '方案对比', headingId: '方案对比' },
    headings,
    '正文开头。方案 A 的取舍是延迟换一致性。'
  );
  assert.equal(exact.mode, 'selection');
  assert.equal(exact.drifted, false);
  assert.equal(exact.headingId, '方案对比');

  const driftedQuote = resolveAnchorLocation(
    { kind: 'selection', quote: '已经删除的旧段落', heading: '方案对比' },
    headings,
    '方案对比的内容仍在，但旧段落被改写了。'
  );
  assert.equal(driftedQuote.mode, 'section');
  assert.equal(driftedQuote.drifted, true);
  assert.equal(driftedQuote.reason, 'quote-missed');
  assert.equal(driftedQuote.headingId, '方案对比');

  const lostEverything = resolveAnchorLocation(
    { kind: 'selection', quote: '已删除的段落', heading: '已删除的小节' },
    headings,
    '只剩全新内容。'
  );
  assert.equal(lostEverything.mode, 'document');
  assert.equal(lostEverything.drifted, true);
  assert.equal(lostEverything.reason, 'quote-missed');

  // Whitespace/NFKC normalization keeps unchanged text stable across line wraps.
  const wrapped = resolveAnchorLocation(
    { kind: 'selection', quote: '方案 A 的取舍', heading: '方案对比' },
    headings,
    '方案\nA   的取舍'
  );
  assert.equal(wrapped.mode, 'selection');
  assert.equal(wrapped.drifted, false);
});

test('小节锚点按稳定 ID 或标题文本匹配，失效时降级到文档顶部', () => {
  const byId = resolveAnchorLocation(
    { kind: 'section', heading: '旧标题', headingId: '方案对比' },
    headings,
    ''
  );
  assert.equal(byId.mode, 'section');
  assert.equal(byId.headingId, '方案对比');
  assert.equal(byId.drifted, false);

  const byText = resolveAnchorLocation({ kind: 'section', heading: '背景' }, headings, '');
  assert.equal(byText.mode, 'section');
  assert.equal(byText.headingId, '背景');

  const missing = resolveAnchorLocation({ kind: 'section', heading: '不存在' }, headings, '');
  assert.equal(missing.mode, 'document');
  assert.equal(missing.drifted, true);
  assert.equal(missing.reason, 'heading-missed');

  const documentAnchor = resolveAnchorLocation({ kind: 'document' }, headings, '');
  assert.deepEqual(documentAnchor, { mode: 'document', drifted: false });
});

test('源文档缺失判定与选区上下文摘取', () => {
  const ids = ['wiki/demo/note', 'sources/articles/archive.html'];
  assert.equal(docIdForRevision('wiki/demo/note.md'), 'wiki/demo/note');
  assert.equal(isRevisionDocMissing('wiki/demo/note.md', ids), false);
  assert.equal(isRevisionDocMissing('sources/articles/archive.html', ids), false);
  assert.equal(isRevisionDocMissing('wiki/demo/moved.md', ids), true);

  const context = extractSelectionContext(
    '前文说明。需要修正的原文。后文补充。',
    '需要修正的原文。',
    6
  );
  assert.equal(context.contextBefore.endsWith('前文说明。'), true);
  assert.equal(context.contextAfter.startsWith('后文补充。'), true);

  const fallback = extractSelectionContext('没有这段文字', '找不到', 10);
  assert.deepEqual(fallback, { contextBefore: '', contextAfter: '' });
});

test('划词摘录折叠空白，仅在选区碰触捕获按钮时剥离控件文案', () => {
  assert.equal(normalizeSelectionQuote('  方案 A\n\t的取舍  '), '方案 A 的取舍');
  assert.equal(
    normalizeSelectionQuote('方案对比记录修订项 正文', true),
    '方案对比 正文'
  );
  assert.equal(
    normalizeSelectionQuote('文档中的记录修订项是正常术语', false),
    '文档中的记录修订项是正常术语'
  );
});

test('选区锚点构造自动带入前后文，供弹窗、CLI show 与交接 Prompt 使用', () => {
  const anchor = buildSelectionAnchor({
    quote: '需要修正的原文。',
    heading: '方案对比',
    headingId: '方案对比',
    plainText: '前文说明。需要修正的原文。后文补充。',
    radius: 6,
  });
  assert.deepEqual(anchor, {
    kind: 'selection',
    quote: '需要修正的原文。',
    heading: '方案对比',
    headingId: '方案对比',
    contextBefore: '前文说明。',
    contextAfter: '后文补充。',
  });

  const noContext = buildSelectionAnchor({
    quote: '找不到',
    plainText: '没有这段文字',
  });
  assert.deepEqual(noContext, { kind: 'selection', quote: '找不到' });
});

function revision(overrides: Partial<RevisionItem>): RevisionItem {
  return {
    id: 'rq_1',
    channel: 'doc-reader',
    relPath: 'wiki/demo/note.md',
    layer: 'wiki',
    docKind: 'md',
    anchor: { kind: 'document' },
    targetPath: null,
    intent: null,
    note: '备注',
    aiSnapshot: null,
    dedupeKey: null,
    status: 'open',
    changeSummary: null,
    changedFiles: [],
    history: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    closedAt: null,
    ...overrides,
  };
}

test('抽屉分组、排序、徽标计数、本篇过滤与批量 Prompt 选择', () => {
  const items = [
    revision({ id: 'rq_open_old', status: 'open', updatedAt: '2026-01-01T00:00:00.000Z' }),
    revision({ id: 'rq_open_new', status: 'open', updatedAt: '2026-01-03T00:00:00.000Z' }),
    revision({ id: 'rq_needs', status: 'needs-info', updatedAt: '2026-01-02T00:00:00.000Z' }),
    revision({ id: 'rq_applied', status: 'applied', updatedAt: '2026-01-04T00:00:00.000Z' }),
    revision({ id: 'rq_resolved', status: 'resolved', closedAt: '2026-01-05T00:00:00.000Z' }),
    revision({ id: 'rq_dismissed', status: 'dismissed', closedAt: '2026-01-06T00:00:00.000Z' }),
    revision({
      id: 'rq_other_doc',
      relPath: 'self/projects/demo.md',
      status: 'needs-info',
      updatedAt: '2026-01-07T00:00:00.000Z',
    }),
  ];

  assert.equal(queueBadgeCount(items), 5);
  assert.equal(countActiveItemsForDoc(items, 'wiki/demo/note.md'), 4);
  assert.equal(countActiveItemsForDoc(items, 'self/projects/demo.md'), 1);

  const docOnly = filterItemsForDoc(items, 'wiki/demo/note.md');
  assert.equal(docOnly.length, 6);
  assert.equal(filterItemsForDoc(items, null).length, 7);

  const groups = groupRevisionItems(items);
  assert.deepEqual(
    groups.applied.map((item) => item.id),
    ['rq_applied']
  );
  assert.deepEqual(
    groups['needs-info'].map((item) => item.id),
    ['rq_other_doc', 'rq_needs']
  );
  assert.deepEqual(
    groups.open.map((item) => item.id),
    ['rq_open_new', 'rq_open_old']
  );
  assert.equal(groups.closed.length, 2);

  // Explicit selection wins; empty selection defaults to active items in group order.
  assert.deepEqual(batchPromptIds(items, ['rq_open_new']), ['rq_open_new']);
  assert.deepEqual(batchPromptIds(items, []), [
    'rq_applied',
    'rq_other_doc',
    'rq_needs',
    'rq_open_new',
    'rq_open_old',
  ]);

  // Closed items no longer suppress health-ledger dedupe.
  const dedupeOpen = revision({
    id: 'rq_dedupe',
    status: 'open',
    dedupeKey: 'broken:wiki/demo/note:../missing.md',
  });
  const dedupeClosed = revision({
    id: 'rq_dedupe_closed',
    status: 'resolved',
    dedupeKey: 'broken:wiki/demo/note:../missing.md',
  });
  assert.equal(
    findActiveRevisionByDedupe([dedupeOpen, dedupeClosed], 'wiki/demo/note.md', dedupeOpen.dedupeKey!)?.id,
    'rq_dedupe'
  );
  assert.equal(
    findActiveRevisionByDedupe([dedupeClosed], 'wiki/demo/note.md', dedupeClosed.dedupeKey!),
    null
  );
});

test('needs-info 卡片取最近一条 Agent 追问', () => {
  const item = revision({
    status: 'needs-info',
    history: [
      { type: 'created', at: '2026-01-01T00:00:00.000Z' },
      { type: 'agent-question', at: '2026-01-02T00:00:00.000Z', text: '第一个问题' },
      { type: 'agent-question', at: '2026-01-03T00:00:00.000Z', text: '最新问题' },
    ],
  });
  assert.equal(latestAgentQuestion(item), '最新问题');
  assert.equal(latestAgentQuestion(revision({ history: [] })), null);
});