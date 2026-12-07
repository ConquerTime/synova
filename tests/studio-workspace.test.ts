import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveSafeKbFile } from '../src/lib/kb/path-guard';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import {
  createStudioCorpusGetHandler,
  createStudioHandoffPostHandler,
  createStudioOpenWorkspacePostHandler,
} from '../src/lib/studio/http-handlers';
import {
  loadWorkspaceConfig,
  resolveSafeWorkspacePath,
} from '../src/lib/studio/workspace-bridge';
import type { StoryboardHandoff, StudioCorpusPayload } from '../src/lib/studio/types';

const FAKE_API_KEY = 'sk-' + 'liveSecretToken1234567890';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');
const TEMPLATES_DIR = path.join(APP_ROOT, 'doc-templates');

function writeFile(absPath: string, content: string): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}

function setupCleanPacket(
  kbRoot: string,
  slug = 'sample-topic',
  opts?: { subpath?: string; tracks?: string[]; withLeak?: boolean }
): string {
  const dir = path.join(kbRoot, 'studio', slug);
  fs.mkdirSync(dir, { recursive: true });

  writeFile(
    path.join(kbRoot, 'wiki', 'example-domain', '01-sample-topic.md'),
    `---
title: 三层记忆基础理论
domain: example-domain
status: evergreen
---
# 三层记忆基础理论
工作记忆、情节记忆与语义记忆分层治理。
`
  );

  const tracksYaml = (opts?.tracks ?? ['video']).join(', ');
  const subpath = opts?.subpath ?? slug;
  writeFile(
    path.join(dir, '00-brief.md'),
    `---
title: 示例双轨创作选题
slug: ${slug}
stage: video-scripting
redaction_profile: strict
based_on:
  - ../../wiki/example-domain/01-sample-topic.md
workspace:
  subpath: ${subpath}
  tracks: [${tracksYaml}]
---
# 示例双轨创作选题
`
  );

  const rawArticle = fs.readFileSync(
    path.join(TEMPLATES_DIR, '08-studio-article.template.md'),
    'utf8'
  );
  const articleContent = opts?.withLeak
    ? `${rawArticle}\n\n\`\`\`ts\nconst apiKey = "${FAKE_API_KEY}";\n\`\`\`\n`
    : rawArticle;
  writeFile(path.join(dir, '01-article.md'), articleContent);

  fs.copyFileSync(
    path.join(TEMPLATES_DIR, '09-studio-video-script.template.md'),
    path.join(dir, '02-video-script.md')
  );

  return dir;
}

function makeJsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('GET /api/studio/corpus and POST /api/studio/handoff degrade gracefully when .kb/studio-config.local.json is missing or invalid', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-unmounted-'));
  try {
    setupCleanPacket(tmpKb, 'sample-topic');

    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const handoffPost = createStudioHandoffPostHandler({ getCorpusManager: () => manager });

    // 1. Missing .kb/studio-config.local.json -> clean unmounted state on corpus
    const corpusRes = await corpusGet();
    assert.equal(corpusRes.status, 200);
    const corpusPayload = (await corpusRes.json()) as StudioCorpusPayload;
    const pkt = corpusPayload.packets.find((p) => p.slug === 'sample-topic');
    assert.ok(pkt?.workspaceStatus, 'expected workspaceStatus on packet summary');
    assert.equal(pkt.workspaceStatus.configStatus, 'missing');
    assert.equal(pkt.workspaceStatus.mounted, false);
    assert.equal(pkt.workspaceStatus.initialized, false);
    assert.equal(pkt.workspaceStatus.driftState, 'unmounted');

    // 2. POST /api/studio/handoff returns 404 unmounted with copyable storyboard preview
    const handoffRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', { slug: 'sample-topic' })
    );
    assert.equal(handoffRes.status, 404);
    const handoffJson = (await handoffRes.json()) as {
      unmounted?: boolean;
      error?: string;
      storyboard?: StoryboardHandoff;
    };
    assert.equal(handoffJson.unmounted, true);
    assert.ok(handoffJson.error && handoffJson.error.includes('studio-config.local.json'));
    assert.ok(handoffJson.storyboard, 'expected storyboard preview in 404 unmounted payload');
    assert.equal(handoffJson.storyboard.version, 1);
    assert.equal(handoffJson.storyboard.slug, 'sample-topic');
    assert.equal(handoffJson.storyboard.scenes.length, 3);
    assert.match(handoffJson.storyboard.sourceHash, /^[a-f0-9]{64}$/);

    // 3. Malformed .kb/studio-config.local.json -> no crash, invalid/unmounted state
    writeFile(path.join(tmpKb, '.kb', 'studio-config.local.json'), '{ bad json');

    const corpusRes2 = await corpusGet();
    assert.equal(corpusRes2.status, 200);
    const corpusPayload2 = (await corpusRes2.json()) as StudioCorpusPayload;
    const pkt2 = corpusPayload2.packets.find((p) => p.slug === 'sample-topic');
    assert.equal(pkt2?.workspaceStatus?.configStatus, 'invalid');
    assert.equal(pkt2?.workspaceStatus?.mounted, false);
    assert.equal(pkt2?.workspaceStatus?.driftState, 'unmounted');

    const handoffRes2 = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', { slug: 'sample-topic' })
    );
    assert.equal(handoffRes2.status, 404);
    const handoffJson2 = (await handoffRes2.json()) as { unmounted?: boolean; storyboard?: StoryboardHandoff };
    assert.equal(handoffJson2.unmounted, true);
    assert.ok(handoffJson2.storyboard);

    // Must never create .kb/review-state.json or .kb/interview-*
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'review-state.json')), false);
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'interview-state.json')), false);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/handoff blocks Gate 1 red hits (409), exports storyboard.json & track dirs on green, and detects script drift on corpus reload', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-handoff-kb-'));
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-handoff-ext-'));
  try {
    writeFile(
      path.join(tmpKb, '.kb', 'studio-config.local.json'),
      JSON.stringify({ workspaceRoot: tmpWs }, null, 2)
    );

    // 1. Packet with Gate 1 red hit -> 409 blocked, no external files created
    setupCleanPacket(tmpKb, 'leaky-topic', { tracks: ['video', 'demo'], withLeak: true });
    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const handoffPost = createStudioHandoffPostHandler({ getCorpusManager: () => manager });

    const badReqRes = await handoffPost(makeJsonRequest('http://localhost/api/studio/handoff', '{bad'));
    assert.equal(badReqRes.status, 400);

    const missingSlugRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', { slug: 'does-not-exist' })
    );
    assert.equal(missingSlugRes.status, 404);

    const blockedRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', { slug: 'leaky-topic' })
    );
    assert.equal(blockedRes.status, 409);
    const blockedJson = (await blockedRes.json()) as {
      blocked?: boolean;
      gate?: { summary: { gate1BlockCount: number } };
    };
    assert.equal(blockedJson.blocked, true);
    assert.ok((blockedJson.gate?.summary.gate1BlockCount ?? 0) > 0);
    assert.equal(fs.existsSync(path.join(tmpWs, 'leaky-topic')), false);

    // Attempting allowUnsafeOverride: true must NOT bypass Gate 1 red-light block
    const overrideAttemptRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', {
        slug: 'leaky-topic',
        allowUnsafeOverride: true,
      })
    );
    assert.equal(overrideAttemptRes.status, 409);
    const overrideAttemptJson = (await overrideAttemptRes.json()) as { blocked?: boolean };
    assert.equal(overrideAttemptJson.blocked, true);
    assert.equal(fs.existsSync(path.join(tmpWs, 'leaky-topic')), false);

    // 2. Clean packet -> initially uninitialized
    const cleanDir = setupCleanPacket(tmpKb, 'clean-topic', { tracks: ['video', 'demo'] });
    const corpus1 = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const cleanPkt1 = corpus1.packets.find((p) => p.slug === 'clean-topic')!;
    assert.equal(cleanPkt1.gate?.summary.gate1BlockCount, 0);
    assert.equal(cleanPkt1.workspaceStatus?.mounted, true);
    assert.equal(cleanPkt1.workspaceStatus?.initialized, false);
    assert.equal(cleanPkt1.workspaceStatus?.driftState, 'uninitialized');

    // 3. Handoff init_and_sync -> creates .studio-handoff/storyboard.json + video/out + demo
    const syncRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', {
        slug: 'clean-topic',
        action: 'init_and_sync',
      })
    );
    assert.equal(syncRes.status, 200);
    const syncJson = (await syncRes.json()) as {
      ok?: boolean;
      storyboard?: StoryboardHandoff;
      workspaceStatus?: { driftState: string; initialized: boolean; availableOpenTargets: string[] };
    };
    assert.equal(syncJson.ok, true);
    assert.equal(syncJson.workspaceStatus?.initialized, true);
    assert.equal(syncJson.workspaceStatus?.driftState, 'synced');
    assert.deepEqual(syncJson.workspaceStatus?.availableOpenTargets, ['root', 'video', 'demo']);

    const storyboardPath = path.join(tmpWs, 'clean-topic', '.studio-handoff', 'storyboard.json');
    assert.equal(fs.existsSync(storyboardPath), true);
    assert.equal(fs.statSync(path.join(tmpWs, 'clean-topic', 'video', 'out')).isDirectory(), true);
    assert.equal(fs.statSync(path.join(tmpWs, 'clean-topic', 'demo')).isDirectory(), true);

    const diskStoryboard = JSON.parse(fs.readFileSync(storyboardPath, 'utf8')) as StoryboardHandoff;
    assert.equal(diskStoryboard.version, 1);
    assert.equal(diskStoryboard.slug, 'clean-topic');
    assert.equal(diskStoryboard.scenes.length, 3);
    assert.deepEqual(
      diskStoryboard.scenes.map((s) => s.id),
      ['s01', 's02', 's03']
    );
    assert.equal(diskStoryboard.scenes[0].articleAsset?.kind, 'mermaid');
    assert.ok(diskStoryboard.scenes[0].articleAsset?.content.includes('flowchart'));
    assert.equal(diskStoryboard.scenes[2].articleAsset?.kind, 'code');
    assert.equal(diskStoryboard.scenes[2].articleAsset?.language, 'typescript');
    assert.ok(diskStoryboard.scenes[2].articleAsset?.content.includes('buildSafeContext'));

    // Corpus GET reflects 'synced'
    const corpus2 = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const cleanPkt2 = corpus2.packets.find((p) => p.slug === 'clean-topic')!;
    assert.equal(cleanPkt2.workspaceStatus?.driftState, 'synced');
    assert.equal(cleanPkt2.workspaceStatus?.exportedSourceHash, diskStoryboard.sourceHash);

    // 4. Edit 02-video-script.md -> corpus detects script-drifted
    const scriptPath = path.join(cleanDir, '02-video-script.md');
    const origScript = fs.readFileSync(scriptPath, 'utf8');
    const tmpScript = path.join(cleanDir, '.02-video-script.md.tmp');
    fs.writeFileSync(
      tmpScript,
      origScript.replace('向量库越堆越慢的真正原因', '向量库越堆越慢的根本原因'),
      'utf8'
    );
    fs.renameSync(tmpScript, scriptPath);

    const corpus3 = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const cleanPkt3 = corpus3.packets.find((p) => p.slug === 'clean-topic')!;
    assert.equal(cleanPkt3.workspaceStatus?.driftState, 'script-drifted');
    assert.notEqual(
      cleanPkt3.workspaceStatus?.scriptSourceHash,
      cleanPkt3.workspaceStatus?.exportedSourceHash
    );

    // 5. Re-sync clears script-drifted back to synced
    const resyncRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', { slug: 'clean-topic' })
    );
    assert.equal(resyncRes.status, 200);
    const corpus4 = (await (await corpusGet()).json()) as StudioCorpusPayload;
    assert.equal(
      corpus4.packets.find((p) => p.slug === 'clean-topic')?.workspaceStatus?.driftState,
      'synced'
    );
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('Dual-sandbox guard enforces overrides precedence, blocks escaping/dangling symlinks and unsafe subpath/relPath, while preserving resolveSafeKbFile', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-sandbox-kb-'));
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-sandbox-ext-'));
  const tmpOutside = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-sandbox-outside-'));
  const tmpDemoOverride = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-demo-override-'));

  try {
    writeFile(
      path.join(tmpKb, '.kb', 'studio-config.local.json'),
      JSON.stringify(
        {
          workspaceRoot: tmpWs,
          overrides: {
            'override-topic': {
              demo: tmpDemoOverride,
            },
          },
        },
        null,
        2
      )
    );

    // Packet 1: overrides[slug].demo vs default workspaceRoot/subpath/video
    setupCleanPacket(tmpKb, 'override-topic', {
      subpath: 'custom-subpath',
      tracks: ['video', 'demo'],
    });
    // Packet 2: unsafe subpath traversal (../escape)
    setupCleanPacket(tmpKb, 'bad-subpath-dotdot', { subpath: '../escape-outside' });
    // Packet 3: unsafe subpath backslash
    setupCleanPacket(tmpKb, 'bad-subpath-backslash', { subpath: 'foo\\bar' });
    // Packet 4: symlink escape inside workspaceRoot/<slug>
    setupCleanPacket(tmpKb, 'symlink-escape', { tracks: ['video'] });
    fs.symlinkSync(tmpOutside, path.join(tmpWs, 'symlink-escape'), 'dir');

    // Packet 5: symlink escape at track level (workspaceRoot/<slug>/video -> tmpOutside)
    setupCleanPacket(tmpKb, 'track-symlink-escape', { tracks: ['video'] });
    fs.mkdirSync(path.join(tmpWs, 'track-symlink-escape'), { recursive: true });
    fs.symlinkSync(tmpOutside, path.join(tmpWs, 'track-symlink-escape', 'video'), 'dir');

    // Packet 6: dangling symlink at <slug> pointing to nonexistent outside dir
    setupCleanPacket(tmpKb, 'dangling-symlink', { tracks: ['video'] });
    fs.symlinkSync(path.join(tmpOutside, 'ghost-dir'), path.join(tmpWs, 'dangling-symlink'), 'dir');

    const manager = new StudioCorpusManager(tmpKb);
    const handoffPost = createStudioHandoffPostHandler({ getCorpusManager: () => manager });

    // 1. Overrides precedence: .studio-handoff & video under tmpWs/custom-subpath, demo resolves to tmpDemoOverride
    const loadedCfg = loadWorkspaceConfig(tmpKb);
    assert.equal(loadedCfg.status, 'loaded');
    const overridePacket = manager
      .getPayload()
      .packets.find((p) => p.slug === 'override-topic')!;

    const videoRes = resolveSafeWorkspacePath(loadedCfg, overridePacket, 'video', {
      allowMissingLeaf: true,
    });
    assert.equal(videoRes.ok, true);
    if (videoRes.ok) {
      assert.equal(videoRes.overridden, false);
      assert.equal(
        videoRes.resolvedPath,
        path.join(fs.realpathSync(tmpWs), 'custom-subpath', 'video')
      );
    }

    const demoRes = resolveSafeWorkspacePath(loadedCfg, overridePacket, 'demo', {
      allowMissingLeaf: false,
    });
    assert.equal(demoRes.ok, true);
    if (demoRes.ok) {
      assert.equal(demoRes.overridden, true);
      assert.equal(demoRes.resolvedPath, fs.realpathSync(tmpDemoOverride));
    }

    // 2. Direct subRelPath attacks blocked
    for (const badRel of ['../secret', 'video/../../etc/passwd', '/etc/passwd', 'a\\b', 'video\0x']) {
      const badRes = resolveSafeWorkspacePath(loadedCfg, overridePacket, badRel, {
        allowMissingLeaf: true,
      });
      assert.equal(badRes.ok, false, `expected ${badRel} to be rejected`);
      if (!badRes.ok) assert.equal(badRes.status, 403);
    }

    // 3. Invalid subpath packets blocked with 403 on handoff
    for (const badSlug of ['bad-subpath-dotdot', 'bad-subpath-backslash']) {
      const res = await handoffPost(
        makeJsonRequest('http://localhost/api/studio/handoff', { slug: badSlug })
      );
      assert.equal(res.status, 403, `expected 403 for ${badSlug}`);
    }

    // 4. Real escaping symlinks & dangling symlink blocked with 403 and NEVER write outside
    for (const symSlug of ['symlink-escape', 'track-symlink-escape', 'dangling-symlink']) {
      const res = await handoffPost(
        makeJsonRequest('http://localhost/api/studio/handoff', { slug: symSlug })
      );
      assert.equal(res.status, 403, `expected 403 for ${symSlug}`);
    }
    assert.equal(fs.existsSync(path.join(tmpOutside, '.studio-handoff')), false);
    assert.equal(fs.existsSync(path.join(tmpOutside, 'out')), false);

    // 5. Handoff succeeds for override-topic
    const okRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', { slug: 'override-topic' })
    );
    assert.equal(okRes.status, 200);
    assert.equal(
      fs.existsSync(path.join(tmpWs, 'custom-subpath', '.studio-handoff', 'storyboard.json')),
      true
    );
    assert.equal(fs.existsSync(path.join(tmpWs, 'custom-subpath', 'demo')), false);

    // 6. Verify existing KB read-only path guard remains strictly locked
    const outsideSecret = path.join(tmpOutside, 'secret.md');
    fs.writeFileSync(outsideSecret, '# secret', 'utf8');
    fs.symlinkSync(outsideSecret, path.join(tmpKb, 'wiki', 'escape-link.md'));
    assert.equal(resolveSafeKbFile(tmpKb, 'wiki/escape-link.md'), null);
    assert.equal(resolveSafeKbFile(tmpKb, '../outside/secret.md'), null);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
    fs.rmSync(tmpOutside, { recursive: true, force: true });
    fs.rmSync(tmpDemoOverride, { recursive: true, force: true });
  }
});

