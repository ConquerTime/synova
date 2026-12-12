import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  extractHeadingGroups,
  extractMermaidBlocksWithContext,
  fingerprintMermaidCode,
  parseMarkdownDoc,
} from '../src/lib/kb/parser';
import { ReviewStore } from '../src/lib/kb/review-store';
import {
  buildWeakSpotSummary,
  findMatchedWeakSpot,
  hasActiveWeakSpots,
  reconcileWeakSpots,
  resolveStoredWeakSpotKeys,
  resolveWeakSpotFocus,
} from '../src/lib/kb/weak-spots';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';
import type { WeakSpotRecord } from '../src/lib/kb/types';

function weakSpot(overrides: Partial<WeakSpotRecord> & Pick<WeakSpotRecord, 'key' | 'kind'>): WeakSpotRecord {
  return {
    anchorId: overrides.key.split(':')[1] ?? '__root__',
    titleSnapshot: '标题',
    status: 'active',
    stuckCount: 1,
    markedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const GROUP_DOC = `---
title: 分组示例
domain: demo
---

# 总标题

首个 H2 之前的引文 **不应出现**。

## 同名

正文 A，**核心锚点**。

### 子节一

子内容 **子锚点**。

## 同名

正文 B。

### 空子节

## 空 H2

### 唯一子节

只有子 H3 正文 **父级不该丢**。

## 关联知识

- 自动关联内容

## 有正文

内容 **正文锚点**。

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

### 图子节

图示说明 **图锚点**。

\`\`\`mermaid
flowchart TD
  C --> D
\`\`\`
`;

test('extractHeadingGroups keeps empty-body H2 with non-empty H3 children and skips fully empty groups', () => {
  const groups = extractHeadingGroups(GROUP_DOC);

  assert.deepEqual(
    groups.map((group) => group.heading),
    ['同名', '同名', '空 H2', '有正文']
  );
  assert.deepEqual(
    groups.map((group) => group.anchorId),
    ['同名', '同名-1', '空-h2', '有正文']
  );

  const first = groups[0];
  assert.equal(first.level, 2);
  assert.equal(first.key, 'h2:同名');
  assert.match(first.bodyMarkdown, /正文 A/);
  assert.doesNotMatch(first.bodyMarkdown, /首个 H2 之前的引文/);
  assert.deepEqual(
    first.children.map((child) => child.heading),
    ['子节一']
  );
  assert.match(first.combinedBodyMarkdown, /### 子节一/);
  assert.ok(first.anchors.includes('核心锚点'));
  assert.ok(first.anchors.includes('子锚点'));

  const emptyBodyParent = groups[2];
  assert.equal(emptyBodyParent.bodyMarkdown, '');
  assert.deepEqual(
    emptyBodyParent.children.map((child) => child.heading),
    ['唯一子节']
  );
  assert.ok(emptyBodyParent.anchors.includes('父级不该丢'));
  assert.match(emptyBodyParent.combinedBodyMarkdown, /只有子 H3 正文/);

  assert.equal(
    groups.some((group) => group.heading === '关联知识'),
    false
  );
});

test('extractHeadingGroups drops an 关联知识 H3 and its body while keeping sibling H3', () => {
  const groups = extractHeadingGroups(`# 文档

## 章节 A

直属正文。

### 关联知识

不应出现的子内容 **隐藏锚点**。

### 正常子节

保留内容 **可见锚点**。
`);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].bodyMarkdown, '直属正文。');
  assert.deepEqual(
    groups[0].children.map((child) => child.heading),
    ['正常子节']
  );
  assert.equal(groups[0].combinedBodyMarkdown.includes('不应出现'), false);
  assert.equal(groups[0].anchors.includes('隐藏锚点'), false);
  assert.ok(groups[0].anchors.includes('可见锚点'));
});

test('extractHeadingGroups falls back to non-empty H3 groups when the doc has no H2', () => {
  const groups = extractHeadingGroups(`# 文档

开头引文 **忽略**。

### 甲

内容甲 **锚甲**。

### 乙

`);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].level, 3);
  assert.equal(groups[0].key, 'h2:甲');
  assert.equal(groups[0].heading, '甲');
  assert.match(groups[0].bodyMarkdown, /内容甲/);
  assert.equal(groups[0].bodyMarkdown.includes('开头引文'), false);
});

