import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { createIndexFixture, removeTempKb } from './helpers/kb-fixtures';
import {
  loadMergedEnv,
  normalizeAnthropicBaseURL,
  parseEnvFile,
} from '../src/lib/kb/ai-provider';
import { extractRouteLinks, parseMarkdownDoc } from '../src/lib/kb/parser';
import { resolveSafeKbFile } from '../src/lib/kb/path-guard';
import { ReviewStore } from '../src/lib/kb/review-store';
import {
  buildLocalOpenUri,
  formatClientError,
  parseLayerParam,
  toggleLayerSelection,
} from '../src/lib/kb/ui-meta';

test('parseMarkdownDoc parses frontmatter, relative links, ignores code spans, and extracts recall blocks', () => {
  const kbRoot = '/tmp/example-mock-kb';
  const absPath = path.join(kbRoot, 'self/projects/demo-project.md');
  const raw = `---
title: 测试项目深挖
domain: ai-agent
status: evergreen
tags: [agent, memory]
sources:
  - ../../sources/courses-books/note.md
prereqs:
  - ../../wiki/demo/02-second.md
related:
  - ../../wiki/demo/01-first.md
---

# 测试项目深挖

## 1. 上下文压缩

请参考 [记忆系统](../../wiki/demo/01-first.md) 和 [越界断链](../../../outside.md)。

行内代码里的 \`TOOL_HANDLERS[block.name](**block.input)\` 不应被识别为链接。

\`\`\`markdown
[代码块假链接](../fake.md)
\`\`\`

> 我们做了一个 **双层异步压缩** 方案，把延迟从 1200ms 压到 200ms，原则是 **宁可多保留，不可遗漏**，支撑多个核心场景。

## 2. 架构流程

\`\`\`mermaid
flowchart LR
  A[输入] --> B[压缩]
\`\`\`
`;

  const doc = parseMarkdownDoc(absPath, kbRoot, raw, 1733000000000);
  assert.equal(doc.id, 'self/projects/demo-project');
  assert.equal(doc.layer, 'self');
  assert.equal(doc.domain, 'ai-agent');
  assert.equal(doc.status, 'evergreen');
  assert.equal(doc.fileUri, pathToFileURL(absPath).href);

  const resolvedTargets = doc.rawLinks
    .map((l) => l.resolvedId)
    .filter((x): x is string => Boolean(x));
  assert.ok(resolvedTargets.includes('sources/courses-books/note'));
  assert.ok(resolvedTargets.includes('wiki/demo/02-second'));
  assert.ok(resolvedTargets.includes('wiki/demo/01-first'));
  assert.equal(
    doc.rawLinks.some((l) => l.rawTarget.includes('block.input') || l.rawTarget.includes('fake.md')),
    false
  );
  assert.equal(
    doc.rawLinks.some((l) => l.rawTarget === '../../../outside.md' && l.resolvedId === null),
    true
  );

  assert.equal(doc.sections.length, 2);
  assert.equal(doc.mermaidBlocks.length, 1);
  assert.equal(doc.mermaidBlocks[0].heading, '2. 架构流程');
  assert.equal(doc.oralSegments.length, 1);
  assert.ok(doc.oralSegments[0].anchors.includes('双层异步压缩'));
  assert.ok(doc.oralSegments[0].clozeTokens.some((t) => t.text.includes('1200ms')));
});

test('extractRouteLinks accepts 0-3 space indentation and stops at the next H1/H2', () => {
  const md = `# 地图
   ## 阅读路线

   1. [A](../a.md)
  2. [B](../b.md)
     3. [嵌套](../c.md)

  ## 下一节

  1. [不应出现](../d.md)
`;
  const links = extractRouteLinks(md, 'wiki/_maps/demo.md');
  assert.deepEqual(
    links.map((link) => link.label),
    ['A', 'B']
  );

  // Four spaces are a code block in CommonMark, not the route heading.
  assert.deepEqual(
    extractRouteLinks(
      '    ## 阅读路线\n\n1. [A](../a.md)\n',
      'wiki/_maps/demo.md'
    ),
    []
  );
});