test('POST /api/studio/open-workspace enforces strict logical schema (400), blocks symlink escapes (403), handles missing target (404), and calls launcher spy cleanly', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-open-kb-'));
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-open-ext-'));
  const tmpOutside = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-open-out-'));
  const tmpDemoOverride = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-open-demo-'));

  try {
    const launchedCalls: Array<{ command: string; args: string[] }> = [];
    const manager = new StudioCorpusManager(tmpKb);
    const handoffPost = createStudioHandoffPostHandler({ getCorpusManager: () => manager });
    const openPost = createStudioOpenWorkspacePostHandler({
      getCorpusManager: () => manager,
      platform: 'darwin',
      launchApp: async (launch) => {
        launchedCalls.push(launch);
      },
    });

    setupCleanPacket(tmpKb, 'open-topic', { tracks: ['video', 'demo'] });
    setupCleanPacket(tmpKb, 'sym-open-topic', { tracks: ['video'] });

    // 1. Unmounted -> 404
    const unmountedRes = await openPost(
      makeJsonRequest('http://localhost/api/studio/open-workspace', {
        slug: 'open-topic',
        target: 'root',
        app: 'finder',
      })
    );
    assert.equal(unmountedRes.status, 404);

    // Mount config with demo override
    writeFile(
      path.join(tmpKb, '.kb', 'studio-config.local.json'),
      JSON.stringify(
        {
          workspaceRoot: tmpWs,
          overrides: {
            'open-topic': {
              demo: tmpDemoOverride,
            },
          },
        },
        null,
        2
      )
    );

    // 2. Reject any extra or path-like body fields with 400 (.strict())
    for (const badBody of [
      { slug: 'open-topic', target: 'root', app: 'cursor', path: '/etc/passwd' },
      { slug: 'open-topic', target: 'root', app: 'cursor', absPath: tmpWs },
      { slug: 'open-topic', target: 'root', app: 'cursor', dir: '/tmp' },
      { slug: 'open-topic', target: 'video', app: 'unknown-ide' },
      { slug: '../bad', target: 'video', app: 'cursor' },
      '{not-json',
    ]) {
      const badRes = await openPost(
        makeJsonRequest('http://localhost/api/studio/open-workspace', badBody)
      );
      assert.equal(badRes.status, 400);
    }

    // 3. Before handoff init -> video directory does not exist -> 404
    const notInitRes = await openPost(
      makeJsonRequest('http://localhost/api/studio/open-workspace', {
        slug: 'open-topic',
        target: 'video',
        app: 'cursor',
      })
    );
    assert.equal(notInitRes.status, 404);
    assert.equal(launchedCalls.length, 0);

    // 4. Escaping symlink -> 403 and launcher NEVER called
    fs.symlinkSync(tmpOutside, path.join(tmpWs, 'sym-open-topic'), 'dir');
    const escapeRes = await openPost(
      makeJsonRequest('http://localhost/api/studio/open-workspace', {
        slug: 'sym-open-topic',
        target: 'root',
        app: 'finder',
      })
    );
    assert.equal(escapeRes.status, 403);
    assert.equal(launchedCalls.length, 0);

    // 5. Initialize open-topic, then invoke finder, cursor, vscode, orca
    const initRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', { slug: 'open-topic' })
    );
    assert.equal(initRes.status, 200);

    const realRoot = path.join(fs.realpathSync(tmpWs), 'open-topic');
    const realVideo = path.join(realRoot, 'video');
    const realDemo = fs.realpathSync(tmpDemoOverride);

    const cases: Array<{
      target: 'root' | 'video' | 'demo';
      app: 'finder' | 'cursor' | 'vscode' | 'orca';
      expectedCommand: { command: string; args: string[] };
      expectedLogical: string;
      expectedOverridden: boolean;
    }> = [
      {
        target: 'root',
        app: 'finder',
        expectedCommand: { command: 'open', args: [realRoot] },
        expectedLogical: 'open-topic',
        expectedOverridden: false,
      },
      {
        target: 'video',
        app: 'cursor',
        expectedCommand: { command: 'open', args: ['-a', 'Cursor', realVideo] },
        expectedLogical: 'open-topic/video',
        expectedOverridden: false,
      },
      {
        target: 'video',
        app: 'vscode',
        expectedCommand: {
          command: 'open',
          args: ['-a', 'Visual Studio Code', realVideo],
        },
        expectedLogical: 'open-topic/video',
        expectedOverridden: false,
      },
      {
        target: 'demo',
        app: 'orca',
        expectedCommand: { command: 'open', args: ['-a', 'Orca', realDemo] },
        expectedLogical: 'open-topic/demo',
        expectedOverridden: true,
      },
    ];

    for (const c of cases) {
      const beforeCount: number = launchedCalls.length;
      const res = await openPost(
        makeJsonRequest('http://localhost/api/studio/open-workspace', {
          slug: 'open-topic',
          target: c.target,
          app: c.app,
        })
      );
      assert.equal(res.status, 200);
      const json = (await res.json()) as {
        ok: boolean;
        target: string;
        app: string;
        resolvedLogicalPath: string;
        overridden?: boolean;
      };
      assert.equal(json.ok, true);
      assert.equal(json.target, c.target);
      assert.equal(json.app, c.app);
      assert.equal(json.resolvedLogicalPath, c.expectedLogical);
      assert.equal(json.overridden, c.expectedOverridden);
      assert.equal(json.resolvedLogicalPath.startsWith('/'), false);
      assert.equal(launchedCalls.length, beforeCount + 1);
      assert.deepEqual(launchedCalls[launchedCalls.length - 1], c.expectedCommand);
    }

    // 5b. Windows Studio launches must not route through cmd.exe
    const winLaunches: Array<{ command: string; args: string[] }> = [];
    const openWin = createStudioOpenWorkspacePostHandler({
      getCorpusManager: () => manager,
      platform: 'win32',
      launchApp: async (launch) => {
        winLaunches.push(launch);
      },
    });

    const winEditorRes = await openWin(
      makeJsonRequest('http://localhost/api/studio/open-workspace', {
        slug: 'open-topic',
        target: 'video',
        app: 'cursor',
      })
    );
    assert.equal(winEditorRes.status, 200);
    assert.equal(winLaunches.at(-1)?.command, 'rundll32.exe');
    assert.equal(winLaunches.at(-1)?.args[0], 'url.dll,FileProtocolHandler');
    assert.match(winLaunches.at(-1)?.args[1] ?? '', /^cursor:\/\/file\//);
    assert.equal(
      winLaunches.at(-1)?.args.some((arg) => arg === 'cmd.exe' || arg === '/c'),
      false
    );

    const winFinderRes = await openWin(
      makeJsonRequest('http://localhost/api/studio/open-workspace', {
        slug: 'open-topic',
        target: 'root',
        app: 'finder',
      })
    );
    assert.equal(winFinderRes.status, 200);
    assert.equal(winLaunches.at(-1)?.command, 'explorer.exe');
    assert.equal(
      winLaunches.at(-1)?.args.some((arg) => arg === 'cmd.exe' || arg === '/c'),
      false
    );

    // 6. Nested symlink inside overrides[slug].demo escaping outside override root is blocked
    fs.symlinkSync(tmpOutside, path.join(tmpDemoOverride, 'escaped-subdir'), 'dir');
    const overridePacket = manager.getPayload().packets.find((p) => p.slug === 'open-topic')!;
    const escapedDemoChild = resolveSafeWorkspacePath(
      loadWorkspaceConfig(tmpKb),
      overridePacket,
      'demo/escaped-subdir',
      { allowMissingLeaf: false }
    );
    assert.equal(escapedDemoChild.ok, false);
    if (!escapedDemoChild.ok) assert.equal(escapedDemoChild.status, 403);

    // 7. POST /api/studio/handoff action='refresh' probes external storyboard.json & render-manifest.json on demand
    writeFile(
      path.join(tmpWs, 'open-topic', '.studio-handoff', 'render-manifest.json'),
      JSON.stringify({
        version: 1,
        slug: 'open-topic',
        consumedSourceHash: 'stale-consumed-hash',
      })
    );
    const refreshRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', {
        slug: 'open-topic',
        action: 'refresh',
      })
    );
    assert.equal(refreshRes.status, 200);
    const refreshJson = (await refreshRes.json()) as {
      ok: boolean;
      action: string;
      workspaceStatus: { driftState: string; consumedSourceHash: string | null };
    };
    assert.equal(refreshJson.ok, true);
    assert.equal(refreshJson.action, 'refresh');
    assert.equal(refreshJson.workspaceStatus.driftState, 'render-stale');
    assert.equal(refreshJson.workspaceStatus.consumedSourceHash, 'stale-consumed-hash');
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
    fs.rmSync(tmpOutside, { recursive: true, force: true });
    fs.rmSync(tmpDemoOverride, { recursive: true, force: true });
  }
});