test('mermaid blocks carry stable parent anchors, local indexes, and deterministic fingerprints', () => {
  const first = extractMermaidBlocksWithContext(GROUP_DOC);
  const second = extractMermaidBlocksWithContext(
    GROUP_DOC.replace(/\n/g, '   \n')
  );

  assert.equal(first.length, 2);
  assert.equal(first[0].parentH2AnchorId, '有正文');
  assert.equal(first[0].localIndex, 0);
  assert.equal(first[0].weakSpotKey, 'mermaid:有正文:0');
  assert.equal(first[1].parentH2AnchorId, '有正文');
  assert.equal(first[1].localIndex, 1);
  assert.equal(first[1].weakSpotKey, 'mermaid:有正文:1');
  assert.match(first[0].fingerprint, /^[0-9a-f]{8}$/);

  // Trailing whitespace and CRLF are normalized away before hashing.
  assert.equal(
    fingerprintMermaidCode('flowchart LR\n  A --> B'),
    fingerprintMermaidCode('flowchart LR  \r\n  A --> B   ')
  );
  assert.notEqual(
    fingerprintMermaidCode('flowchart LR\n  A --> B'),
    fingerprintMermaidCode('flowchart LR\n  A --> C')
  );
  assert.equal(first[0].fingerprint, second[0].fingerprint);
});

test('mermaid blocks before the first H2 use __root__ and skip 关联知识 H2/H3 sections', () => {
  const blocks = extractMermaidBlocksWithContext(`# 文档

\`\`\`mermaid
graph TD
  R --> X
\`\`\`

## 关联知识

\`\`\`mermaid
graph TD
  S --> Y
\`\`\`

## 正常章节

\`\`\`mermaid
graph TD
  N --> Z
\`\`\`

### 关联知识

\`\`\`mermaid
graph TD
  H --> W
\`\`\`

### 可标记子节

\`\`\`mermaid
graph TD
  K --> V
\`\`\`
`);

  assert.deepEqual(
    blocks.map((block) => block.weakSpotKey),
    ['mermaid:__root__:0', 'mermaid:正常章节:0', 'mermaid:正常章节:1']
  );
});

test('reconcileWeakSpots prefers exact keys, then unique snapshot/fingerprint fallback, and reports drift', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );

  const exact = weakSpot({ key: 'h2:同名', kind: 'h2', titleSnapshot: '旧名' });
  const renamed = weakSpot({
    key: 'h2:旧标题',
    kind: 'h2',
    titleSnapshot: '有正文',
    anchorId: '旧标题',
  });
  const ambiguous = weakSpot({
    key: 'h2:不存在',
    kind: 'h2',
    titleSnapshot: '同名',
  });
  const deleted = weakSpot({
    key: 'h2:删除',
    kind: 'h2',
    titleSnapshot: '已删除章节',
  });
  const fingerprint = doc.mermaidBlocks[0].fingerprint;
  const mermaidMoved = weakSpot({
    key: 'mermaid:__root__:9',
    kind: 'mermaid',
    anchorId: '__root__',
    titleSnapshot: '旧图',
    fingerprint,
  });

  const result = reconcileWeakSpots(doc.headingGroups, doc.mermaidBlocks, {
    [exact.key]: exact,
    [renamed.key]: renamed,
    [ambiguous.key]: ambiguous,
    [deleted.key]: deleted,
    [mermaidMoved.key]: mermaidMoved,
  });

  const matchedKeys = result.matched.map((item) => item.key).sort();
  assert.deepEqual(matchedKeys, ['h2:同名', 'h2:旧标题', 'mermaid:__root__:9'].sort());

  const exactMatch = result.matched.find((item) => item.key === 'h2:同名')!;
  assert.equal(exactMatch.currentKey, 'h2:同名');
  assert.equal(exactMatch.title, '同名');

  const renamedMatch = result.matched.find((item) => item.key === 'h2:旧标题')!;
  assert.equal(renamedMatch.currentKey, 'h2:有正文');
  assert.equal(renamedMatch.anchorId, '有正文');

  const mermaidMatch = result.matched.find(
    (item) => item.key === 'mermaid:__root__:9'
  )!;
  assert.equal(mermaidMatch.currentKey, 'mermaid:有正文:0');

  assert.deepEqual(
    result.drifted.map((item) => item.key).sort(),
    ['h2:不存在', 'h2:删除'].sort()
  );
});