test('ReviewStore persists FSRS transitions, status overrides, and due queue atomically', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-review-test-'));
  try {
    const store = new ReviewStore(tmpDir);
    const now = new Date('2026-12-01T10:00:00Z');

    const rAgain = store.rateDocument('wiki/demo/01-first', 'again', '忘了边界', now);
    assert.equal(rAgain.record.mastery, 'gap');
    assert.equal(rAgain.record.streak, 0);

    const rGood = store.rateDocument('wiki/demo/02-second', 'good', undefined, now);
    assert.equal(rGood.record.mastery, 'strong');
    assert.ok(rGood.record.fsrsCard.scheduled_days >= 1);

    const sUpdate = store.setStatusOverride('sources/courses-books/note', 'evergreen', now);
    assert.equal(sUpdate.record.statusOverride, 'evergreen');

    const reloadedStore = new ReviewStore(tmpDir);
    const reloaded = reloadedStore.loadState();
    assert.equal(reloaded.docs['wiki/demo/01-first'].mastery, 'gap');
    assert.equal(reloaded.docs['wiki/demo/02-second'].mastery, 'strong');
    assert.equal(reloaded.docs['sources/courses-books/note'].statusOverride, 'evergreen');

    const dueIds = reloadedStore.getDueDocIds(
      ['wiki/demo/01-first', 'wiki/demo/02-second'],
      reloaded,
      now
    );
    assert.deepEqual(dueIds, ['wiki/demo/01-first']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveSafeKbFile enforces containment inside kbRoot', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-path-test-'));
  try {
    const insideFile = path.join(tmpDir, 'wiki', 'note.md');
    fs.mkdirSync(path.dirname(insideFile), { recursive: true });
    fs.writeFileSync(insideFile, '# hello', 'utf8');

    const resolved = resolveSafeKbFile(tmpDir, 'wiki/note.md');
    assert.equal(resolved, fs.realpathSync(insideFile));

    assert.equal(resolveSafeKbFile(tmpDir, '../etc/passwd'), null);
    assert.equal(resolveSafeKbFile(tmpDir, '../../.zshrc'), null);
    assert.equal(resolveSafeKbFile(tmpDir, '/etc/passwd'), null);
    assert.equal(resolveSafeKbFile(tmpDir, 'wiki/missing.md'), null);
    assert.equal(resolveSafeKbFile(tmpDir, 'wiki/note.md\0'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('KbIndexManager indexes a fixture KB with 0 broken links, 0 orphans, and full search', () => {
  const kbRoot = createIndexFixture();
  try {
    const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
    const corpus = manager.getCorpus();

    assert.equal(corpus.docs.length, 48);
    assert.equal(corpus.brokenLinks.length, 0);
    assert.equal(corpus.health.orphanDocs.length, 0);

    const layers = new Set(corpus.docs.map((d) => d.layer));
    assert.deepEqual(new Set(['sources', 'wiki', 'self', 'spaces']), layers);
    assert.ok(corpus.edges.length > 0);

    const memHits = manager.search('示例').map((h) => h.id);
    assert.ok(memHits.includes('wiki/demo/wiki-01'));
    const stockHits = manager.search('库存').map((h) => h.id);
    assert.ok(stockHits.includes('self/projects/orion-inventory-sync'));

    const boardHits = manager.search('板书').map((h) => h.id);
    assert.ok(boardHits.includes('self/projects/orion-live-dashboard'));
    assert.ok(boardHits.includes('self/projects/orion-project-walkthrough'));

    const novaHits = manager.search('Nova').map((h) => h.id);
    assert.ok(novaHits.includes('self/projects/nova-project-walkthrough'));

    const atlasHits = manager.search('Atlas').map((h) => h.id);
    assert.ok(atlasHits.includes('self/projects/atlas-platform-walkthrough'));
    manager.close();
  } finally {
    removeTempKb(kbRoot);
  }
});

test('normalizeAnthropicBaseURL appends /v1 when missing', () => {
  assert.equal(
    normalizeAnthropicBaseURL('https://dashscope.aliyuncs.com/apps/anthropic'),
    'https://dashscope.aliyuncs.com/apps/anthropic/v1'
  );
  assert.equal(
    normalizeAnthropicBaseURL('https://dashscope.aliyuncs.com/apps/anthropic/'),
    'https://dashscope.aliyuncs.com/apps/anthropic/v1'
  );
  assert.equal(
    normalizeAnthropicBaseURL('https://api.anthropic.com/v1'),
    'https://api.anthropic.com/v1'
  );
});

test('parseEnvFile and loadMergedEnv dynamically read .env.local without restart', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-env-test-'));
  try {
    const appDir = path.join(tmpDir, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(
      path.join(appDir, '.env.local'),
      'AI_PROVIDER=anthropic\nOPENAI_MODEL="qwen-max" # comment\nexport OPEN_FILE_MODE=cursor\n',
      'utf8'
    );
    const parsed = parseEnvFile(path.join(appDir, '.env.local'));
    assert.equal(parsed.AI_PROVIDER, 'anthropic');
    assert.equal(parsed.OPENAI_MODEL, 'qwen-max');
    assert.equal(parsed.OPEN_FILE_MODE, 'cursor');

    const merged = loadMergedEnv(appDir, tmpDir);
    assert.equal(merged.AI_PROVIDER, 'anthropic');
    assert.equal(merged.OPEN_FILE_MODE, 'cursor');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('formatClientError sanitizes HTML 404 pages and parses JSON errors', () => {
  const htmlErr =
    '<!DOCTYPE html><html><head><title>404: This page could not be found.</title></head><body>HUGE</body></html>';
  const formattedHtml = formatClientError(new Error(htmlErr));
  assert.equal(formattedHtml.includes('<!DOCTYPE'), false);
  assert.ok(formattedHtml.includes('404: This page could not be found.'));

  const jsonErr = JSON.stringify({ error: 'API Key 无效' });
  assert.equal(formatClientError(jsonErr), 'API Key 无效');
});

test('buildLocalOpenUri formats URIs for file, cursor, orca, and vscode', () => {
  const rawPath = '/path/to/kb/wiki/note.md';
  assert.equal(buildLocalOpenUri('file', rawPath), `file://${rawPath}`);
  assert.equal(buildLocalOpenUri('cursor', `file://${rawPath}`), `cursor://file${rawPath}`);
  assert.equal(buildLocalOpenUri('orca', rawPath), `orca://file${rawPath}`);
  assert.equal(buildLocalOpenUri('vscode', rawPath), `vscode://file${rawPath}`);
});

test('parseLayerParam parses single/comma-separated layers and normalizes all-4 or invalid params', () => {
  assert.deepEqual(parseLayerParam(null), []);
  assert.deepEqual(parseLayerParam('all'), []);
  assert.deepEqual(parseLayerParam('wiki'), ['wiki']);
  assert.deepEqual(parseLayerParam('wiki,self'), ['wiki', 'self']);
  assert.deepEqual(parseLayerParam(' wiki , bogus , wiki , self , all '), [
    'wiki',
    'self',
  ]);
  assert.deepEqual(parseLayerParam('sources,wiki,self,spaces'), []);
});

test('toggleLayerSelection supports multi-select and normalizes empty/full selection to all', () => {
  let state = toggleLayerSelection([], 'wiki');
  assert.deepEqual(state, ['wiki']);

  state = toggleLayerSelection(state, 'self');
  assert.deepEqual(state, ['wiki', 'self']);

  state = toggleLayerSelection(state, 'sources');
  assert.deepEqual(state, ['wiki', 'self', 'sources']);

  // Removing one keeps remaining
  state = toggleLayerSelection(state, 'self');
  assert.deepEqual(state, ['wiki', 'sources']);

  // Selecting remaining layers until all 4 are active normalizes back to [] (all)
  state = toggleLayerSelection(state, 'self');
  state = toggleLayerSelection(state, 'spaces');
  assert.deepEqual(state, []);

  // Removing the last selected layer also returns [] (all)
  assert.deepEqual(toggleLayerSelection(['wiki'], 'wiki'), []);
});

test('KbIndexManager and ReviewStore strictly isolate studio/ production packets and .kb/studio-* sidecars', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-isolation-'));
  try {
    const templatesDir = path.resolve(process.cwd(), 'doc-templates');
    const templateMappings = [
      ['07-studio-brief.template.md', '00-brief.md'],
      ['08-studio-article.template.md', '01-article.md'],
      ['09-studio-video-script.template.md', '02-video-script.md'],
      ['10-studio-derivatives.template.md', '03-derivatives.md'],
    ] as const;

    // Minimal 4-layer KB corpus
    const files: Record<string, string> = {
      'sources/courses-books/sample-source.md': `---
title: Sample Source Note
domain: ai-agent
status: evergreen
tags: [source]
---

# Sample Source Note
`,
      'wiki/demo/01-sample-topic.md': `---
title: Sample Wiki Topic
domain: ai-agent
status: evergreen
tags: [agent]
sources:
  - ../../sources/courses-books/sample-source.md
related:
  - ../../self/projects/sample-project.md
---

# Sample Wiki Topic

CoreLayerAnchorToken is indexed cleanly.
`,
      'self/projects/sample-project.md': `---
title: Sample Self Project
domain: ai-agent
status: evergreen
tags: [project]
related:
  - ../../wiki/demo/01-sample-topic.md
---

# Sample Self Project
`,
      'spaces/sample-sprint.md': `---
title: Sample Sprint
domain: ai-agent
status: evergreen
tags: [sprint]
related:
  - ../wiki/demo/01-sample-topic.md
---

# Sample Sprint
`,
    };

    for (const [relPath, content] of Object.entries(files)) {
      const absPath = path.join(tmpDir, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content, 'utf8');
    }

    // Copy all 4 Studio templates into studio/sample-topic/
    const studioTopicDir = path.join(tmpDir, 'studio', 'sample-topic');
    fs.mkdirSync(studioTopicDir, { recursive: true });
    for (const [templateName, targetName] of templateMappings) {
      const templatePath = path.join(templatesDir, templateName);
      assert.equal(fs.existsSync(templatePath), true, `Missing studio template: ${templateName}`);
      fs.copyFileSync(templatePath, path.join(studioTopicDir, targetName));
    }

    // Write Studio sidecar state, session, and local configs under .kb/
    const kbDir = path.join(tmpDir, '.kb');
    fs.mkdirSync(path.join(kbDir, 'studio-sessions'), { recursive: true });
    fs.writeFileSync(
      path.join(kbDir, 'studio-state.json'),
      JSON.stringify({ version: 1, packets: { 'sample-topic': { stage: 'video-scripting' } } }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(kbDir, 'studio-sessions', 'sample.json'),
      JSON.stringify({ slug: 'sample-topic', rehearsedScenes: ['s01'] }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(kbDir, 'studio-redaction.local.json'),
      JSON.stringify({ blocked_terms: ['PLACEHOLDER_CORP'], alias_map: {}, sensitive_patterns: [], project_policies: {} }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(kbDir, 'studio-config.local.json'),
      JSON.stringify({ workspaceRoot: '/tmp/placeholder-studio-workspace', overrides: {} }, null, 2),
      'utf8'
    );

    const manager = new KbIndexManager(tmpDir, { watchEnabled: false });
    const corpus = manager.getCorpus();
    const reviewStore = new ReviewStore(tmpDir);

    assert.equal(corpus.docs.length, 4);
    assert.equal(
      corpus.docs.some((d) => d.id.startsWith('studio/') || d.relPath.startsWith('studio/')),
      false
    );
    assert.equal(corpus.brokenLinks.length, 0);
    assert.equal(corpus.health.undigestedSources.length, 0);
    assert.equal(corpus.health.wikiMissingSelf.length, 0);
    assert.equal(corpus.health.orphanDocs.length, 0);
    assert.equal(corpus.health.staleDocs.length, 0);
    assert.equal(corpus.health.brokenLinks.length, 0);

    for (const query of ['redaction_profile', 'studio:scene', 'visual', 'derivatives', 'sample-topic']) {
      const hits = manager.search(query);
      assert.equal(
        hits.some((h) => h.id.startsWith('studio/')),
        false,
        `studio/ leaked into search results for "${query}"`
      );
    }
    assert.ok(manager.search('CoreLayerAnchorToken').some((h) => h.id === 'wiki/demo/01-sample-topic'));

    const state = reviewStore.loadState();
    const dueIds = reviewStore.getDueDocIds(
      corpus.docs.map((d) => d.id),
      state,
      new Date('2026-12-02T12:00:00Z')
    );
    assert.equal(dueIds.some((id) => id.startsWith('studio/')), false);
    assert.equal(corpus.dueIds.some((id) => id.startsWith('studio/')), false);
    assert.equal(
      Object.keys(state.docs).some((id) => id.startsWith('studio/')),
      false
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
