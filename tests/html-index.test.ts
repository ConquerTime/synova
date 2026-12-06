import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { MAX_HTML_BYTES } from '../src/lib/kb/parser';
import { StudioCorpusManager } from '../src/lib/studio/corpus';

function writeText(root: string, relPath: string, content: string): void {
  const absPath = path.join(root, ...relPath.split('/'));
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}

function makeHtml(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><title>${title}</title><style>body{color:#123}</style></head>
<body>
  <h1>${title}</h1>
  <p>${body}</p>
  <script type="module">console.log('ignored by text extraction')</script>
</body>
</html>`;
}

test('KbIndexManager indexes sources HTML as lightweight docs and isolates them from the learning loop', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-html-index-'));
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    writeText(
      root,
      'wiki/notes/ref.md',
      '# 参考\n\n[样本](../../sources/diagrams/sample.html)\n'
    );
    writeText(
      root,
      'sources/diagrams/sample.html',
      makeHtml('Orion 架构全景', '检索命中词：沙箱预览与只读原始资料。')
    );
    writeText(
      root,
      'sources/diagrams/legacy.htm',
      makeHtml('Legacy 导出', 'legacy body')
    );
    writeText(
      root,
      'sources/diagrams/untitled.html',
      '<html><body>没有 title 的文件</body></html>'
    );
    writeText(
      root,
      'sources/diagrams/isolated.html',
      makeHtml('孤立 HTML', '没有任何反向链接')
    );
    writeText(
      root,
      'wiki/notes/ignored.html',
      makeHtml('Wiki HTML 应忽略', 'not indexed')
    );
    writeText(
      root,
      'sources/diagrams/oversized.html',
      `<html><body>${'x'.repeat(MAX_HTML_BYTES)}</body></html>`
    );

    const manager = new KbIndexManager(root, { watchEnabled: false });
    try {
      const corpus = manager.getCorpus();
      const sample = corpus.docs.find(
        (doc) => doc.id === 'sources/diagrams/sample.html'
      );

      assert.ok(sample, 'HTML sample should be indexed');
      assert.equal(sample.kind, 'html');
      assert.equal(sample.title, 'Orion 架构全景');
      assert.equal(sample.layer, 'sources');
      assert.equal(sample.status, 'evergreen');
      assert.deepEqual(sample.tags, []);
      assert.equal(sample.sectionCount, 0);
      assert.equal(sample.mermaidCount, 0);
      assert.equal(sample.backlinkCount, 1);
      assert.ok(sample.excerpt.includes('检索命中词'));

      assert.ok(
        corpus.docs.some((doc) => doc.id === 'sources/diagrams/legacy.htm'),
        '.htm files are supported'
      );
      assert.equal(
        corpus.docs.find((doc) => doc.id === 'sources/diagrams/untitled.html')
          ?.title,
        'untitled',
        'title falls back to the filename without extension'
      );
      assert.ok(
        !corpus.docs.some((doc) => doc.id === 'wiki/notes/ignored.html'),
        'HTML outside sources/ is ignored'
      );
      assert.ok(
        !corpus.docs.some((doc) => doc.id === 'sources/diagrams/oversized.html'),
        'oversized HTML is skipped'
      );

      const bodyHits = manager.search('检索命中词');
      assert.ok(bodyHits.some((hit) => hit.id === sample.id));
      assert.equal(bodyHits.find((hit) => hit.id === sample.id)?.kind, 'html');

      const titleHits = manager.search('Orion 架构');
      assert.ok(titleHits.some((hit) => hit.id === sample.id));

      assert.ok(corpus.graphDocs.every((doc) => doc.kind === 'md'));
      assert.ok(!corpus.graphDocs.some((doc) => doc.id === sample.id));
      assert.ok(
        !corpus.domainCoverage.some((row) =>
          row.sources.some((doc) => doc.id === sample.id)
        ),
        'HTML is excluded from the coverage matrix'
      );
      assert.ok(
        !corpus.health.orphanDocs.some(
          (doc) => doc.id === 'sources/diagrams/isolated.html'
        ),
        'isolated HTML does not pollute the orphan health check'
      );
      assert.equal(corpus.brokenLinks.length, 0);
      assert.ok(
        corpus.recentIds.includes(sample.id),
        'HTML stays visible in the recent list'
      );

      const edge = corpus.edges.find(
        (item) =>
          item.source === 'wiki/notes/ref' &&
          item.target === 'sources/diagrams/sample.html'
      );
      assert.ok(edge, 'Markdown -> HTML links create an edge');

      const context = manager.getDocContext(sample.id);
      assert.ok(context);
      assert.equal(context.doc.status, 'evergreen');
      assert.equal(context.reviewRecord, null);
      assert.ok(
        context.neighbors.backlinks.some((doc) => doc.id === 'wiki/notes/ref')
      );

      const studio = new StudioCorpusManager(root, { kbManager: manager });
      const studioPayload = studio.getPayload();
      assert.ok(
        studioPayload.kbDocs.every((doc) => doc.relPath.endsWith('.md')),
        'Studio corpus stays Markdown-only'
      );
      assert.ok(
        !studioPayload.kbDocs.some((doc) => doc.id === sample.id),
        'HTML never leaks into the Studio corpus'
      );
    } finally {
      manager.close();
    }
  } finally {
    console.warn = originalWarn;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('HTML docs ignore review records, status overrides, and due scheduling', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-html-review-'));
  try {
    writeText(
      root,
      'sources/diagrams/sample.html',
      makeHtml('复习隔离样本', '不应进入复习队列')
    );
    const manager = new KbIndexManager(root, { watchEnabled: false });
    try {
      const docId = 'sources/diagrams/sample.html';
      const now = new Date('2026-12-01T10:00:00Z');
      manager.reviewStore.rateDocument(docId, 'again', undefined, now);
      manager.reviewStore.setStatusOverride(docId, 'inbox', now);

      const corpus = manager.getCorpus();
      const sample = corpus.docs.find((doc) => doc.id === docId);
      assert.ok(sample);
      assert.equal(sample.status, 'evergreen');
      assert.ok(!corpus.dueIds.includes(docId));
      assert.ok(
        !corpus.health.undigestedSources.some((doc) => doc.id === docId)
      );
      assert.ok(!corpus.health.orphanDocs.some((doc) => doc.id === docId));

      const context = manager.getDocContext(docId);
      assert.ok(context);
      assert.equal(context.doc.status, 'evergreen');
      assert.equal(context.reviewRecord, null);
    } finally {
      manager.close();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('HTML changes and deletions are reflected by an explicit rebuild', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-html-rebuild-'));
  try {
    writeText(
      root,
      'sources/diagrams/sample.html',
      makeHtml('初始标题', '初始正文')
    );
    const manager = new KbIndexManager(root, { watchEnabled: false });
    try {
      assert.equal(
        manager.getDocContext('sources/diagrams/sample.html')?.doc.title,
        '初始标题'
      );

      writeText(
        root,
        'sources/diagrams/sample.html',
        makeHtml('更新后的标题', '更新后的正文')
      );
      manager.rebuild();
      assert.equal(
        manager.getDocContext('sources/diagrams/sample.html')?.doc.title,
        '更新后的标题'
      );

      fs.rmSync(path.join(root, 'sources/diagrams/sample.html'));
      manager.rebuild();
      assert.equal(
        manager.getDocContext('sources/diagrams/sample.html'),
        null
      );
    } finally {
      manager.close();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});