test('resolveStoredWeakSpotKeys maps fallback current keys back to stored keys for touch and resolve', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const storedKey = 'mermaid:__root__:9';
  const storedRecord = weakSpot({
    key: storedKey,
    kind: 'mermaid',
    anchorId: '__root__',
    titleSnapshot: '旧图',
    fingerprint: doc.mermaidBlocks[0].fingerprint,
  });

  const reconciled = reconcileWeakSpots(
    doc.headingGroups,
    doc.mermaidBlocks,
    { [storedKey]: storedRecord }
  );
  assert.equal(reconciled.matched[0].currentKey, 'mermaid:有正文:0');
  const storedKeys = resolveStoredWeakSpotKeys(reconciled.matched, [
    'mermaid:有正文:0',
  ]);
  assert.deepEqual(storedKeys, [storedKey]);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-weak-stored-key-'));
  try {
    const store = new ReviewStore(tmpDir);
    const docId = 'wiki/demo/groups';
    const day1 = new Date('2026-12-01T09:00:00Z');
    const day2 = new Date('2026-12-02T09:00:00Z');
    const day3 = new Date('2026-12-03T09:00:00Z');

    store.markWeakSpot(
      docId,
      {
        key: storedKey,
        kind: 'mermaid',
        anchorId: '__root__',
        titleSnapshot: '旧图',
        fingerprint: doc.mermaidBlocks[0].fingerprint,
      },
      day1
    );

    // currentKey（回退匹配后的结构 key）不应命中存储条目。
    const wrong = store.touchWeakSpots(
      docId,
      ['mermaid:有正文:0'],
      day2
    );
    assert.equal(wrong.record!.weakSpots![storedKey].lastTestedAt, undefined);

    const touched = store.touchWeakSpots(docId, storedKeys, day2);
    assert.equal(
      touched.record!.weakSpots![storedKey].lastTestedAt,
      day2.toISOString()
    );

    const resolved = store.resolveWeakSpot(docId, storedKeys[0], 'ai', day3);
    assert.equal(resolved.record!.weakSpots![storedKey].status, 'resolved');
    assert.equal(resolved.record!.weakSpots![storedKey].resolvedBy, 'ai');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mermaid exact key requires a matching fingerprint and falls back to the moved diagram', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const [firstBlock, secondBlock] = doc.mermaidBlocks;
  assert.notEqual(firstBlock.fingerprint, secondBlock.fingerprint);

  // 模拟在更早位置插入一张图后 localIndex 平移：存储 key 仍指向 index 0，
  // 但内容指纹属于已移动到 index 1 的原图。
  const moved = weakSpot({
    key: 'mermaid:有正文:0',
    kind: 'mermaid',
    anchorId: '有正文',
    titleSnapshot: '旧图',
    fingerprint: secondBlock.fingerprint,
  });

  const result = reconcileWeakSpots(
    doc.headingGroups,
    doc.mermaidBlocks,
    { [moved.key]: moved }
  );

  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].currentKey, 'mermaid:有正文:1');
  assert.equal(result.matched[0].fingerprint, secondBlock.fingerprint);
  assert.equal(result.drifted.length, 0);
});

test('in-place mermaid edits keep the exact-key spot instead of dropping it as drift', () => {
  const original = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const storedFingerprint = original.mermaidBlocks[0].fingerprint;
  const edited = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC.replace('A --> B', 'A --> C'),
    1733000000001
  );
  assert.notEqual(edited.mermaidBlocks[0].fingerprint, storedFingerprint);

  const spot = weakSpot({
    key: 'mermaid:有正文:0',
    kind: 'mermaid',
    anchorId: '有正文',
    titleSnapshot: '旧图',
    fingerprint: storedFingerprint,
  });

  const result = reconcileWeakSpots(
    edited.headingGroups,
    edited.mermaidBlocks,
    { [spot.key]: spot }
  );

  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].currentKey, 'mermaid:有正文:0');
  assert.equal(result.drifted.length, 0);
});

