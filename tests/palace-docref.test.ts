import assert from 'node:assert/strict';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { parseMarkdownDoc } from '../src/lib/kb/parser';
import { validatePalace } from '../cli/src/lib/palace/schema.js';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';
import { basePalace, palaceFence } from './helpers/palace-fixtures';

/** 通用占位：示例领域只有「总纲地图」与它链接的子笔记。 */
function palaceWithDocRefs(refs: Record<string, string | undefined>) {
  const palace = basePalace('stack') as Record<string, unknown>;
  const rooms = palace.rooms as Array<Record<string, unknown>>;
  for (const room of rooms) {
    const ref = refs[String(room.id)];
    if (ref === undefined) {
      delete room.docRef;
    } else {
      room.docRef = ref;
    }
  }
  return palace as unknown as Record<string, unknown>;
}

function mapNote(palace: Record<string, unknown>, sibling?: Record<string, unknown>): string {
  return [
    '---',
    'title: 示例领域总图',
    'domain: demo',
    '---',
    '',
    '# 示例领域总图',
    '',
    '## 记忆宫殿',
    '',
    '```palace',
    JSON.stringify(palace, null, 2),
    '```',
    '',
    ...(sibling
      ? ['```palace', JSON.stringify(sibling, null, 2), '```', '']
      : []),
  ].join('\n');
}

function chainNote(title: string, body = '正文。'): string {
  return [
    '---',
    `title: ${title}`,
    'domain: demo',
    '---',
    '',
    `# ${title}`,
    '',
    body,
    '',
  ].join('\n');
}

test('shared palace check accepts relative markdown docRef, with or without an anchor', () => {
  for (const docRef of ['../demo/child.md', '../demo/child.md#overview', './child.md']) {
    const palace = palaceWithDocRefs({ overview: docRef });
    const result = validatePalace(palace);
    assert.equal(result.ok, true, `${docRef}: ${result.errors.join('；')}`);
  }
});

test('shared palace check rejects absolute, empty, URL, and non-markdown docRef', () => {
  const rejected = [
    ['absolute path', '/wiki/demo/child.md'],
    ['empty string', ''],
    ['blank string', '   '],
    ['URL', 'https://example.com/child.md'],
    ['non-markdown extension', '../demo/child.txt'],
    ['extensionless target', '../demo/child'],
    ['anchor only', '#overview'],
  ] as const;

  for (const [label, docRef] of rejected) {
    const palace = palaceWithDocRefs({ overview: docRef });
    const result = validatePalace(palace);
    assert.equal(result.ok, false, `${label} 应被拒绝`);
    assert.ok(
      result.errors.some((error) => error.includes('docRef')),
      `${label} 应给出 docRef 诊断：${result.errors.join('；')}`
    );
  }
});

test('a missing relative markdown target is valid palace data at the schema seam', () => {
  const palace = palaceWithDocRefs({ overview: '../demo/not-yet-written.md' });
  const result = validatePalace(palace);
  assert.equal(result.ok, true, result.errors.join('；'));
});

test('an invalid docRef block degrades to diagnostics while a sibling valid block survives', () => {
  const bad = palaceWithDocRefs({ overview: '/wiki/demo/child.md' });
  const good = palaceWithDocRefs({ overview: '../demo/child.md' });
  (good as Record<string, unknown>).id = 'demo-second-palace';
  (good as Record<string, unknown>).title = '第二座示例宫殿';

  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/_maps/demo-map.md',
    '/tmp/kb',
    mapNote(bad, good),
    1733000000000
  );

  assert.equal(doc.palaceBlocks.length, 2);
  assert.equal(doc.palaceBlocks[0].palace, null);
  assert.ok(doc.palaceBlocks[0].errors.some((error) => error.includes('docRef')));
  assert.ok(doc.palaceBlocks[1].palace);
});

test('resolved docRef is an outbound link and a backlink; missing target is a broken link in the health ledger', () => {
  const palace = palaceWithDocRefs({
    overview: '../demo/child.md',
    ingest: '../demo/missing.md',
    index: undefined,
  });
  const kbRoot = makeTempKb('sb-palace-docref-', {
    'wiki/_maps/demo-map.md': mapNote(palace),
    'wiki/demo/child.md': chainNote('示例子笔记'),
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  try {
    const corpus = manager.getCorpus();
    const map = corpus.docs.find((doc) => doc.id === 'wiki/_maps/demo-map');
    const child = corpus.docs.find((doc) => doc.id === 'wiki/demo/child');
    assert.ok(map);
    assert.ok(child);

    // 出链与反链：docRef 和其它 Markdown 链接走同一条解析路径。
    assert.ok(map.outboundIds.includes('wiki/demo/child'));
    assert.equal(child.backlinkCount, 1);

    const context = manager.getDocContext('wiki/demo/child');
    assert.ok(context);
    assert.deepEqual(
      context.neighbors.backlinks.map((doc) => doc.id),
      ['wiki/_maps/demo-map']
    );

    // 断链进现有健康台账，不另起台账；无 docRef 的房间不产生任何链接。
    const broken = corpus.health.brokenLinks.filter(
      (link) => link.fromId === 'wiki/_maps/demo-map'
    );
    assert.equal(broken.length, 1);
    assert.equal(broken[0].rawTarget, '../demo/missing.md');
    assert.deepEqual(corpus.brokenLinks, corpus.health.brokenLinks);
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});

test('a room without docRef adds neither an outbound link nor a broken-link entry', () => {
  const palace = palaceWithDocRefs({});
  const kbRoot = makeTempKb('sb-palace-noref-', {
    'wiki/_maps/demo-map.md': mapNote(palace),
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  try {
    const corpus = manager.getCorpus();
    const map = corpus.docs.find((doc) => doc.id === 'wiki/_maps/demo-map');
    assert.ok(map);
    assert.equal(map.outboundCount, 0);
    assert.equal(corpus.brokenLinks.length, 0);
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});

test('a palace docRef without a target document does not invent a document', () => {
  const palace = palaceWithDocRefs({ overview: '../demo/ghost.md' });
  const kbRoot = makeTempKb('sb-palace-ghost-', {
    'wiki/_maps/demo-map.md': mapNote(palace),
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  try {
    const corpus = manager.getCorpus();
    assert.equal(
      corpus.docs.some((doc) => doc.id === 'wiki/demo/ghost'),
      false
    );
    assert.equal(corpus.edges.length, 0);
    assert.equal(
      corpus.health.brokenLinks.some(
        (link) => link.fromId === 'wiki/_maps/demo-map'
      ),
      true
    );
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});