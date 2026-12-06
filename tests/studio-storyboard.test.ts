import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import { createStudioCorpusGetHandler } from '../src/lib/studio/http-handlers';
import type { StudioCorpusPayload } from '../src/lib/studio/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');
const TEMPLATES_DIR = path.join(APP_ROOT, 'doc-templates');

function setupSamplePacket(tmpKb: string, slug = 'sample-topic') {
  const dir = path.join(tmpKb, 'studio', slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(TEMPLATES_DIR, '07-studio-brief.template.md'), path.join(dir, '00-brief.md'));
  fs.copyFileSync(path.join(TEMPLATES_DIR, '08-studio-article.template.md'), path.join(dir, '01-article.md'));
  fs.copyFileSync(
    path.join(TEMPLATES_DIR, '09-studio-video-script.template.md'),
    path.join(dir, '02-video-script.md')
  );
  return dir;
}

test('GET /api/studio/corpus parses 01-article.md asset pool, 02-video-script.md dual-track scenes, and asset claims from Phase 1 templates', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-storyboard-'));
  try {
    setupSamplePacket(tmpKb);

    const manager = new StudioCorpusManager(tmpKb);
    const handler = createStudioCorpusGetHandler({
      getCorpusManager: () => manager,
    });

    const res = await handler();
    assert.equal(res.status, 200);
    const payload = (await res.json()) as StudioCorpusPayload;
    assert.equal(payload.packets.length, 1);

    const pkt = payload.packets[0];
    assert.ok(pkt.storyboard, 'expected storyboard to be populated on StudioPacketSummary');
    const sb = pkt.storyboard!;

    // 1. Article asset pool (4 sections, 2 mermaid, 1 code)
    const sectionAssets = sb.articleAssets.filter((a) => a.kind === 'section');
    const mermaidAssets = sb.articleAssets.filter((a) => a.kind === 'mermaid');
    const codeAssets = sb.articleAssets.filter((a) => a.kind === 'code');

    assert.equal(sectionAssets.length, 4);
    assert.equal(mermaidAssets.length, 2);
    assert.equal(codeAssets.length, 1);

    assert.deepEqual(
      sectionAssets.map((a) => a.assetId),
      [
        '01-article.md#一问题现场',
        '01-article.md#二三层记忆衰减',
        '01-article.md#三关键实现与降级边界',
        '01-article.md#选型对比与适用边界',
      ]
    );
    assert.equal(mermaidAssets[0].assetId, '01-article.md#mermaid-1');
    assert.equal(mermaidAssets[0].title, '单池混装导致的检索污染链路');
    assert.match(mermaidAssets[0].hash, /^[a-f0-9]{64}$/);
    assert.ok(mermaidAssets[0].lineStart < mermaidAssets[0].lineEnd);

    assert.equal(mermaidAssets[1].assetId, '01-article.md#mermaid-2');
    assert.equal(mermaidAssets[1].title, '三层记忆分流与衰减控制');
    assert.match(mermaidAssets[1].hash, /^[a-f0-9]{64}$/);

    assert.equal(codeAssets[0].assetId, '01-article.md#code-1');
    assert.equal(codeAssets[0].title, '带降级保护的记忆组装示例');
    assert.equal(codeAssets[0].language, 'typescript');
    assert.ok(codeAssets[0].content.includes('export function buildSafeContext'));
    assert.match(codeAssets[0].hash, /^[a-f0-9]{64}$/);

    // 2. Dual-track Scene specs
    assert.equal(sb.scenes.length, 3);

    const s01 = sb.scenes[0];
    assert.equal(s01.id, 's01');
    assert.equal(s01.type, 'hook-card');
    assert.equal(s01.articleRef, '01-article.md#一问题现场');
    assert.equal(s01.targetSec, 18);
    assert.ok(s01.estimatedSec >= 10 && s01.estimatedSec <= 35, `unexpected estimatedSec ${s01.estimatedSec}`);
    assert.deepEqual(s01.anchors, [
      '检索噪音越来越大，回答反而开始跑偏',
      '三种完全不同生命周期的数据',
    ]);
    assert.equal(s01.visual.layout, 'title-hook-diagram');
    assert.equal(s01.visual.sourceAsset, '01-article.md#mermaid-1');
    assert.equal(s01.visual.codeHighlight, null);
    assert.equal(s01.visual.audioSfx, 'subtle-pop-intro');
    assert.equal(s01.visual.steps.length, 3);
    assert.deepEqual(
      {
        at: s01.visual.steps[0].at,
        action: s01.visual.steps[0].action,
        target: s01.visual.steps[0].target,
      },
      {
        at: '0s',
        action: 'show_title',
        target: '向量库越堆越慢的真正原因',
      }
    );
    assert.equal(s01.upstreamDrifted, false);

    const s02 = sb.scenes[1];
    assert.equal(s02.id, 's02');
    assert.equal(s02.type, 'diagram-step');
    assert.equal(s02.articleRef, '01-article.md#二三层记忆衰减');
    assert.equal(s02.visual.sourceAsset, '01-article.md#mermaid-2');
    assert.deepEqual(s02.visual.steps[1].target, ['接入层', '编排层', '对账层']);
    assert.equal(s02.upstreamDrifted, false);

    const s03 = sb.scenes[2];
    assert.equal(s03.id, 's03');
    assert.equal(s03.type, 'code-walkthrough');
    assert.equal(s03.articleRef, '01-article.md#三关键实现与降级边界');
    assert.equal(s03.visual.sourceAsset, '01-article.md#code-1');
    assert.equal(s03.visual.codeHighlight, 'L8-L14');
    assert.equal(s03.visual.audioSfx, 'soft-keystroke');
    assert.equal(s03.upstreamDrifted, false);

    // 3. Asset claim tracking
    const claimById = new Map(sb.assetClaims.map((c) => [c.assetId, c]));
    assert.equal(claimById.get('01-article.md#mermaid-1')?.claimed, true);
    assert.deepEqual(claimById.get('01-article.md#mermaid-1')?.claimedBySceneIds, ['s01']);
    assert.equal(claimById.get('01-article.md#mermaid-2')?.claimed, true);
    assert.deepEqual(claimById.get('01-article.md#mermaid-2')?.claimedBySceneIds, ['s02']);
    assert.equal(claimById.get('01-article.md#code-1')?.claimed, true);
    assert.deepEqual(claimById.get('01-article.md#code-1')?.claimedBySceneIds, ['s03']);
    assert.equal(claimById.get('01-article.md#一问题现场')?.claimed, true);
    assert.deepEqual(claimById.get('01-article.md#一问题现场')?.claimedBySceneIds, ['s01']);

    assert.equal(claimById.get('01-article.md#选型对比与适用边界')?.claimed, false);
    assert.deepEqual(claimById.get('01-article.md#选型对比与适用边界')?.claimedBySceneIds, []);
    assert.ok(sb.unclaimedAssetIds.includes('01-article.md#选型对比与适用边界'));

    assert.deepEqual(sb.brokenAssetRefs, []);
    assert.equal(sb.hasUpstreamDrift, false);
    assert.equal(sb.targetTotalSec, 78);
    assert.ok(sb.estimatedTotalSec > 0);
    assert.match(sb.scriptSourceHash, /^[a-f0-9]{64}$/);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('GET /api/studio/corpus detects upstream drift on edited Mermaid/code blocks across hot-sync reloads while keeping unrelated scenes clean', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-drift-hotsync-'));
  try {
    const dir = setupSamplePacket(tmpKb);
    const articlePath = path.join(dir, '01-article.md');
    const scriptPath = path.join(dir, '02-video-script.md');
    const originalArticle = fs.readFileSync(articlePath, 'utf8');
    const originalScript = fs.readFileSync(scriptPath, 'utf8');

    const manager = new StudioCorpusManager(tmpKb);
    const handler = createStudioCorpusGetHandler({
      getCorpusManager: () => manager,
    });

    // Load 1: baseline captured cleanly
    const res1 = await handler();
    const payload1 = (await res1.json()) as StudioCorpusPayload;
    const sb1 = payload1.packets[0].storyboard!;
    assert.equal(sb1.hasUpstreamDrift, false);
    const initialSourceHash = sb1.scriptSourceHash;
    const initialMermaid1Hash = sb1.articleAssetHashes['01-article.md#mermaid-1'];
    const initialCode1Hash = sb1.articleAssetHashes['01-article.md#code-1'];

    // Load 2: modify ONLY mermaid-1 in 01-article.md via atomic temp + rename
    const editedMermaidArticle = originalArticle.replace(
      'R --> D[上下文膨胀与回答跑偏]',
      'R --> D[上下文膨胀与检索延迟飙升]'
    );
    assert.notEqual(editedMermaidArticle, originalArticle);
    const tmpArticle1 = path.join(dir, '.01-article.md.tmp');
    fs.writeFileSync(tmpArticle1, editedMermaidArticle, 'utf8');
    fs.renameSync(tmpArticle1, articlePath);

    const res2 = await handler();
    const payload2 = (await res2.json()) as StudioCorpusPayload;
    const sb2 = payload2.packets[0].storyboard!;

    assert.equal(sb2.hasUpstreamDrift, true);
    assert.deepEqual(sb2.driftedSceneIds, ['s01']);
    assert.notEqual(sb2.scriptSourceHash, initialSourceHash);

    const s01AfterMermaid = sb2.scenes.find((s) => s.id === 's01')!;
    const s02AfterMermaid = sb2.scenes.find((s) => s.id === 's02')!;
    const s03AfterMermaid = sb2.scenes.find((s) => s.id === 's03')!;

    assert.equal(s01AfterMermaid.upstreamDrifted, true);
    const mermaidDrift = s01AfterMermaid.driftedAssets.find(
      (d) => d.assetId === '01-article.md#mermaid-1'
    );
    assert.ok(mermaidDrift, 'expected drift record on 01-article.md#mermaid-1');
    assert.equal(mermaidDrift.status, 'modified');
    assert.equal(mermaidDrift.baselineHash, initialMermaid1Hash);
    assert.equal(mermaidDrift.currentHash, sb2.articleAssetHashes['01-article.md#mermaid-1']);
    assert.notEqual(mermaidDrift.currentHash, initialMermaid1Hash);

    assert.equal(s02AfterMermaid.upstreamDrifted, false, 'unrelated s02 must not drift');
    assert.equal(s03AfterMermaid.upstreamDrifted, false, 'unrelated s03 must not drift');

    // Load 3: also modify code-1 in 01-article.md; s01 & s03 drift while s02 stays clean
    const editedBothArticle = editedMermaidArticle.replace(
      'const remaining = maxChars - core.length - 1;',
      'const remaining = Math.max(0, maxChars - core.length - 2);'
    );
    const tmpArticle2 = path.join(dir, '.01-article.md.tmp');
    fs.writeFileSync(tmpArticle2, editedBothArticle, 'utf8');
    fs.renameSync(tmpArticle2, articlePath);

    const res3 = await handler();
    const payload3 = (await res3.json()) as StudioCorpusPayload;
    const sb3 = payload3.packets[0].storyboard!;

    assert.deepEqual(sb3.driftedSceneIds, ['s01', 's03']);
    assert.equal(sb3.scenes.find((s) => s.id === 's02')?.upstreamDrifted, false);
    const codeDrift = sb3.scenes
      .find((s) => s.id === 's03')
      ?.driftedAssets.find((d) => d.assetId === '01-article.md#code-1');
    assert.ok(codeDrift, 'expected drift record on 01-article.md#code-1');
    assert.equal(codeDrift.baselineHash, initialCode1Hash);
    assert.notEqual(codeDrift.currentHash, initialCode1Hash);

    // Load 4: update 02-video-script.md to sync with latest article -> drift clears
    const syncedScript = originalScript.replace('L8-L14', 'L8-L15');
    const tmpScript = path.join(dir, '.02-video-script.md.tmp');
    fs.writeFileSync(tmpScript, syncedScript, 'utf8');
    fs.renameSync(tmpScript, scriptPath);

    const res4 = await handler();
    const payload4 = (await res4.json()) as StudioCorpusPayload;
    const sb4 = payload4.packets[0].storyboard!;
    assert.equal(sb4.hasUpstreamDrift, false);
    assert.deepEqual(sb4.driftedSceneIds, []);

    // Load 5: delete mermaid-2 from 01-article.md -> s02 flagged as missing asset drift while s01/s03 stay clean
    const withoutMermaid2 = editedBothArticle.replace(
      /<!-- studio:asset id=mermaid-2[\s\S]*?```\n/,
      ''
    );
    const tmpArticle3 = path.join(dir, '.01-article.md.tmp');
    fs.writeFileSync(tmpArticle3, withoutMermaid2, 'utf8');
    fs.renameSync(tmpArticle3, articlePath);

    const res5 = await handler();
    const payload5 = (await res5.json()) as StudioCorpusPayload;
    const sb5 = payload5.packets[0].storyboard!;
    assert.deepEqual(sb5.driftedSceneIds, ['s02']);
    const s02Missing = sb5.scenes
      .find((s) => s.id === 's02')
      ?.driftedAssets.find((d) => d.assetId === '01-article.md#mermaid-2');
    assert.ok(s02Missing, 'expected missing drift entry for deleted mermaid-2');
    assert.equal(s02Missing.status, 'missing');
    assert.equal(s02Missing.currentHash, null);
    assert.equal(sb5.scenes.find((s) => s.id === 's01')?.upstreamDrifted, false);
    assert.equal(sb5.scenes.find((s) => s.id === 's03')?.upstreamDrifted, false);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('GET /api/studio/corpus detects upstream drift from explicit asset_hashes and getRecordedAssetHashes baseline across cold reloads', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-drift-explicit-'));
  try {
    const dir = setupSamplePacket(tmpKb);
    const articlePath = path.join(dir, '01-article.md');
    const scriptPath = path.join(dir, '02-video-script.md');

    // First read initial hashes
    const bootstrapMgr = new StudioCorpusManager(tmpKb);
    const initialSb = bootstrapMgr.getPayload().packets[0].storyboard!;
    const mermaid1Hash = initialSb.articleAssetHashes['01-article.md#mermaid-1'];
    const code1Hash = initialSb.articleAssetHashes['01-article.md#code-1'];

    // Write explicit asset_hashes into 02-video-script.md frontmatter
    const origScript = fs.readFileSync(scriptPath, 'utf8');
    const pinnedScript = origScript.replace(
      'article_source: ./01-article.md\n---',
      `article_source: ./01-article.md
asset_hashes:
  01-article.md#mermaid-1: ${mermaid1Hash}
  01-article.md#code-1: ${code1Hash}
---`
    );
    fs.writeFileSync(scriptPath, pinnedScript, 'utf8');

    // Fresh manager sees no drift when hashes match
    const freshMgr1 = new StudioCorpusManager(tmpKb);
    const handler1 = createStudioCorpusGetHandler({ getCorpusManager: () => freshMgr1 });
    const p1 = (await (await handler1()).json()) as StudioCorpusPayload;
    assert.equal(p1.packets[0].storyboard?.hasUpstreamDrift, false);

    // Edit code-1 on disk, then simulate complete server restart (brand new StudioCorpusManager)
    const origArticle = fs.readFileSync(articlePath, 'utf8');
    fs.writeFileSync(
      articlePath,
      origArticle.replace(
        'return core.slice(core.length - maxChars);',
        'return core.slice(Math.max(0, core.length - maxChars));'
      ),
      'utf8'
    );

    const coldRestartMgr = new StudioCorpusManager(tmpKb);
    const handler2 = createStudioCorpusGetHandler({ getCorpusManager: () => coldRestartMgr });
    const p2 = (await (await handler2()).json()) as StudioCorpusPayload;
    const sb2 = p2.packets[0].storyboard!;

    assert.equal(sb2.hasUpstreamDrift, true);
    assert.deepEqual(sb2.driftedSceneIds, ['s03']);
    assert.equal(sb2.scenes.find((s) => s.id === 's01')?.upstreamDrifted, false);
    assert.equal(sb2.scenes.find((s) => s.id === 's02')?.upstreamDrifted, false);
    assert.equal(sb2.scenes.find((s) => s.id === 's03')?.upstreamDrifted, true);

    // Also verify external persisted recordedAssetHashes option (used by Ticket #7/#8)
    const mgrWithStoreBaseline = new StudioCorpusManager(tmpKb, {
      getRecordedAssetHashes: () => ({
        '01-article.md#mermaid-2': 'stale-persisted-hash-0000',
      }),
    });
    const handler3 = createStudioCorpusGetHandler({
      getCorpusManager: () => mgrWithStoreBaseline,
    });
    const p3 = (await (await handler3()).json()) as StudioCorpusPayload;
    assert.deepEqual(p3.packets[0].storyboard?.driftedSceneIds, ['s02', 's03']);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('GET /api/studio/corpus handles auto-numbered assets without studio:asset comments, standard YAML steps, missing assets, and article-only packets', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-edge-'));
  try {
    const autoDir = path.join(tmpKb, 'studio', 'auto-assets');
    fs.mkdirSync(autoDir, { recursive: true });
    fs.writeFileSync(
      path.join(autoDir, '00-brief.md'),
      `---
title: Auto Assets & Standard YAML
slug: auto-assets
stage: video-scripting
---
# Auto Assets
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(autoDir, '01-article.md'),
      `---
title: Auto Assets
---
# Auto Assets

## 第一节 Architecture Overview

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

\`\`\`python
def run():
    return "ok"
\`\`\`
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(autoDir, '02-video-script.md'),
      `---
title: Auto Assets Script
---
## Scene 01 · Standard YAML

<!-- studio:scene id=s01 type=code-walkthrough article_ref=01-article.md#第一节-architecture-overview target_sec=20 asset_hash=old-missing-hash -->

> Here is **Python logic** with **clean structure** and clear English narration words.

\`\`\`yaml visual
layout: code-focus
source_asset: 01-article.md#code-1
steps:
  - at: 0s
    action: reveal_code
    target: "def run()"
  - at: 8s
    action: focus_lines
    target: ["L1", "L2"]
code_highlight: "L1-L2"
audio_sfx: click
\`\`\`

## Scene 02 · Broken Ref

<!-- studio:scene id=s02 type=diagram-step article_ref=01-article.md#non-existent-section target_sec=12 -->

> Broken reference check.

\`\`\`yaml visual
layout: diagram
source_asset: 01-article.md#mermaid-99
steps: []
code_highlight: null
audio_sfx: null
\`\`\`
`,
      'utf8'
    );

    // Second packet: article only (no 02-video-script.md yet)
    const articleOnlyDir = path.join(tmpKb, 'studio', 'article-only');
    fs.mkdirSync(articleOnlyDir, { recursive: true });
    fs.writeFileSync(
      path.join(articleOnlyDir, '00-brief.md'),
      `---
title: Article Only
slug: article-only
stage: article
---
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(articleOnlyDir, '01-article.md'),
      `# Article Only

## Core Concept

\`\`\`ts
export const x = 1;
\`\`\`
`,
      'utf8'
    );

    const manager = new StudioCorpusManager(tmpKb);
    const handler = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const payload = (await (await handler()).json()) as StudioCorpusPayload;

    const autoPkt = payload.packets.find((p) => p.slug === 'auto-assets')!;
    assert.ok(autoPkt.storyboard);
    const sb = autoPkt.storyboard!;

    assert.ok(sb.articleAssets.some((a) => a.assetId === '01-article.md#mermaid-1'));
    assert.ok(sb.articleAssets.some((a) => a.assetId === '01-article.md#code-1' && a.language === 'python'));

    const s01 = sb.scenes[0];
    assert.equal(s01.visual.steps.length, 2);
    assert.equal(s01.visual.steps[0].action, 'reveal_code');
    assert.deepEqual(s01.visual.steps[1].target, ['L1', 'L2']);
    assert.deepEqual(s01.anchors, ['Python logic', 'clean structure']);
    assert.equal(s01.upstreamDrifted, true, 'inline asset_hash mismatch should flag drift');

    // Unclaimed mermaid-1 (s02 pointed to mermaid-99)
    assert.ok(sb.unclaimedAssetIds.includes('01-article.md#mermaid-1'));
    assert.deepEqual(
      sb.brokenAssetRefs.map((b) => b.target),
      ['01-article.md#non-existent-section', '01-article.md#mermaid-99']
    );

    const articleOnlyPkt = payload.packets.find((p) => p.slug === 'article-only')!;
    assert.ok(articleOnlyPkt.storyboard);
    assert.equal(articleOnlyPkt.storyboard!.scenes.length, 0);
    assert.equal(articleOnlyPkt.storyboard!.articleAssets.length, 2);
    assert.equal(articleOnlyPkt.storyboard!.unclaimedAssetIds.length, 2);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