test('deleting an earlier diagram lets the surviving fingerprint win the shifted index', () => {
  const original = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const deleted = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC.replace('```mermaid\nflowchart LR\n  A --> B\n```\n\n', ''),
    1733000000001
  );
  assert.equal(deleted.mermaidBlocks.length, 1);
  assert.equal(deleted.mermaidBlocks[0].weakSpotKey, 'mermaid:有正文:0');

  const staleDeleted = weakSpot({
    key: 'mermaid:有正文:0',
    kind: 'mermaid',
    anchorId: '有正文',
    titleSnapshot: '第一张图',
    fingerprint: original.mermaidBlocks[0].fingerprint,
  });
  const surviving = weakSpot({
    key: 'mermaid:有正文:1',
    kind: 'mermaid',
    anchorId: '有正文',
    titleSnapshot: '第二张图',
    fingerprint: original.mermaidBlocks[1].fingerprint,
  });

  // 已删除图的旧记录排在前面，也不能抢先占用平移到 index 0 的存活图。
  const result = reconcileWeakSpots(
    deleted.headingGroups,
    deleted.mermaidBlocks,
    { [staleDeleted.key]: staleDeleted, [surviving.key]: surviving }
  );

  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].key, 'mermaid:有正文:1');
  assert.equal(result.matched[0].currentKey, 'mermaid:有正文:0');
  assert.deepEqual(
    result.drifted.map((item) => item.key),
    ['mermaid:有正文:0']
  );
});

test('reconciliation reserves each target so two records never bind the same section', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const exact = weakSpot({
    key: 'h2:有正文',
    kind: 'h2',
    anchorId: '有正文',
    titleSnapshot: '有正文',
  });
  const legacyFallback = weakSpot({
    key: 'h2:legacy',
    kind: 'h2',
    anchorId: 'legacy',
    titleSnapshot: '有正文',
  });

  // 回退项排在前面也不能抢走后续精确 key 的目标。
  const result = reconcileWeakSpots(
    doc.headingGroups,
    doc.mermaidBlocks,
    { [legacyFallback.key]: legacyFallback, [exact.key]: exact }
  );

  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].key, 'h2:有正文');
  assert.deepEqual(
    result.drifted.map((item) => item.key),
    ['h2:legacy']
  );
});

test('buildWeakSpotSummary counts matched active spots, docs, and drift without resolved entries', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const summary = buildWeakSpotSummary([doc], {
    'wiki/demo/groups': {
      weakSpots: {
        activeH2: weakSpot({ key: 'h2:同名', kind: 'h2' }),
        activeMermaid: weakSpot({
          key: 'mermaid:有正文:0',
          kind: 'mermaid',
          anchorId: '有正文',
          fingerprint: doc.mermaidBlocks[0].fingerprint,
        }),
        resolved: weakSpot({
          key: 'h2:空-h2',
          kind: 'h2',
          status: 'resolved',
        }),
        drifted: weakSpot({
          key: 'h2:gone',
          kind: 'h2',
          titleSnapshot: '已删除',
        }),
      },
    },
  });

  assert.equal(summary.activeCount, 2);
  assert.equal(summary.docCount, 1);
  assert.equal(summary.driftedCount, 1);
  assert.equal(summary.spots.every((spot) => spot.docId === 'wiki/demo/groups'), true);
  assert.equal(hasActiveWeakSpots({ a: weakSpot({ key: 'h2:a', kind: 'h2', status: 'resolved' }) }), false);
});

