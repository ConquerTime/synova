import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import {
  createStudioCorpusGetHandler,
  createStudioStatePostHandler,
} from '../src/lib/studio/http-handlers';
import { StudioStore } from '../src/lib/studio/store';
import type { StudioCorpusPayload, StudioStateMutationResponse } from '../src/lib/studio/types';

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

function seedIsolatedSidecars(tmpKb: string) {
  const kbDir = path.join(tmpKb, '.kb');
  const interviewSessionsDir = path.join(kbDir, 'interview-sessions');
  fs.mkdirSync(interviewSessionsDir, { recursive: true });

  const reviewFile = path.join(kbDir, 'review-state.json');
  const interviewFile = path.join(kbDir, 'interview-state.json');
  const interviewSessionFile = path.join(interviewSessionsDir, 'mock-01.json');

  const reviewBytes = Buffer.from(
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2026-12-01T00:00:00.000Z',
        docs: { 'wiki/ai-agent/01': { docId: 'wiki/ai-agent/01', streak: 2 } },
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  const interviewBytes = Buffer.from(
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2026-12-01T00:00:00.000Z',
        cards: {},
        scripts: { 'orion-60s': { scriptId: 'orion-60s', hardSegmentIds: ['seg-1'], runs: [] } },
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  const interviewSessionBytes = Buffer.from('{"id":"mock-01","turns":[]}\n', 'utf8');

  fs.writeFileSync(reviewFile, reviewBytes);
  fs.writeFileSync(interviewFile, interviewBytes);
  fs.writeFileSync(interviewSessionFile, interviewSessionBytes);

  return {
    reviewFile,
    interviewFile,
    interviewSessionFile,
    assertSidecarsUntouched() {
      assert.deepEqual(fs.readFileSync(reviewFile), reviewBytes, 'review-state.json must be untouched');
      assert.deepEqual(fs.readFileSync(interviewFile), interviewBytes, 'interview-state.json must be untouched');
      assert.deepEqual(
        fs.readFileSync(interviewSessionFile),
        interviewSessionBytes,
        'interview-sessions must be untouched'
      );
    },
  };
}

test('StudioStore persists atomically to .kb/studio-state.json, recovers corrupt files, reloads across restarts, and leaves review/interview sidecars untouched', () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-store-'));
  try {
    const sentinel = seedIsolatedSidecars(tmpKb);

    const store1 = new StudioStore(tmpKb);
    assert.equal(
      fs.existsSync(path.join(tmpKb, '.kb', 'studio-sessions')),
      true,
      'StudioStore must ensure .kb/studio-sessions/ exists'
    );

    // Missing studio-state.json returns clean empty state without touching sidecars
    const emptyState = store1.loadState();
    assert.equal(emptyState.version, 1);
    assert.deepEqual(emptyState.packets, {});
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'studio-state.json')), false);
    sentinel.assertSidecarsUntouched();

    // Record rehearsal run atomically with overtime + stumbles + per-scene timing
    const stateAfterRun = store1.recordRehearsal({
      slug: 'agent-memory-pitfalls',
      durationSec: 91,
      targetTotalSec: 78,
      stumbleSceneIds: ['s02', 's02', 's03'],
      stumbleNotes: { s02: '三层记忆名词衔接略拗口' },
      perSceneActualSec: { s01: 18, s02: 39, s03: 34 },
    });

    const stateFile = path.join(tmpKb, '.kb', 'studio-state.json');
    assert.equal(fs.existsSync(stateFile), true);
    const leftOverTmps = fs.readdirSync(path.join(tmpKb, '.kb')).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(leftOverTmps, [], 'atomic rename must leave no .tmp files behind');

    const pktState1 = stateAfterRun.packets['agent-memory-pitfalls'];
    assert.ok(pktState1);
    assert.equal(pktState1.rehearsals.length, 1);
    assert.equal(pktState1.rehearsals[0].durationSec, 91);
    assert.equal(pktState1.rehearsals[0].targetTotalSec, 78);
    assert.equal(pktState1.rehearsals[0].overtimeSec, 13);
    assert.deepEqual(pktState1.rehearsals[0].stumbleSceneIds, ['s02', 's03']);
    assert.deepEqual(pktState1.rehearsals[0].stumbleNotes, { s02: '三层记忆名词衔接略拗口' });
    assert.deepEqual(pktState1.rehearsals[0].perSceneActualSec, { s01: 18, s02: 39, s03: 34 });

    // Confirm asset hashes + verify extensible optional fields survive subsequent updates
    const rawWithExt = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    rawWithExt.packets['agent-memory-pitfalls'].publishChannels = {
      wechat: { status: 'draft' },
    };
    fs.writeFileSync(stateFile, JSON.stringify(rawWithExt, null, 2), 'utf8');

    const store2 = new StudioStore(tmpKb);
    store2.ackAssetDrift('agent-memory-pitfalls', {
      '01-article.md#mermaid-1': 'abc123def456',
    });

    // Reload from brand-new Store instance (simulating server restart)
    const store3 = new StudioStore(tmpKb);
    const reloaded = store3.loadState();
    const pktReloaded = reloaded.packets['agent-memory-pitfalls'];
    assert.equal(pktReloaded.rehearsals.length, 1);
    assert.equal(pktReloaded.rehearsals[0].overtimeSec, 13);
    assert.deepEqual(pktReloaded.confirmedAssetHashes, {
      '01-article.md#mermaid-1': 'abc123def456',
    });
    assert.deepEqual(pktReloaded.publishChannels, { wechat: { status: 'draft' } });

    // Corrupt studio-state.json gets backed up to .corrupt-<ts> and reset cleanly
    fs.writeFileSync(stateFile, '{corrupt json!!!', 'utf8');
    const store4 = new StudioStore(tmpKb);
    const recovered = store4.loadState();
    assert.equal(recovered.version, 1);
    assert.deepEqual(recovered.packets, {});
    const corruptBackups = fs
      .readdirSync(path.join(tmpKb, '.kb'))
      .filter((f) => f.startsWith('studio-state.json.corrupt-'));
    assert.equal(corruptBackups.length, 1);
    assert.equal(fs.readFileSync(path.join(tmpKb, '.kb', corruptBackups[0]), 'utf8'), '{corrupt json!!!');
    // Re-reading after recovery is valid JSON and doesn't duplicate backups
    const reread = store4.loadState();
    assert.deepEqual(reread.packets, {});

    sentinel.assertSidecarsUntouched();
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/state validates Zod/404 contracts, persists rehearsal runs across manager restarts, exposes state on corpus, and keeps sidecars untouched', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-state-post-'));
  try {
    setupSamplePacket(tmpKb, 'sample-topic');
    const sentinel = seedIsolatedSidecars(tmpKb);

    const manager1 = new StudioCorpusManager(tmpKb);
    const getHandler1 = createStudioCorpusGetHandler({ getCorpusManager: () => manager1 });
    const postHandler1 = createStudioStatePostHandler({ getCorpusManager: () => manager1 });

    // Initial GET exposes empty StudioStateFile
    const initRes = await getHandler1();
    assert.equal(initRes.status, 200);
    const initPayload = (await initRes.json()) as StudioCorpusPayload;
    assert.equal(initPayload.state.version, 1);
    assert.deepEqual(initPayload.state.packets, {});

    // 400 on malformed JSON
    const badJsonRes = await postHandler1(
      new Request('http://localhost/api/studio/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{not-valid-json',
      })
    );
    assert.equal(badJsonRes.status, 400);

    // 400 on Zod validation failure (missing stumbleSceneIds & negative duration)
    const badZodRes = await postHandler1(
      new Request('http://localhost/api/studio/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'record_rehearsal',
          slug: 'sample-topic',
          durationSec: -5,
          targetTotalSec: 78,
        }),
      })
    );
    assert.equal(badZodRes.status, 400);

    // 400 on unknown action
    const badActionRes = await postHandler1(
      new Request('http://localhost/api/studio/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'unknown_action',
          slug: 'sample-topic',
        }),
      })
    );
    assert.equal(badActionRes.status, 400);

    // 404 when packet slug does not exist (and must not create studio-state.json)
    const missingSlugRes = await postHandler1(
      new Request('http://localhost/api/studio/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'record_rehearsal',
          slug: 'non-existent-packet',
          durationSec: 60,
          targetTotalSec: 78,
          stumbleSceneIds: [],
        }),
      })
    );
    assert.equal(missingSlugRes.status, 404);
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'studio-state.json')), false);

    // 200 on valid record_rehearsal with overtime + stumbles + notes + per-scene actual seconds
    const okRes = await postHandler1(
      new Request('http://localhost/api/studio/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'record_rehearsal',
          slug: 'sample-topic',
          durationSec: 95,
          targetTotalSec: 78,
          stumbleSceneIds: ['s02'],
          stumbleNotes: { s02: '三层记忆区分需要重音停顿' },
          perSceneActualSec: { s01: 19, s02: 41, s03: 35 },
        }),
      })
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('cache-control'), 'no-store');
    const postBody = (await okRes.json()) as StudioStateMutationResponse;
    assert.equal(postBody.packet.slug, 'sample-topic');
    assert.equal(postBody.state.packets['sample-topic'].rehearsals.length, 1);
    const savedRun = postBody.state.packets['sample-topic'].rehearsals[0];
    assert.equal(savedRun.durationSec, 95);
    assert.equal(savedRun.targetTotalSec, 78);
    assert.equal(savedRun.overtimeSec, 17);
    assert.deepEqual(savedRun.stumbleSceneIds, ['s02']);
    assert.deepEqual(savedRun.stumbleNotes, { s02: '三层记忆区分需要重音停顿' });
    assert.deepEqual(savedRun.perSceneActualSec, { s01: 19, s02: 41, s03: 35 });

    // GET /api/studio/corpus immediately reflects new state
    const afterGetRes = await getHandler1();
    const afterPayload = (await afterGetRes.json()) as StudioCorpusPayload;
    assert.equal(afterPayload.state.packets['sample-topic'].rehearsals.length, 1);

    // Cold restart with brand new manager + store reloads cleanly
    const coldManager = new StudioCorpusManager(tmpKb);
    const coldGetHandler = createStudioCorpusGetHandler({ getCorpusManager: () => coldManager });
    const coldPayload = (await (await coldGetHandler()).json()) as StudioCorpusPayload;
    assert.equal(coldPayload.state.packets['sample-topic'].rehearsals.length, 1);
    assert.equal(coldPayload.state.packets['sample-topic'].rehearsals[0].overtimeSec, 17);

    sentinel.assertSidecarsUntouched();
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/state ack_asset_drift clears upstreamDrifted across cold restarts for both hot-sync edits and pinned frontmatter asset_hashes', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-ack-drift-'));
  try {
    const dir = setupSamplePacket(tmpKb, 'sample-topic');
    const articlePath = path.join(dir, '01-article.md');
    const scriptPath = path.join(dir, '02-video-script.md');
    const sentinel = seedIsolatedSidecars(tmpKb);

    const manager1 = new StudioCorpusManager(tmpKb);
    const getHandler1 = createStudioCorpusGetHandler({ getCorpusManager: () => manager1 });
    const postHandler1 = createStudioStatePostHandler({ getCorpusManager: () => manager1 });

    // Baseline load
    const payload1 = (await (await getHandler1()).json()) as StudioCorpusPayload;
    const sb1 = payload1.packets[0].storyboard!;
    assert.equal(sb1.hasUpstreamDrift, false);
    const oldMermaid1Hash = sb1.articleAssetHashes['01-article.md#mermaid-1'];

    // Edit mermaid-1 in 01-article.md -> drift detected on s01
    const origArticle = fs.readFileSync(articlePath, 'utf8');
    const editedArticle = origArticle.replace(
      'R --> D[上下文膨胀与回答跑偏]',
      'R --> D[上下文膨胀与延迟飙升]'
    );
    fs.writeFileSync(articlePath, editedArticle, 'utf8');

    const payload2 = (await (await getHandler1()).json()) as StudioCorpusPayload;
    const sb2 = payload2.packets[0].storyboard!;
    assert.equal(sb2.hasUpstreamDrift, true);
    assert.deepEqual(sb2.driftedSceneIds, ['s01']);

    // Acknowledge drift via POST /api/studio/state
    const newMermaid1Hash = sb2.articleAssetHashes['01-article.md#mermaid-1'];
    assert.notEqual(newMermaid1Hash, oldMermaid1Hash);
    const ackRes1 = await postHandler1(
      new Request('http://localhost/api/studio/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ack_asset_drift',
          slug: 'sample-topic',
          assetHashes: {
            '01-article.md#mermaid-1': newMermaid1Hash,
            '01-article.md#一问题现场': sb2.articleAssetHashes['01-article.md#一问题现场'],
          },
        }),
      })
    );
    assert.equal(ackRes1.status, 200);
    const ackBody1 = (await ackRes1.json()) as StudioStateMutationResponse;
    assert.equal(ackBody1.packet.storyboard?.hasUpstreamDrift, false);
    assert.deepEqual(ackBody1.packet.storyboard?.driftedSceneIds, []);
    assert.equal(
      ackBody1.state.packets['sample-topic'].confirmedAssetHashes['01-article.md#mermaid-1'],
      newMermaid1Hash
    );

    // Cold restart with brand new StudioCorpusManager + StudioStore keeps drift cleared
    const coldManager1 = new StudioCorpusManager(tmpKb);
    const coldPayload1 = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => coldManager1 })()
    ).json()) as StudioCorpusPayload;
    assert.equal(coldPayload1.packets[0].storyboard?.hasUpstreamDrift, false);
    assert.deepEqual(coldPayload1.packets[0].storyboard?.driftedSceneIds, []);

    // Editing mermaid-1 AGAIN later detects new drift against confirmedAssetHashes across cold restart
    fs.writeFileSync(
      articlePath,
      editedArticle.replace('R --> D[上下文膨胀与延迟飙升]', 'R --> D[上下文膨胀与再次漂移]'),
      'utf8'
    );
    const coldManager2 = new StudioCorpusManager(tmpKb);
    const coldPayload2 = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => coldManager2 })()
    ).json()) as StudioCorpusPayload;
    assert.equal(coldPayload2.packets[0].storyboard?.hasUpstreamDrift, true);
    assert.deepEqual(coldPayload2.packets[0].storyboard?.driftedSceneIds, ['s01']);

    // Also test pinned frontmatter asset_hashes in 02-video-script.md -> ack clears drift persistently
    const origScript = fs.readFileSync(scriptPath, 'utf8');
    fs.writeFileSync(
      scriptPath,
      origScript.replace(
        'article_source: ./01-article.md\n---',
        `article_source: ./01-article.md
asset_hashes:
  01-article.md#code-1: pinned-stale-code-hash
---`
      ),
      'utf8'
    );

    const freshMgrPinned = new StudioCorpusManager(tmpKb);
    const pinnedBefore = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => freshMgrPinned })()
    ).json()) as StudioCorpusPayload;
    assert.equal(pinnedBefore.packets[0].storyboard?.hasUpstreamDrift, true);
    assert.ok(pinnedBefore.packets[0].storyboard?.driftedSceneIds.includes('s03'));

    const latestHashes = pinnedBefore.packets[0].storyboard!.articleAssetHashes;
    const ackRes2 = await createStudioStatePostHandler({ getCorpusManager: () => freshMgrPinned })(
      new Request('http://localhost/api/studio/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ack_asset_drift',
          slug: 'sample-topic',
          assetHashes: latestHashes,
        }),
      })
    );
    assert.equal(ackRes2.status, 200);
    const ackBody2 = (await ackRes2.json()) as StudioStateMutationResponse;
    assert.equal(ackBody2.packet.storyboard?.hasUpstreamDrift, false);
    assert.deepEqual(ackBody2.packet.storyboard?.driftedSceneIds, []);

    const coldManagerAfterPinnedAck = new StudioCorpusManager(tmpKb);
    const coldPinnedPayload = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => coldManagerAfterPinnedAck })()
    ).json()) as StudioCorpusPayload;
    assert.equal(coldPinnedPayload.packets[0].storyboard?.hasUpstreamDrift, false);
    assert.deepEqual(coldPinnedPayload.packets[0].storyboard?.driftedSceneIds, []);

    sentinel.assertSidecarsUntouched();
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
