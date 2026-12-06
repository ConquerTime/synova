import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import { createStudioCorpusGetHandler } from '../src/lib/studio/http-handlers';
import type { StudioCorpusPayload } from '../src/lib/studio/types';
import { createStudioFixture, removeTempKb } from './helpers/kb-fixtures';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');
const TEMPLATES_DIR = path.join(APP_ROOT, 'doc-templates');

test('GET /api/studio/corpus handles missing studio/ directory cleanly and avoids touching review/interview state', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-empty-'));
  try {
    fs.mkdirSync(path.join(tmpKb, 'wiki', 'demo'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'self', 'projects'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'sources', 'articles'), { recursive: true });

    fs.writeFileSync(
      path.join(tmpKb, 'wiki', 'demo', '01-first.md'),
      `---
title: Agent 记忆基础
domain: ai-agent
status: evergreen
---
# Agent 记忆基础
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpKb, 'self', 'projects', 'orion-inventory-sync.md'),
      `---
title: Orion 库存同步
domain: ai-agent
status: evergreen
related:
  - ../../wiki/demo/01-first.md
---
# Orion 记忆实战
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpKb, 'sources', 'articles', 'mem-ref.md'),
      `---
title: Memory Reference
domain: ai-agent
status: evergreen
---
# Memory Reference
`,
      'utf8'
    );

    const manager = new StudioCorpusManager(tmpKb);
    const handler = createStudioCorpusGetHandler({
      getCorpusManager: () => manager,
    });

    const response = await handler();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');

    const payload = (await response.json()) as StudioCorpusPayload;
    assert.equal(payload.packets.length, 0);
    assert.equal(payload.radar.domainMatrix.length, 1);
    const aiRow = payload.radar.domainMatrix[0];
    assert.equal(aiRow.domain, 'ai-agent');
    assert.equal(aiRow.evergreenWikiCount, 1);
    assert.equal(aiRow.selfProjectsCount, 1);
    assert.equal(aiRow.sourcesCount, 1);
    assert.equal(aiRow.opportunityStatus, 'unshipped-moat');

    assert.equal(payload.radar.unshippedMoatQueue.length, 1);
    assert.equal(payload.radar.unshippedMoatQueue[0].docId, 'self/projects/orion-inventory-sync');
    assert.ok(
      payload.radar.unshippedMoatQueue[0].preselectedDocIds.includes('self/projects/orion-inventory-sync')
    );
    assert.ok(
      payload.radar.unshippedMoatQueue[0].preselectedDocIds.includes('wiki/demo/01-first')
    );
    assert.equal(payload.radar.articlePendingVideoQueue.length, 0);

    // Must never create .kb/review-state.json or .kb/interview-*
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'review-state.json')), false);
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'interview-state.json')), false);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('StudioCorpusManager applies non-empty reviewOverrides without a kbManager', () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-overrides-'));
  try {
    fs.mkdirSync(path.join(tmpKb, 'wiki', 'demo'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpKb, 'wiki', 'demo', '01-first.md'),
      `---
title: Agent 记忆基础
domain: ai-agent
status: evergreen
---
# Agent 记忆基础
`,
      'utf8'
    );

    const manager = new StudioCorpusManager(tmpKb, {
      reviewOverrides: { 'wiki/demo/01-first': 'digesting' },
    });
    const payload = manager.getPayload();
    const row = payload.radar.domainMatrix.find((r) => r.domain === 'ai-agent');
    assert.ok(row);
    assert.equal(row.totalWikiCount, 1);
    assert.equal(row.evergreenWikiCount, 0);
    assert.equal(row.opportunityStatus, 'accumulating');
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('GET /api/studio/corpus parses Phase 1 templates end-to-end and builds OpportunityRadar queues & domain matrix', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-templates-'));
  try {
    // 4-layer KB docs matching 07-studio-brief.template.md + an unshipped moat in ai-agent
    const kbFiles: Record<string, string> = {
      'wiki/example-domain/01-sample-topic.md': `---
title: 三层记忆基础理论
domain: example-domain
status: evergreen
---
# 三层记忆基础理论
工作记忆、情节记忆与语义记忆的拆分方式。
`,
      'self/projects/sample-project-walkthrough.md': `---
title: 示例实战项目复盘
domain: example-domain
status: evergreen
related:
  - ../../wiki/example-domain/01-sample-topic.md
---
# 示例实战项目复盘
真实上下文压缩工程落盘。
`,
      'sources/courses-books/sample-reference.md': `---
title: Sample Reference Note
domain: example-domain
status: evergreen
---
# Sample Reference Note
`,
      'wiki/demo/01-first.md': `---
title: Agent 记忆系统
domain: ai-agent
status: evergreen
---
# Agent 记忆系统
`,
      'self/projects/unshipped-moat.md': `---
title: 未外发高壁垒实战项目
domain: ai-agent
status: evergreen
related:
  - ../../wiki/demo/01-first.md
---
# 未外发高壁垒实战项目
`,
      'wiki/demo-go/01-syntax.md': `---
title: 示例基础语法
domain: go
status: inbox
---
# 示例基础语法
`,
    };

    for (const [relPath, content] of Object.entries(kbFiles)) {
      const absPath = path.join(tmpKb, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content, 'utf8');
    }

    // Copy Phase 1 templates into studio/sample-topic/
    const sampleTopicDir = path.join(tmpKb, 'studio', 'sample-topic');
    fs.mkdirSync(sampleTopicDir, { recursive: true });
    const templateMap: Array<[string, string]> = [
      ['07-studio-brief.template.md', '00-brief.md'],
      ['08-studio-article.template.md', '01-article.md'],
      ['09-studio-video-script.template.md', '02-video-script.md'],
      ['10-studio-derivatives.template.md', '03-derivatives.md'],
    ];
    for (const [srcName, dstName] of templateMap) {
      fs.copyFileSync(path.join(TEMPLATES_DIR, srcName), path.join(sampleTopicDir, dstName));
    }

    // Second packet: article ready, missing 02-video-script.md
    const articlePendingDir = path.join(tmpKb, 'studio', 'article-pending');
    fs.mkdirSync(articlePendingDir, { recursive: true });
    fs.writeFileSync(
      path.join(articlePendingDir, '00-brief.md'),
      `---
title: 长文待转视频示例
slug: article-pending
stage: article
redaction_profile: generalized
based_on:
  - ../../wiki/demo/01-first.md
workspace:
  subpath: article-pending
  tracks: [video, demo]
external_urls:
  wechat: https://mp.weixin.qq.com/s/example
---
# 长文待转视频示例
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(articlePendingDir, '01-article.md'),
      `---
title: 长文待转视频示例
---
# 长文待转视频示例

## 一、背景与边界

这是一段足够长且包含代码块的实质性技术长文母稿，用于验证长文待转视频队列是否能准确识别。

\`\`\`ts
export const ready = true;
\`\`\`
`,
      'utf8'
    );

    const manager = new StudioCorpusManager(tmpKb);
    const handler = createStudioCorpusGetHandler({
      getCorpusManager: () => manager,
    });
    const res = await handler();
    assert.equal(res.status, 200);

    const payload = (await res.json()) as StudioCorpusPayload;
    assert.equal(payload.packets.length, 2);

    const samplePkt = payload.packets.find((p) => p.slug === 'sample-topic');
    assert.ok(samplePkt, 'expected studio/sample-topic packet');
    assert.equal(samplePkt.briefSlug, 'YYYY-MM-sample-topic');
    assert.equal(samplePkt.title, '【示例选题】为什么多数 Agent 记忆系统越用越慢');
    assert.equal(samplePkt.stage, 'brief');
    assert.equal(samplePkt.redactionProfile, 'strict');
    assert.deepEqual(
      samplePkt.basedOnDocIds.sort(),
      [
        'self/projects/sample-project-walkthrough',
        'sources/courses-books/sample-reference',
        'wiki/example-domain/01-sample-topic',
      ]
    );
    assert.equal(samplePkt.brokenBasedOn.length, 0);
    assert.equal(samplePkt.workspace.subpath, 'YYYY-MM-sample-topic');
    assert.deepEqual(samplePkt.workspace.tracks, ['video']);
    assert.equal(samplePkt.workspacePathValid, true);
    assert.equal(samplePkt.files.article.exists, true);
    assert.equal(samplePkt.files.article.mermaidCount, 2);
    assert.equal(samplePkt.files.article.codeBlockCount, 1);
    assert.equal(samplePkt.files.article.headings.length, 4);
    assert.equal(samplePkt.files.videoScript.exists, true);
    assert.equal(samplePkt.sceneCount, 3);
    assert.equal(samplePkt.targetTotalSec, 78);
    assert.equal(samplePkt.files.derivatives.exists, true);

    const pendingPkt = payload.packets.find((p) => p.slug === 'article-pending');
    assert.ok(pendingPkt, 'expected studio/article-pending packet');
    assert.equal(pendingPkt.stage, 'article');
    assert.equal(pendingPkt.redactionProfile, 'generalized');
    assert.deepEqual(pendingPkt.workspace.tracks, ['video', 'demo']);
    assert.equal(pendingPkt.externalUrls.wechat, 'https://mp.weixin.qq.com/s/example');
    assert.equal(pendingPkt.files.article.hasSubstantiveContent, true);
    assert.equal(pendingPkt.files.videoScript.exists, false);

    // OpportunityRadar domain matrix
    const exampleDomainRow = payload.radar.domainMatrix.find(
      (r) => r.domain === 'example-domain'
    );
    assert.ok(exampleDomainRow);
    assert.equal(exampleDomainRow.evergreenWikiCount, 1);
    assert.equal(exampleDomainRow.selfProjectsCount, 1);
    assert.equal(exampleDomainRow.sourcesCount, 1);
    assert.equal(exampleDomainRow.linkedPackets.length, 1);
    assert.equal(exampleDomainRow.opportunityStatus, 'in-production');

    const goRow = payload.radar.domainMatrix.find((r) => r.domain === 'go');
    assert.ok(goRow);
    assert.equal(goRow.evergreenWikiCount, 0);
    assert.equal(goRow.selfProjectsCount, 0);
    assert.equal(goRow.opportunityStatus, 'accumulating');

    // Queue 1: unshippedMoatQueue includes unshipped-moat and excludes already-linked sample-project-walkthrough
    assert.deepEqual(
      payload.radar.unshippedMoatQueue.map((q) => q.docId),
      ['self/projects/unshipped-moat']
    );
    assert.ok(
      payload.radar.unshippedMoatQueue[0].preselectedDocIds.includes(
        'wiki/demo/01-first'
      )
    );

    // Queue 2: articlePendingVideoQueue includes article-pending (missing script) & sample-topic (stage brief)
    const pendingSlugs = payload.radar.articlePendingVideoQueue.map((q) => q.slug);
    assert.ok(pendingSlugs.includes('article-pending'));
    assert.ok(pendingSlugs.includes('sample-topic'));
    const articlePendingItem = payload.radar.articlePendingVideoQueue.find(
      (q) => q.slug === 'article-pending'
    );
    assert.equal(articlePendingItem?.hasVideoScript, false);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('GET /api/studio/corpus hot-syncs on atomic temp+rename updates, validates workspace subpath, and ignores outside symlinks', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-hotsync-'));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-outside-'));
  try {
    fs.mkdirSync(path.join(tmpKb, 'wiki', 'demo'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'self', 'projects'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'sources', 'courses-books'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'studio', 'sample-topic'), { recursive: true });

    fs.writeFileSync(
      path.join(tmpKb, 'wiki', 'demo', '01-sample-topic.md'),
      `---
title: Sample Topic
domain: ai-agent
status: evergreen
---
# Sample Topic
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpKb, 'self', 'projects', 'sample-project.md'),
      `---
title: Sample Project
domain: ai-agent
status: evergreen
---
# Sample Project
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpKb, 'self', 'projects', 'unlinked-moat.md'),
      `---
title: Unlinked Moat
domain: ai-agent
status: evergreen
---
# Unlinked Moat
`,
      'utf8'
    );

    // Place a brief + article + script with stage: brief initially
    const briefPath = path.join(tmpKb, 'studio', 'sample-topic', '00-brief.md');
    fs.writeFileSync(
      briefPath,
      `---
title: 热同步测试选题
slug: sample-topic
stage: brief
redaction_profile: strict
based_on:
  - ../../wiki/demo/01-sample-topic.md
  - ../../self/projects/sample-project.md
workspace:
  subpath: sample-topic
  tracks: [video]
---
# 热同步测试选题
`,
      'utf8'
    );
    fs.copyFileSync(
      path.join(TEMPLATES_DIR, '08-studio-article.template.md'),
      path.join(tmpKb, 'studio', 'sample-topic', '01-article.md')
    );
    fs.copyFileSync(
      path.join(TEMPLATES_DIR, '09-studio-video-script.template.md'),
      path.join(tmpKb, 'studio', 'sample-topic', '02-video-script.md')
    );

    // Create a symlink inside studio/ pointing outside tmpKb — must NEVER be followed
    fs.writeFileSync(
      path.join(outsideDir, '00-brief.md'),
      `---
title: Should Never Be Indexed
slug: symlinked-escape
stage: published
---
# Should Never Be Indexed
`,
      'utf8'
    );
    fs.symlinkSync(outsideDir, path.join(tmpKb, 'studio', 'symlinked-escape'));

    // Inject KbIndexManager with watchEnabled: false to verify coordinated rebuild without chokidar
    const kbManager = new KbIndexManager(tmpKb, { watchEnabled: false });
    const manager = new StudioCorpusManager(tmpKb, { kbManager });
    const handler = createStudioCorpusGetHandler({
      getCorpusManager: () => manager,
    });

    const res1 = await handler();
    const payload1 = (await res1.json()) as StudioCorpusPayload;
    assert.equal(payload1.packets.length, 1);
    assert.equal(payload1.packets[0].stage, 'brief');
    assert.equal(
      payload1.packets.some((p) => p.slug === 'symlinked-escape'),
      false,
      'must ignore symlinks pointing outside kbRoot'
    );
    assert.deepEqual(
      payload1.radar.unshippedMoatQueue.map((q) => q.docId),
      ['self/projects/unlinked-moat']
    );
    assert.deepEqual(
      payload1.radar.articlePendingVideoQueue.map((q) => q.slug),
      ['sample-topic']
    );

    // Second GET without changes keeps same generatedAt cache
    const res2 = await handler();
    const payload2 = (await res2.json()) as StudioCorpusPayload;
    assert.equal(payload2.generatedAt, payload1.generatedAt);

    // Atomic temp + rename update to 00-brief.md: advance stage -> video-scripting & link unlinked-moat
    const tmpBrief = path.join(tmpKb, 'studio', 'sample-topic', '.00-brief.md.tmp');
    fs.writeFileSync(
      tmpBrief,
      `---
title: 热同步测试选题（已推进）
slug: sample-topic
stage: video-scripting
redaction_profile: strict
based_on:
  - ../../wiki/demo/01-sample-topic.md
  - ../../self/projects/sample-project.md
  - ../../self/projects/unlinked-moat.md
workspace:
  subpath: sample-topic
  tracks: [video]
---
# 热同步测试选题（已推进）
`,
      'utf8'
    );
    fs.renameSync(tmpBrief, briefPath);

    // Atomic creation of a second packet with unsafe workspace.subpath + a new KB moat doc
    const unsafeDir = path.join(tmpKb, 'studio', 'unsafe-ws');
    fs.mkdirSync(unsafeDir, { recursive: true });
    const tmpUnsafe = path.join(unsafeDir, '.00-brief.md.tmp');
    fs.writeFileSync(
      tmpUnsafe,
      `---
title: 非法工作区路径校验
slug: unsafe-ws
stage: idea
workspace:
  subpath: ../escape-root
  tracks: [video]
---
# 非法工作区路径校验
`,
      'utf8'
    );
    fs.renameSync(tmpUnsafe, path.join(unsafeDir, '00-brief.md'));

    const tmpNewMoat = path.join(tmpKb, 'self', 'projects', '.new-moat.md.tmp');
    fs.writeFileSync(
      tmpNewMoat,
      `---
title: 新沉淀个人实战项目
domain: ai-agent
status: evergreen
---
# 新沉淀个人实战项目
`,
      'utf8'
    );
    fs.renameSync(tmpNewMoat, path.join(tmpKb, 'self', 'projects', 'new-moat.md'));

    // Next HTTP GET auto-syncs without calling any internal invalidation method
    const res3 = await handler();
    const payload3 = (await res3.json()) as StudioCorpusPayload;
    assert.notEqual(payload3.generatedAt, payload1.generatedAt);
    assert.equal(payload3.packets.length, 2);

    const updatedSample = payload3.packets.find((p) => p.slug === 'sample-topic');
    assert.equal(updatedSample?.title, '热同步测试选题（已推进）');
    assert.equal(updatedSample?.stage, 'video-scripting');
    assert.ok(updatedSample?.basedOnDocIds.includes('self/projects/unlinked-moat'));

    const unsafePkt = payload3.packets.find((p) => p.slug === 'unsafe-ws');
    assert.equal(unsafePkt?.workspacePathValid, false);

    // sample-topic advanced to video-scripting with scenes, so articlePendingVideoQueue clears
    assert.equal(payload3.radar.articlePendingVideoQueue.length, 0);

    // unlinked-moat is now linked, while atomically added new-moat appears in unshippedMoatQueue
    assert.deepEqual(
      payload3.radar.unshippedMoatQueue.map((q) => q.docId),
      ['self/projects/new-moat']
    );
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('GET /api/studio/corpus aggregates a fixture OpportunityRadar and detects broken based_on paths', async () => {
  const fixtureKb = createStudioFixture();
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-broken-'));
  try {
    // Inject empty review overrides so this assertion reads Markdown frontmatter only;
    // a developer's local `.kb/review-state.json` must not flip the expected counts.
    const fixtureManager = new StudioCorpusManager(fixtureKb, { reviewOverrides: {} });
    const fixtureHandler = createStudioCorpusGetHandler({
      getCorpusManager: () => fixtureManager,
    });

    const res = await fixtureHandler();
    assert.equal(res.status, 200);
    const payload = (await res.json()) as StudioCorpusPayload;

    const aiAgentRow = payload.radar.domainMatrix.find((r) => r.domain === 'ai-agent');
    const fullstackRow = payload.radar.domainMatrix.find(
      (r) => r.domain === 'frontend-fullstack'
    );
    const goRow = payload.radar.domainMatrix.find((r) => r.domain === 'go');
    assert.ok(
      aiAgentRow &&
        aiAgentRow.evergreenWikiCount >= 8 &&
        aiAgentRow.selfProjectsCount >= 4
    );
    assert.ok(
      fullstackRow &&
        fullstackRow.evergreenWikiCount >= 10 &&
        fullstackRow.selfProjectsCount >= 2
    );
    assert.ok(
      goRow && goRow.evergreenWikiCount === 0 && goRow.opportunityStatus === 'accumulating'
    );

    const moatIds = new Set(payload.radar.unshippedMoatQueue.map((q) => q.docId));
    assert.equal(moatIds.has('self/projects/index'), false, 'index.md must not be listed as moat');
    assert.ok(moatIds.has('self/projects/orion-inventory-sync'));
    assert.ok(moatIds.has('self/projects/nova-project-walkthrough'));
    assert.ok(moatIds.has('self/projects/atlas-platform-walkthrough'));

    // Isolated broken based_on test
    fs.mkdirSync(path.join(tmpKb, 'studio', 'broken-links'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpKb, 'studio', 'broken-links', '00-brief.md'),
      `---
title: Broken Link Test
slug: broken-links
stage: brief
based_on:
  - ../../wiki/non-existent.md
  - ../../../outside-repo.md
workspace:
  subpath: /absolute/bad/path
  tracks: [video]
---
# Broken Link Test
`,
      'utf8'
    );
    const manager = new StudioCorpusManager(tmpKb);
    const brokenPayload = manager.getPayload();
    assert.equal(brokenPayload.packets.length, 1);
    assert.deepEqual(brokenPayload.packets[0].brokenBasedOn, [
      '../../wiki/non-existent.md',
      '../../../outside-repo.md',
    ]);
    assert.equal(brokenPayload.packets[0].basedOnDocIds.length, 0);
    assert.equal(brokenPayload.packets[0].workspacePathValid, false);
  } finally {
    removeTempKb(fixtureKb);
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