test('GET /api/studio/corpus and POST /api/studio/handoff ignore escaping symlinks for packet markdown files inside studio/<slug>/', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-packet-symlink-kb-'));
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-packet-symlink-ext-'));
  const tmpOutside = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ws-packet-symlink-out-'));
  try {
    writeFile(
      path.join(tmpKb, '.kb', 'studio-config.local.json'),
      JSON.stringify({ workspaceRoot: tmpWs }, null, 2)
    );

    writeFile(
      path.join(tmpOutside, 'outside-article.md'),
      `---
title: OUTSIDE_SYMLINK_ARTICLE_SECRET
---
# OUTSIDE_SYMLINK_ARTICLE_SECRET

## 外部密文章节

\`\`\`mermaid
flowchart LR
  A[OUTSIDE_MERMAID_SECRET] --> B[Leak]
\`\`\`
`
    );

    writeFile(
      path.join(tmpOutside, 'outside-script.md'),
      `# OUTSIDE_SYMLINK_SCRIPT_SECRET

## Scene 01 · Outside Escape

<!-- studio:scene id=s99 type=hook-card article_ref=01-article.md#外部密文章节 target_sec=15 -->

> OUTSIDE_NARRATION_SECRET
`
    );

    // Packet with real 00-brief.md + 02-video-script.md, but symlinked 01-article.md pointing outside kbRoot
    const pktDir = path.join(tmpKb, 'studio', 'sym-article-pkt');
    fs.mkdirSync(pktDir, { recursive: true });
    writeFile(
      path.join(pktDir, '00-brief.md'),
      `---
title: Symlink Article Containment
slug: sym-article-pkt
stage: video-scripting
redaction_profile: strict
workspace:
  subpath: sym-article-pkt
  tracks: [video]
---
# Symlink Article Containment
`
    );
    fs.symlinkSync(
      path.join(tmpOutside, 'outside-article.md'),
      path.join(pktDir, '01-article.md')
    );
    fs.copyFileSync(
      path.join(TEMPLATES_DIR, '09-studio-video-script.template.md'),
      path.join(pktDir, '02-video-script.md')
    );

    // Second packet with real 00-brief.md + symlinked 02-video-script.md pointing outside kbRoot
    const symScriptDir = path.join(tmpKb, 'studio', 'sym-script-pkt');
    fs.mkdirSync(symScriptDir, { recursive: true });
    writeFile(
      path.join(symScriptDir, '00-brief.md'),
      `---
title: Symlink Script Containment
slug: sym-script-pkt
stage: video-scripting
redaction_profile: strict
workspace:
  subpath: sym-script-pkt
  tracks: [video]
---
# Symlink Script Containment
`
    );
    fs.symlinkSync(
      path.join(tmpOutside, 'outside-script.md'),
      path.join(symScriptDir, '02-video-script.md')
    );

    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const handoffPost = createStudioHandoffPostHandler({ getCorpusManager: () => manager });

    const corpusRes = await corpusGet();
    assert.equal(corpusRes.status, 200);
    const corpusRaw = await corpusRes.text();
    assert.equal(corpusRaw.includes('OUTSIDE_SYMLINK_ARTICLE_SECRET'), false);
    assert.equal(corpusRaw.includes('OUTSIDE_MERMAID_SECRET'), false);
    assert.equal(corpusRaw.includes('OUTSIDE_SYMLINK_SCRIPT_SECRET'), false);
    assert.equal(corpusRaw.includes('OUTSIDE_NARRATION_SECRET'), false);

    const corpusPayload = JSON.parse(corpusRaw) as StudioCorpusPayload;
    const artPkt = corpusPayload.packets.find((p) => p.slug === 'sym-article-pkt');
    assert.ok(artPkt);
    assert.equal(artPkt.files.article.exists, false);
    assert.deepEqual(artPkt.storyboard?.articleAssets, []);

    const scriptPkt = corpusPayload.packets.find((p) => p.slug === 'sym-script-pkt');
    assert.ok(scriptPkt);
    assert.equal(scriptPkt.files.videoScript.exists, false);
    assert.equal(scriptPkt.sceneCount, 0);

    // Handoff must never export outside symlink content into storyboard.json
    const handoffRes = await handoffPost(
      makeJsonRequest('http://localhost/api/studio/handoff', { slug: 'sym-article-pkt' })
    );
    assert.equal(handoffRes.status, 200);
    const storyboardRaw = fs.readFileSync(
      path.join(tmpWs, 'sym-article-pkt', '.studio-handoff', 'storyboard.json'),
      'utf8'
    );
    assert.equal(storyboardRaw.includes('OUTSIDE_SYMLINK_ARTICLE_SECRET'), false);
    assert.equal(storyboardRaw.includes('OUTSIDE_MERMAID_SECRET'), false);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
    fs.rmSync(tmpOutside, { recursive: true, force: true });
  }
});
