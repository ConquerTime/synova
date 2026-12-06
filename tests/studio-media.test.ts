import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import { buildStudioMediaUrl } from '../src/lib/studio/client-api';
import {
  createStudioCorpusGetHandler,
  createStudioHandoffPostHandler,
  createStudioMediaGetHandler,
} from '../src/lib/studio/http-handlers';
import type { StoryboardHandoff, StudioCorpusPayload, WorkspaceStatus } from '../src/lib/studio/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');
const TEMPLATES_DIR = path.join(APP_ROOT, 'doc-templates');

function writeText(absPath: string, content: string): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}

function writeBinary(absPath: string, bytes: Uint8Array): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, bytes);
}

function setupMediaPacket(
  kbRoot: string,
  slug = 'media-topic',
  opts?: { subpath?: string; tracks?: string[] }
): string {
  const dir = path.join(kbRoot, 'studio', slug);
  fs.mkdirSync(dir, { recursive: true });

  writeText(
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

  const subpath = opts?.subpath ?? slug;
  const tracksYaml = (opts?.tracks ?? ['video']).join(', ');
  writeText(
    path.join(dir, '00-brief.md'),
    `---
title: 示例视频审片选题
slug: ${slug}
stage: animating
redaction_profile: strict
based_on:
  - ../../wiki/example-domain/01-sample-topic.md
workspace:
  subpath: ${subpath}
  tracks: [${tracksYaml}]
---
# 示例视频审片选题
`
  );

  fs.copyFileSync(
    path.join(TEMPLATES_DIR, '08-studio-article.template.md'),
    path.join(dir, '01-article.md')
  );
  fs.copyFileSync(
    path.join(TEMPLATES_DIR, '09-studio-video-script.template.md'),
    path.join(dir, '02-video-script.md')
  );

  return dir;
}

function makeMediaRequest(slug: string, assetSegments: string[], rangeHeader?: string): [
  Request,
  { params: Promise<{ slug: string; assetPath: string[] }> },
] {
  const headers = new Headers();
  if (rangeHeader !== undefined) {
    headers.set('Range', rangeHeader);
  }
  const req = new Request(
    `http://localhost/api/studio/media/${encodeURIComponent(slug)}/${assetSegments.join('/')}`,
    { method: 'GET', headers }
  );
  return [
    req,
    {
      params: Promise.resolve({
        slug,
        assetPath: assetSegments,
      }),
    },
  ];
}

test('GET /api/studio/media streams full 200 and partial 206 byte ranges accurately with Accept-Ranges and Content-Type', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s1-kb-'));
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s1-ws-'));

  try {
    writeText(
      path.join(tmpKb, '.kb', 'studio-config.local.json'),
      JSON.stringify({ workspaceRoot: tmpWs }, null, 2)
    );
    setupMediaPacket(tmpKb, 'media-topic');

    // Deterministic 64-byte binary payload for .mp4, 32 bytes for .wav, 8 bytes for .png
    const mp4Bytes = Uint8Array.from({ length: 64 }, (_, i) => (i * 7 + 3) & 0xff);
    const wavBytes = Uint8Array.from({ length: 32 }, (_, i) => (i + 65) & 0xff);
    const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    writeBinary(path.join(tmpWs, 'media-topic', 'video', 'out', 'preview.mp4'), mp4Bytes);
    writeBinary(path.join(tmpWs, 'media-topic', 'video', 'out', 'audio', 's01.wav'), wavBytes);
    writeBinary(path.join(tmpWs, 'media-topic', 'video', 'out', 'frames', 's01.png'), pngBytes);

    const manager = new StudioCorpusManager(tmpKb);
    const mediaGet = createStudioMediaGetHandler({ getCorpusManager: () => manager });

    // 1. Full 200 response when Range header is omitted
    const [reqFull, ctxFull] = makeMediaRequest('media-topic', ['video', 'out', 'preview.mp4']);
    const resFull = await mediaGet(reqFull, ctxFull);
    assert.equal(resFull.status, 200);
    assert.equal(resFull.headers.get('accept-ranges'), 'bytes');
    assert.equal(resFull.headers.get('content-type'), 'video/mp4');
    assert.equal(resFull.headers.get('content-length'), '64');
    assert.equal(resFull.headers.get('content-range'), null);
    const fullBuf = new Uint8Array(await resFull.arrayBuffer());
    assert.deepEqual(fullBuf, mp4Bytes);

    // 2. Bounded Range: bytes=0-15 -> 206 Partial Content
    const [reqSlice, ctxSlice] = makeMediaRequest(
      'media-topic',
      ['video', 'out', 'preview.mp4'],
      'bytes=0-15'
    );
    const resSlice = await mediaGet(reqSlice, ctxSlice);
    assert.equal(resSlice.status, 206);
    assert.equal(resSlice.headers.get('accept-ranges'), 'bytes');
    assert.equal(resSlice.headers.get('content-type'), 'video/mp4');
    assert.equal(resSlice.headers.get('content-range'), 'bytes 0-15/64');
    assert.equal(resSlice.headers.get('content-length'), '16');
    const sliceBuf = new Uint8Array(await resSlice.arrayBuffer());
    assert.deepEqual(sliceBuf, mp4Bytes.slice(0, 16));

    // 3. Open-ended Range: bytes=16- -> 206 Partial Content
    const [reqOpen, ctxOpen] = makeMediaRequest(
      'media-topic',
      ['video', 'out', 'preview.mp4'],
      'bytes=16-'
    );
    const resOpen = await mediaGet(reqOpen, ctxOpen);
    assert.equal(resOpen.status, 206);
    assert.equal(resOpen.headers.get('accept-ranges'), 'bytes');
    assert.equal(resOpen.headers.get('content-range'), 'bytes 16-63/64');
    assert.equal(resOpen.headers.get('content-length'), '48');
    const openBuf = new Uint8Array(await resOpen.arrayBuffer());
    assert.deepEqual(openBuf, mp4Bytes.slice(16));

    // 4. Suffix Range: bytes=-10 -> 206 last 10 bytes
    const [reqSuffix, ctxSuffix] = makeMediaRequest(
      'media-topic',
      ['video', 'out', 'preview.mp4'],
      'bytes=-10'
    );
    const resSuffix = await mediaGet(reqSuffix, ctxSuffix);
    assert.equal(resSuffix.status, 206);
    assert.equal(resSuffix.headers.get('content-range'), 'bytes 54-63/64');
    assert.equal(resSuffix.headers.get('content-length'), '10');
    const suffixBuf = new Uint8Array(await resSuffix.arrayBuffer());
    assert.deepEqual(suffixBuf, mp4Bytes.slice(54));

    // 5. Clamped end Range: bytes=50-9999 -> 206 bytes 50-63/64
    const [reqClamp, ctxClamp] = makeMediaRequest(
      'media-topic',
      ['video', 'out', 'preview.mp4'],
      'bytes=50-9999'
    );
    const resClamp = await mediaGet(reqClamp, ctxClamp);
    assert.equal(resClamp.status, 206);
    assert.equal(resClamp.headers.get('content-range'), 'bytes 50-63/64');
    assert.equal(resClamp.headers.get('content-length'), '14');
    assert.deepEqual(new Uint8Array(await resClamp.arrayBuffer()), mp4Bytes.slice(50));

    // 6. Nested wav & png MIME types
    const [reqWav, ctxWav] = makeMediaRequest('media-topic', ['video', 'out', 'audio', 's01.wav']);
    const resWav = await mediaGet(reqWav, ctxWav);
    assert.equal(resWav.status, 200);
    assert.equal(resWav.headers.get('content-type'), 'audio/wav');
    assert.deepEqual(new Uint8Array(await resWav.arrayBuffer()), wavBytes);

    const [reqPng, ctxPng] = makeMediaRequest('media-topic', ['video', 'out', 'frames', 's01.png']);
    const resPng = await mediaGet(reqPng, ctxPng);
    assert.equal(resPng.status, 200);
    assert.equal(resPng.headers.get('content-type'), 'image/png');
    assert.deepEqual(new Uint8Array(await resPng.arrayBuffer()), pngBytes);

    // 7. Remaining whitelisted extensions (.webm, .mp3, .jpg) & cancelling stream cleanly
    const webmBytes = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]);
    const mp3Bytes = Uint8Array.from([0x49, 0x44, 0x33, 0x03]);
    const jpgBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
    writeBinary(path.join(tmpWs, 'media-topic', 'video', 'out', 'clip.webm'), webmBytes);
    writeBinary(path.join(tmpWs, 'media-topic', 'video', 'out', 'voice.mp3'), mp3Bytes);
    writeBinary(path.join(tmpWs, 'media-topic', 'video', 'out', 'thumb.jpg'), jpgBytes);

    const [reqWebm, ctxWebm] = makeMediaRequest('media-topic', ['video', 'out', 'clip.webm']);
    const resWebm = await mediaGet(reqWebm, ctxWebm);
    assert.equal(resWebm.status, 200);
    assert.equal(resWebm.headers.get('content-type'), 'video/webm');
    await resWebm.body?.cancel();

    const [reqMp3, ctxMp3] = makeMediaRequest('media-topic', ['video', 'out', 'voice.mp3']);
    const resMp3 = await mediaGet(reqMp3, ctxMp3);
    assert.equal(resMp3.status, 200);
    assert.equal(resMp3.headers.get('content-type'), 'audio/mpeg');
    assert.deepEqual(new Uint8Array(await resMp3.arrayBuffer()), mp3Bytes);

    const [reqJpg, ctxJpg] = makeMediaRequest('media-topic', ['video', 'out', 'thumb.jpg']);
    const resJpg = await mediaGet(reqJpg, ctxJpg);
    assert.equal(resJpg.status, 200);
    assert.equal(resJpg.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(new Uint8Array(await resJpg.arrayBuffer()), jpgBytes);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('GET /api/studio/media returns 416 for unsatisfiable/malformed Range headers and handles 0-byte files', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s2-416-kb-'));
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s2-416-ws-'));

  try {
    writeText(
      path.join(tmpKb, '.kb', 'studio-config.local.json'),
      JSON.stringify({ workspaceRoot: tmpWs }, null, 2)
    );
    setupMediaPacket(tmpKb, 'range-topic');
    writeBinary(
      path.join(tmpWs, 'range-topic', 'video', 'out', 'preview.mp4'),
      Uint8Array.from({ length: 64 }, (_, i) => i)
    );
    writeBinary(path.join(tmpWs, 'range-topic', 'video', 'out', 'empty.mp4'), new Uint8Array(0));

    const manager = new StudioCorpusManager(tmpKb);
    const mediaGet = createStudioMediaGetHandler({ getCorpusManager: () => manager });

    for (const badRange of [
      'bytes=64-',
      'bytes=999-1000',
      'bytes=20-10',
      'bytes=-0',
      'bytes=0-1, 4-5',
      'items=0-10',
      'bytes=abc-def',
      'bytes=-',
      'bytes=-5-10',
      '',
    ]) {
      const [req, ctx] = makeMediaRequest(
        'range-topic',
        ['video', 'out', 'preview.mp4'],
        badRange
      );
      const res = await mediaGet(req, ctx);
      assert.equal(res.status, 416, `expected 416 for Range: ${badRange}`);
      assert.equal(res.headers.get('accept-ranges'), 'bytes');
      assert.equal(res.headers.get('content-range'), 'bytes */64');
    }

    // 0-byte file: full GET succeeds with 200 (0 bytes), Range request gets 416
    const [reqEmptyFull, ctxEmptyFull] = makeMediaRequest('range-topic', ['video', 'out', 'empty.mp4']);
    const resEmptyFull = await mediaGet(reqEmptyFull, ctxEmptyFull);
    assert.equal(resEmptyFull.status, 200);
    assert.equal(resEmptyFull.headers.get('content-length'), '0');
    assert.equal((await resEmptyFull.arrayBuffer()).byteLength, 0);

    const [reqEmptyRange, ctxEmptyRange] = makeMediaRequest(
      'range-topic',
      ['video', 'out', 'empty.mp4'],
      'bytes=0-0'
    );
    const resEmptyRange = await mediaGet(reqEmptyRange, ctxEmptyRange);
    assert.equal(resEmptyRange.status, 416);
    assert.equal(resEmptyRange.headers.get('content-range'), 'bytes */0');
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('GET /api/studio/media blocks 403 forbidden directories, extensions, traversals, escaping symlinks, and returns 404 when unmounted or missing', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s2-sec-kb-'));
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s2-sec-ws-'));
  const tmpOutside = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s2-sec-out-'));
  const tmpVideoOverride = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s2-sec-ov-'));

  try {
    setupMediaPacket(tmpKb, 'sec-topic', { tracks: ['video', 'demo'] });
    setupMediaPacket(tmpKb, 'ov-topic', { tracks: ['video'] });
    setupMediaPacket(tmpKb, 'bad-subpath-topic', { subpath: '../outside' });

    const manager = new StudioCorpusManager(tmpKb);
    const mediaGet = createStudioMediaGetHandler({ getCorpusManager: () => manager });

    // 1. Before mounting workspace config: whitelisted missing/unmounted -> 404; forbidden path/ext -> still 403
    const [reqUnmounted, ctxUnmounted] = makeMediaRequest('sec-topic', ['video', 'out', 'preview.mp4']);
    const resUnmounted = await mediaGet(reqUnmounted, ctxUnmounted);
    assert.equal(resUnmounted.status, 404);

    const [reqUnmountedForbidden, ctxUnmountedForbidden] = makeMediaRequest(
      'sec-topic',
      ['video', 'src', 'secret.mp4']
    );
    assert.equal((await mediaGet(reqUnmountedForbidden, ctxUnmountedForbidden)).status, 403);

    // 2. Mount workspace config with video override for 'ov-topic'
    writeText(
      path.join(tmpKb, '.kb', 'studio-config.local.json'),
      JSON.stringify(
        {
          workspaceRoot: tmpWs,
          overrides: {
            'ov-topic': {
              video: tmpVideoOverride,
            },
          },
        },
        null,
        2
      )
    );

    // Create real files in forbidden directories & forbidden extensions
    const secRoot = path.join(tmpWs, 'sec-topic');
    writeBinary(path.join(secRoot, 'video', 'src', 'secret.mp4'), Uint8Array.from([1, 2, 3]));
    writeBinary(path.join(secRoot, 'video', 'out_extra', 'preview.mp4'), Uint8Array.from([1, 2, 3]));
    writeBinary(path.join(secRoot, 'demo', 'out.mp4'), Uint8Array.from([1, 2, 3]));
    writeText(path.join(secRoot, '.studio-handoff', 'storyboard.json'), '{"secret":true}');
    writeText(path.join(secRoot, 'video', 'out', 'hack.ts'), 'export const x = 1;');
    writeText(path.join(secRoot, 'video', 'out', 'data.json'), '{}');
    writeText(path.join(secRoot, 'video', 'out', 'run.sh'), '#!/bin/sh');
    writeText(path.join(secRoot, 'video', 'out', '.env'), 'SECRET=1');
    writeText(path.join(secRoot, 'video', 'out', 'vector.svg'), '<svg/>');
    writeBinary(path.join(secRoot, 'video', 'out', 'photo.jpeg'), Uint8Array.from([0xff, 0xd8]));
    fs.mkdirSync(path.join(secRoot, 'video', 'out', 'folder.mp4'), { recursive: true });

    // Create outside secret + real symlinks (outside escape, intra-workspace escape, subdir escape, dangling)
    const outsideSecret = path.join(tmpOutside, 'secret.mp4');
    writeBinary(outsideSecret, Uint8Array.from([9, 9, 9]));
    fs.symlinkSync(outsideSecret, path.join(secRoot, 'video', 'out', 'escape-out.mp4'));
    fs.symlinkSync(
      path.join('..', 'src', 'secret.mp4'),
      path.join(secRoot, 'video', 'out', 'intra-leak.mp4')
    );
    fs.symlinkSync(
      path.join(tmpOutside, 'ghost.mp4'),
      path.join(secRoot, 'video', 'out', 'dangling.mp4')
    );
    fs.symlinkSync(tmpOutside, path.join(secRoot, 'video', 'out', 'dir-escape'), 'dir');

    const forbiddenSegmentsList: string[][] = [
      ['video', 'src', 'secret.mp4'],
      ['video', 'out_extra', 'preview.mp4'],
      ['demo', 'out.mp4'],
      ['.studio-handoff', 'storyboard.json'],
      ['video', 'out'],
      ['video', 'out', 'hack.ts'],
      ['video', 'out', 'data.json'],
      ['video', 'out', 'run.sh'],
      ['video', 'out', '.env'],
      ['video', 'out', 'vector.svg'],
      ['video', 'out', 'photo.jpeg'],
      ['video', 'out', 'folder.mp4'],
      ['video', 'out', '..', 'src', 'secret.mp4'],
      ['video', 'out', '.', 'hack.ts'],
      ['video', 'out', '..%2F..%2Fsecret.mp4'],
      ['video', 'out\\hack.ts'],
      ['video', 'out', 'escape-out.mp4'],
      ['video', 'out', 'intra-leak.mp4'],
      ['video', 'out', 'dangling.mp4'],
      ['video', 'out', 'dir-escape', 'secret.mp4'],
      [],
    ];

    for (const segs of forbiddenSegmentsList) {
      const [req, ctx] = makeMediaRequest('sec-topic', segs);
      const res = await mediaGet(req, ctx);
      assert.equal(res.status, 403, `expected 403 for ${JSON.stringify(segs)}`);
    }

    // Invalid slug & invalid brief subpath -> 403
    const [reqBadSlug, ctxBadSlug] = makeMediaRequest('../escape', ['video', 'out', 'preview.mp4']);
    assert.equal((await mediaGet(reqBadSlug, ctxBadSlug)).status, 403);

    const [reqBadSubpath, ctxBadSubpath] = makeMediaRequest('bad-subpath-topic', [
      'video',
      'out',
      'preview.mp4',
    ]);
    assert.equal((await mediaGet(reqBadSubpath, ctxBadSubpath)).status, 403);

    // Unknown slug & missing whitelisted file -> 404
    const [reqUnknown, ctxUnknown] = makeMediaRequest('unknown-topic', [
      'video',
      'out',
      'preview.mp4',
    ]);
    assert.equal((await mediaGet(reqUnknown, ctxUnknown)).status, 404);

    const [reqMissing, ctxMissing] = makeMediaRequest('sec-topic', [
      'video',
      'out',
      'not-rendered-yet.mp4',
    ]);
    assert.equal((await mediaGet(reqMissing, ctxMissing)).status, 404);

    // Override video root works for safe file & blocks escaping symlink inside override
    const ovBytes = Uint8Array.from([0x00, 0x00, 0x01, 0xba]);
    writeBinary(path.join(tmpVideoOverride, 'out', 'preview.mp4'), ovBytes);
    fs.symlinkSync(outsideSecret, path.join(tmpVideoOverride, 'out', 'escape.mp4'));

    const [reqOvOk, ctxOvOk] = makeMediaRequest('ov-topic', ['video', 'out', 'preview.mp4']);
    const resOvOk = await mediaGet(reqOvOk, ctxOvOk);
    assert.equal(resOvOk.status, 200);
    assert.deepEqual(new Uint8Array(await resOvOk.arrayBuffer()), ovBytes);

    const [reqOvEsc, ctxOvEsc] = makeMediaRequest('ov-topic', ['video', 'out', 'escape.mp4']);
    assert.equal((await mediaGet(reqOvEsc, ctxOvEsc)).status, 403);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
    fs.rmSync(tmpOutside, { recursive: true, force: true });
    fs.rmSync(tmpVideoOverride, { recursive: true, force: true });
  }
});

test('render-manifest.json readback completes 5-state drift machine (uninitialized / synced / script-drifted / render-stale / up-to-date) and sanitizes scene media paths', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s3-kb-'));
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s3-ws-'));
  const tmpOutside = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-media-s3-out-'));

  try {
    writeText(
      path.join(tmpKb, '.kb', 'studio-config.local.json'),
      JSON.stringify({ workspaceRoot: tmpWs }, null, 2)
    );
    const packetDir = setupMediaPacket(tmpKb, 'manifest-topic');

    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const handoffPost = createStudioHandoffPostHandler({ getCorpusManager: () => manager });

    // 1. uninitialized before storyboard.json exists
    const c1 = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const pkt1 = c1.packets.find((p) => p.slug === 'manifest-topic')!;
    assert.equal(pkt1.workspaceStatus?.driftState, 'uninitialized');
    assert.equal(pkt1.workspaceStatus?.renderManifest, undefined);

    // 2. synced after init_and_sync with no render-manifest.json
    const syncRes = await handoffPost(
      new Request('http://localhost/api/studio/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'manifest-topic', action: 'init_and_sync' }),
      })
    );
    assert.equal(syncRes.status, 200);
    const syncJson = (await syncRes.json()) as {
      storyboard: StoryboardHandoff;
      workspaceStatus: WorkspaceStatus;
    };
    assert.equal(syncJson.workspaceStatus.driftState, 'synced');
    assert.equal(syncJson.workspaceStatus.previewVideoAvailable, false);
    assert.equal(syncJson.workspaceStatus.renderManifest, undefined);

    // Prepare real media outputs + unsafe/missing files for sanitization checks
    const wsRoot = path.join(tmpWs, 'manifest-topic');
    writeBinary(path.join(wsRoot, 'video', 'out', 'preview.mp4'), Uint8Array.from([1, 2, 3, 4]));
    writeBinary(path.join(wsRoot, 'video', 'out', 'mix.wav'), Uint8Array.from([5, 6, 7, 8]));
    writeBinary(path.join(wsRoot, 'video', 'out', 'audio', 's01.wav'), Uint8Array.from([9, 10]));
    writeBinary(path.join(wsRoot, 'video', 'out', 'audio', 's03.wav'), Uint8Array.from([11, 12]));
    writeBinary(path.join(wsRoot, 'video', 'out', 'frames', 's01.png'), Uint8Array.from([13, 14]));
    writeBinary(path.join(wsRoot, 'video', 'src', 'secret.png'), Uint8Array.from([15, 16]));
    const outsidePng = path.join(tmpOutside, 'secret.png');
    writeBinary(outsidePng, Uint8Array.from([17, 18]));
    fs.symlinkSync(outsidePng, path.join(wsRoot, 'video', 'out', 'escape.png'));

    // 3. Matching render-manifest.json -> up-to-date + sanitized scene telemetry
    const manifestPath = path.join(wsRoot, '.studio-handoff', 'render-manifest.json');
    writeText(
      manifestPath,
      JSON.stringify(
        {
          version: 1,
          slug: 'manifest-topic',
          generatedAt: '2026-12-03T06:00:00Z',
          consumedSourceHash: syncJson.storyboard.sourceHash,
          previewVideoRelPath: 'video/out/preview.mp4',
          previewAudioRelPath: 'video/out/mix.wav',
          scenes: [
            {
              id: 's01',
              actualSec: 19.4,
              audioPath: 'video/out/audio/s01.wav',
              thumbnailPath: 'video/out/frames/s01.png',
            },
            {
              id: 's02',
              actualSec: 26.8,
              audioPath: 'video/out/missing.wav',
              thumbnailPath: '../src/secret.png',
            },
            {
              id: 's03',
              actualSec: 31.2,
              audioPath: 'video/out/audio/s03.wav',
              thumbnailPath: 'video/out/escape.png',
            },
          ],
        },
        null,
        2
      )
    );

    const c2 = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const pkt2 = c2.packets.find((p) => p.slug === 'manifest-topic')!;
    assert.equal(pkt2.workspaceStatus?.driftState, 'up-to-date');
    assert.equal(pkt2.workspaceStatus?.previewVideoAvailable, true);
    assert.equal(pkt2.workspaceStatus?.previewVideoRelPath, 'video/out/preview.mp4');
    assert.equal(pkt2.workspaceStatus?.renderManifest?.generatedAt, '2026-12-03T06:00:00Z');
    assert.equal(
      pkt2.workspaceStatus?.renderManifest?.consumedSourceHash,
      syncJson.storyboard.sourceHash
    );
    assert.equal(pkt2.workspaceStatus?.renderManifest?.previewAudioRelPath, 'video/out/mix.wav');
    assert.deepEqual(pkt2.workspaceStatus?.renderManifest?.scenes.s01, {
      actualSec: 19.4,
      audioPath: 'video/out/audio/s01.wav',
      thumbnailPath: 'video/out/frames/s01.png',
    });
    assert.deepEqual(pkt2.workspaceStatus?.renderManifest?.scenes.s02, {
      actualSec: 26.8,
      audioPath: null,
      thumbnailPath: null,
    });
    assert.deepEqual(pkt2.workspaceStatus?.renderManifest?.scenes.s03, {
      actualSec: 31.2,
      audioPath: 'video/out/audio/s03.wav',
      thumbnailPath: null,
    });

    // End-to-end check: buildStudioMediaUrl + mediaGet with sanitized manifest paths
    const mediaGet = createStudioMediaGetHandler({ getCorpusManager: () => manager });
    const previewRel = pkt2.workspaceStatus!.previewVideoRelPath!;
    assert.equal(
      buildStudioMediaUrl('manifest-topic', previewRel),
      '/api/studio/media/manifest-topic/video/out/preview.mp4'
    );
    const [reqPreview, ctxPreview] = makeMediaRequest(
      'manifest-topic',
      previewRel.split('/'),
      'bytes=1-2'
    );
    const resPreview = await mediaGet(reqPreview, ctxPreview);
    assert.equal(resPreview.status, 206);
    assert.equal(resPreview.headers.get('content-range'), 'bytes 1-2/4');
    assert.deepEqual(new Uint8Array(await resPreview.arrayBuffer()), Uint8Array.from([2, 3]));

    // POST /api/studio/handoff action=refresh also reflects up-to-date + renderManifest
    const refreshRes = await handoffPost(
      new Request('http://localhost/api/studio/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'manifest-topic', action: 'refresh' }),
      })
    );
    assert.equal(refreshRes.status, 200);
    const refreshJson = (await refreshRes.json()) as { workspaceStatus: WorkspaceStatus };
    assert.equal(refreshJson.workspaceStatus.driftState, 'up-to-date');
    assert.equal(refreshJson.workspaceStatus.previewVideoAvailable, true);
    assert.equal(refreshJson.workspaceStatus.renderManifest?.scenes.s01.actualSec, 19.4);

    // 4. render-manifest.json missing consumedSourceHash or pointing previewVideo outside video/out -> render-stale & previewVideoAvailable=false
    writeText(
      manifestPath,
      JSON.stringify({
        version: 1,
        slug: 'manifest-topic',
        previewVideoRelPath: 'video/src/secret.mp4',
      })
    );
    const cNoHash = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const pktNoHash = cNoHash.packets.find((p) => p.slug === 'manifest-topic')!;
    assert.equal(pktNoHash.workspaceStatus?.driftState, 'render-stale');
    assert.equal(pktNoHash.workspaceStatus?.previewVideoAvailable, false);
    assert.equal(pktNoHash.workspaceStatus?.previewVideoRelPath, null);

    // Restore valid render-manifest.json
    writeText(
      manifestPath,
      JSON.stringify({
        version: 1,
        slug: 'manifest-topic',
        consumedSourceHash: syncJson.storyboard.sourceHash,
        previewVideoRelPath: 'video/out/preview.mp4',
      })
    );

    // 5. Edit 02-video-script.md -> script-drifted; then sync storyboard without re-rendering -> render-stale
    const scriptPath = path.join(packetDir, '02-video-script.md');
    const origScript = fs.readFileSync(scriptPath, 'utf8');
    const tmpScript = path.join(packetDir, '.02-video-script.md.tmp');
    fs.writeFileSync(
      tmpScript,
      origScript.replace('向量库越堆越慢的真正原因', '向量库越堆越慢的底层原因'),
      'utf8'
    );
    fs.renameSync(tmpScript, scriptPath);

    const cDrifted = (await (await corpusGet()).json()) as StudioCorpusPayload;
    assert.equal(
      cDrifted.packets.find((p) => p.slug === 'manifest-topic')?.workspaceStatus?.driftState,
      'script-drifted'
    );

    const resyncRes = await handoffPost(
      new Request('http://localhost/api/studio/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'manifest-topic', action: 'init_and_sync' }),
      })
    );
    assert.equal(resyncRes.status, 200);
    const resyncJson = (await resyncRes.json()) as { workspaceStatus: WorkspaceStatus };
    assert.equal(resyncJson.workspaceStatus.driftState, 'render-stale');
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
    fs.rmSync(tmpOutside, { recursive: true, force: true });
  }
});