test('ReviewStore manages weak spot lifecycle: idempotent mark, resolve, recurrence, touch, cleanup', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-weak-lifecycle-'));
  try {
    const store = new ReviewStore(tmpDir);
    const day1 = new Date('2026-12-01T09:00:00Z');
    const day2 = new Date('2026-12-02T09:00:00Z');
    const day3 = new Date('2026-12-03T09:00:00Z');

    const mark = store.markWeakSpot(
      'wiki/demo/groups',
      {
        key: 'h2:同名',
        kind: 'h2',
        anchorId: '同名',
        titleSnapshot: '同名',
      },
      day1
    );
    assert.equal(mark.record.mastery, 'untested');
    assert.equal(mark.record.reviewCount, 0);
    const first = mark.record.weakSpots!['h2:同名'];
    assert.equal(first.status, 'active');
    assert.equal(first.stuckCount, 1);
    assert.equal(first.markedAt, day1.toISOString());

    const repeat = store.markWeakSpot(
      'wiki/demo/groups',
      {
        key: 'h2:同名',
        kind: 'h2',
        anchorId: '同名',
        titleSnapshot: '同名（新）',
      },
      day2
    );
    const repeated = repeat.record.weakSpots!['h2:同名'];
    assert.equal(repeated.stuckCount, 1);
    assert.equal(repeated.titleSnapshot, '同名（新）');
    assert.equal(repeated.markedAt, day1.toISOString());

    const resolved = store.resolveWeakSpot(
      'wiki/demo/groups',
      'h2:同名',
      'manual',
      day2
    );
    const resolvedSpot = resolved.record!.weakSpots!['h2:同名'];
    assert.equal(resolvedSpot.status, 'resolved');
    assert.equal(resolvedSpot.resolvedBy, 'manual');
    assert.equal(resolvedSpot.resolvedAt, day2.toISOString());
    assert.equal(resolvedSpot.lastTestedAt, day2.toISOString());

    const recurrence = store.markWeakSpot(
      'wiki/demo/groups',
      {
        key: 'h2:同名',
        kind: 'h2',
        anchorId: '同名',
        titleSnapshot: '同名',
      },
      day3
    );
    const recurred = recurrence.record.weakSpots!['h2:同名'];
    assert.equal(recurred.status, 'active');
    assert.equal(recurred.stuckCount, 2);
    assert.equal(recurred.resolvedAt, undefined);
    assert.equal(recurred.resolvedBy, undefined);
    assert.equal(recurred.lastTestedAt, day2.toISOString());
    assert.equal(recurred.markedAt, day3.toISOString());

    const touched = store.touchWeakSpots(
      'wiki/demo/groups',
      ['h2:同名', 'missing'],
      day3
    );
    assert.equal(
      touched.record!.weakSpots!['h2:同名'].lastTestedAt,
      day3.toISOString()
    );

    const cleanup = store.cleanupWeakSpots(
      'wiki/demo/groups',
      ['h2:同名'],
      day3
    );
    assert.deepEqual(cleanup.record!.weakSpots, {});

    const reloaded = new ReviewStore(tmpDir).loadState();
    assert.deepEqual(
      reloaded.docs['wiki/demo/groups'].weakSpots,
      {}
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ReviewStore reads legacy version-1 state without weakSpots and rateDocument preserves them', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-weak-legacy-'));
  try {
    const kbDir = path.join(tmpDir, '.kb');
    fs.mkdirSync(kbDir, { recursive: true });
    fs.writeFileSync(
      path.join(kbDir, 'review-state.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-11-30T00:00:00.000Z',
        docs: {
          'wiki/demo/legacy': {
            docId: 'wiki/demo/legacy',
            mastery: 'partial',
            dueDate: '2026-12-01',
            dueAt: '2026-12-01T00:00:00.000Z',
            reviewCount: 2,
            streak: 1,
            fsrsCard: {
              due: '2026-12-01T00:00:00.000Z',
              stability: 1,
              difficulty: 5,
              scheduled_days: 1,
              reps: 2,
              lapses: 0,
              learning_steps: 0,
              state: 2,
            },
            logs: [],
          },
        },
      }),
      'utf8'
    );

    const store = new ReviewStore(tmpDir);
    const legacy = store.loadState();
    assert.equal(legacy.docs['wiki/demo/legacy'].weakSpots, undefined);

    const now = new Date('2026-12-02T09:00:00Z');
    store.markWeakSpot(
      'wiki/demo/legacy',
      {
        key: 'h2:旧节',
        kind: 'h2',
        anchorId: '旧节',
        titleSnapshot: '旧节',
      },
      now
    );
    const rated = store.rateDocument('wiki/demo/legacy', 'good', undefined, now);
    const spot = rated.record.weakSpots!['h2:旧节'];
    assert.equal(spot.status, 'active');
    assert.equal(spot.stuckCount, 1);
    assert.equal(rated.record.mastery, 'strong');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ReviewStore keeps untested weak-spot placeholders out of the due queue and never mutates FSRS dates on mark', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-weak-due-'));
  try {
    const store = new ReviewStore(tmpDir);
    const now = new Date('2026-12-05T09:00:00Z');

    store.markWeakSpot(
      'wiki/demo/untested',
      {
        key: 'h2:untested',
        kind: 'h2',
        anchorId: 'untested',
        titleSnapshot: '未测章节',
      },
      now
    );

    const state = store.loadState();
    assert.deepEqual(
      store.getDueDocIds(['wiki/demo/untested'], state, now),
      []
    );

    const good = store.rateDocument('wiki/demo/scheduled', 'good', undefined, now);
    const beforeDueDate = good.record.dueDate;
    const beforeCard = good.record.fsrsCard;
    store.markWeakSpot(
      'wiki/demo/scheduled',
      {
        key: 'h2:scheduled',
        kind: 'h2',
        anchorId: 'scheduled',
        titleSnapshot: '已排期章节',
      },
      now
    );
    const after = store.loadState().docs['wiki/demo/scheduled'];
    assert.equal(after.dueDate, beforeDueDate);
    assert.deepEqual(after.fsrsCard, beforeCard);
    assert.deepEqual(
      store.getDueDocIds(['wiki/demo/scheduled'], store.loadState(), now),
      []
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ReviewStore sorts due docs with matched active weak spots before ordinary due docs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-weak-order-'));
  try {
    const store = new ReviewStore(tmpDir);
    const now = new Date('2026-12-05T09:00:00Z');

    store.rateDocument('wiki/demo/normal', 'again', undefined, now);
    store.rateDocument('wiki/demo/weak', 'again', undefined, now);
    const state = store.loadState();
    state.docs['wiki/demo/normal'].dueDate = '2020-01-01';
    state.docs['wiki/demo/weak'].dueDate = '2026-12-05';
    state.docs['wiki/demo/weak'].weakSpots = {
      'h2:weak': weakSpot({ key: 'h2:weak', kind: 'h2' }),
    };

    const plain = store.getDueDocIds(
      ['wiki/demo/normal', 'wiki/demo/weak'],
      state,
      now
    );
    assert.deepEqual(plain, ['wiki/demo/normal', 'wiki/demo/weak']);

    const boosted = store.getDueDocIds(
      ['wiki/demo/normal', 'wiki/demo/weak'],
      state,
      now,
      { activeWeakSpotDocIds: new Set(['wiki/demo/weak']) }
    );
    assert.deepEqual(boosted, ['wiki/demo/weak', 'wiki/demo/normal']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('KbIndexManager exposes derived weak-spot summary and keeps weak-only docs out of dueIds', () => {
  const kbRoot = makeTempKb('sb-weak-corpus-', {
    'wiki/demo/groups.md': GROUP_DOC,
    'wiki/demo/other.md': `---
title: 其他
domain: demo
---

# 其他

## 普通章节

正文。
`,
  });
  try {
    const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
    const doc = manager.getCorpus().docs.find((item) => item.id === 'wiki/demo/groups')!;

    manager.reviewStore.markWeakSpot(doc.id, {
      key: 'h2:同名',
      kind: 'h2',
      anchorId: '同名',
      titleSnapshot: '同名',
    });
    manager.reviewStore.markWeakSpot(doc.id, {
      key: 'mermaid:有正文:0',
      kind: 'mermaid',
      anchorId: '有正文',
      titleSnapshot: '有正文',
      fingerprint: extractMermaidBlocksWithContext(GROUP_DOC)[0].fingerprint,
    });

    const corpus = manager.getCorpus();
    assert.equal(corpus.weakSpots.activeCount, 2);
    assert.equal(corpus.weakSpots.docCount, 1);
    assert.equal(corpus.dueIds.includes(doc.id), false);

    manager.reviewStore.resolveWeakSpot(doc.id, 'h2:同名', 'manual');
    const after = manager.getCorpus();
    assert.equal(after.weakSpots.activeCount, 1);
    manager.close();
  } finally {
    removeTempKb(kbRoot);
  }
});

test('findMatchedWeakSpot matches by current or stored key and rejects unknown keys', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const renamed = weakSpot({
    key: 'h2:旧标题',
    kind: 'h2',
    titleSnapshot: '有正文',
    anchorId: '旧标题',
  });
  const { matched } = reconcileWeakSpots(doc.headingGroups, doc.mermaidBlocks, {
    [renamed.key]: renamed,
  });

  // 回退匹配后 currentKey 与存储 key 不同，两个方向都必须命中同一记录。
  const byCurrent = findMatchedWeakSpot(matched, 'h2:有正文');
  assert.equal(byCurrent?.key, 'h2:旧标题');
  const byStored = findMatchedWeakSpot(matched, 'h2:旧标题');
  assert.equal(byStored?.currentKey, 'h2:有正文');

  assert.equal(findMatchedWeakSpot(matched, 'h2:不存在'), null);
  assert.equal(findMatchedWeakSpot(matched, ''), null);
  assert.equal(findMatchedWeakSpot([], 'h2:有正文'), null);
});

test('resolveWeakSpotFocus derives auto focus from matched spots and maps stored keys', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const renamed = weakSpot({
    key: 'h2:旧标题',
    kind: 'h2',
    titleSnapshot: '有正文',
    anchorId: '旧标题',
  });
  const { matched } = reconcileWeakSpots(doc.headingGroups, doc.mermaidBlocks, {
    [renamed.key]: renamed,
  });

  const focus = resolveWeakSpotFocus({
    headingGroups: doc.headingGroups,
    mermaidBlocks: doc.mermaidBlocks,
    matches: matched,
    override: null,
    selected: null,
  });
  assert.equal(focus.focusMode, true);
  assert.deepEqual(focus.effectiveFocusKeys, ['h2:有正文']);
  assert.deepEqual(focus.storedFocusKeys, ['h2:旧标题']);
  assert.deepEqual(focus.requestFocusKeys, ['h2:有正文']);
});

test('resolveWeakSpotFocus prefers provided keys, filters invalid ones, and honors override/selected', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/groups.md',
    '/tmp/kb',
    GROUP_DOC,
    1733000000000
  );
  const spot = weakSpot({ key: 'h2:同名', kind: 'h2', titleSnapshot: '同名' });
  const { matched } = reconcileWeakSpots(doc.headingGroups, doc.mermaidBlocks, {
    [spot.key]: spot,
  });
  const base = {
    headingGroups: doc.headingGroups,
    mermaidBlocks: doc.mermaidBlocks,
    matches: matched,
  };

  // provided 优先于自动聚焦；空串与不存在的 key 被拒绝。
  const provided = resolveWeakSpotFocus({
    ...base,
    providedKeys: ['', 'h2:不存在', 'h2:有正文'],
    override: null,
    selected: null,
  });
  assert.equal(provided.focusMode, true);
  assert.deepEqual(provided.effectiveFocusKeys, ['h2:有正文']);
  assert.deepEqual(provided.requestFocusKeys, ['h2:有正文']);

  // 全部 provided key 失效：仍进入聚焦态（提示按全篇抽测），但请求不带 key。
  const allInvalid = resolveWeakSpotFocus({
    ...base,
    matches: [],
    providedKeys: ['h2:不存在'],
    override: null,
    selected: null,
  });
  assert.equal(allInvalid.focusMode, true);
  assert.deepEqual(allInvalid.effectiveFocusKeys, []);
  assert.equal(allInvalid.requestFocusKeys, undefined);

  // selected 子集同样过滤失效 key。
  const selected = resolveWeakSpotFocus({
    ...base,
    override: true,
    selected: ['h2:有正文', 'h2:不存在'],
  });
  assert.deepEqual(selected.effectiveFocusKeys, ['h2:有正文']);

  // override=false 强制退出聚焦：有效集合仍在，但请求不带 key。
  const exited = resolveWeakSpotFocus({
    ...base,
    override: false,
    selected: null,
  });
  assert.equal(exited.focusMode, false);
  assert.deepEqual(exited.effectiveFocusKeys, ['h2:同名']);
  assert.equal(exited.requestFocusKeys, undefined);

  // override=true 且无任何弱点：聚焦态为空集合。
  const forcedEmpty = resolveWeakSpotFocus({
    ...base,
    matches: [],
    override: true,
    selected: null,
  });
  assert.equal(forcedEmpty.focusMode, true);
  assert.deepEqual(forcedEmpty.effectiveFocusKeys, []);
  assert.equal(forcedEmpty.requestFocusKeys, undefined);

  // 无 provided、无弱点、无 override：不进入聚焦。
  const plain = resolveWeakSpotFocus({
    ...base,
    matches: [],
    override: null,
    selected: null,
  });
  assert.equal(plain.focusMode, false);
  assert.deepEqual(plain.effectiveFocusKeys, []);
  assert.deepEqual(plain.storedFocusKeys, []);
  assert.equal(plain.requestFocusKeys, undefined);

  // Mermaid 图块 key 同样是合法聚焦目标。
  const mermaidKey = doc.mermaidBlocks[0].weakSpotKey;
  const mermaidFocus = resolveWeakSpotFocus({
    ...base,
    matches: [],
    providedKeys: [mermaidKey],
    override: null,
    selected: null,
  });
  assert.deepEqual(mermaidFocus.effectiveFocusKeys, [mermaidKey]);
  assert.deepEqual(mermaidFocus.requestFocusKeys, [mermaidKey]);
});