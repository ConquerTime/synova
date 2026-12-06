import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import { createStudioSessionGetHandler } from '../src/lib/studio/http-handlers';

function buildRequest(relPath?: string): Request {
  const url = new URL('http://localhost/api/studio/session');
  if (relPath !== undefined) {
    url.searchParams.set('relPath', relPath);
  }
  return new Request(url, { method: 'GET' });
}

function writeArchive(sessionsDir: string, fileName: string, payload: unknown): void {
  fs.mkdirSync(sessionsDir, { recursive: true });
  fs.writeFileSync(path.join(sessionsDir, fileName), JSON.stringify(payload), 'utf8');
}

test('GET /api/studio/session returns archived rawMarkdown and rejects unsafe paths', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-session-'));
  try {
    const sessionsDir = path.join(tmpKb, '.kb', 'studio-sessions');
    const archive = {
      version: 1,
      id: 'l3-2026-12-03',
      slug: 'demo-topic',
      timestamp: '2026-12-03T00:00:00.000Z',
      redactionProfile: 'strict',
      basedOnDocIds: [],
      verdict: { passed: true, summary: '无风险', fingerprintRisks: [], driftRisks: [] },
      rawMarkdown: '### 审计报告\n\n- 未发现组合反推风险',
      record: {
        id: 'l3-2026-12-03',
        timestamp: '2026-12-03T00:00:00.000Z',
        summary: '无风险',
        passed: true,
      },
    };
    writeArchive(sessionsDir, 'l3-demo-topic-1.json', archive);

    const manager = new StudioCorpusManager(tmpKb);
    const handler = createStudioSessionGetHandler({ getCorpusManager: () => manager });

    // 1. Success: returns rawMarkdown plus audit metadata
    const okRes = await handler(buildRequest('.kb/studio-sessions/l3-demo-topic-1.json'));
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('cache-control'), 'no-store');
    const okPayload = (await okRes.json()) as Record<string, unknown>;
    assert.equal(okPayload.rawMarkdown, archive.rawMarkdown);
    assert.equal(okPayload.relPath, '.kb/studio-sessions/l3-demo-topic-1.json');
    assert.equal(okPayload.id, archive.id);
    assert.equal(okPayload.slug, archive.slug);
    assert.equal(okPayload.timestamp, archive.timestamp);

    // 2. Missing relPath -> 400
    const missingParam = await handler(buildRequest());
    assert.equal(missingParam.status, 400);

    // 3. Paths outside / escaping .kb/studio-sessions/ -> 403
    const unsafePaths = [
      '.kb/studio-state.json',
      '.kb/studio-sessions/../studio-state.json',
      '.kb/studio-sessions/..%2Fstudio-state.json',
      '.kb/studio-sessions/nested/l3-demo-topic-1.json',
      '.kb/studio-sessions/notes.txt',
      'studio/demo-topic/00-brief.md',
      '/tmp/example-absolute.json',
    ];
    for (const unsafePath of unsafePaths) {
      const res = await handler(buildRequest(unsafePath));
      assert.equal(res.status, 403, `expected 403 for unsafe path: ${unsafePath}`);
    }

    // 4. Missing archive file -> 404
    const notFound = await handler(buildRequest('.kb/studio-sessions/l3-missing.json'));
    assert.equal(notFound.status, 404);

    // 5. Malformed JSON -> 422
    fs.writeFileSync(path.join(sessionsDir, 'l3-broken.json'), '{not-json', 'utf8');
    const brokenRes = await handler(buildRequest('.kb/studio-sessions/l3-broken.json'));
    assert.equal(brokenRes.status, 422);

    // 6. Valid JSON without rawMarkdown -> 422
    writeArchive(sessionsDir, 'l3-no-markdown.json', { version: 1, id: 'l3-no-markdown' });
    const noMarkdownRes = await handler(buildRequest('.kb/studio-sessions/l3-no-markdown.json'));
    assert.equal(noMarkdownRes.status, 422);

    // 7. Symlinked archive file, even with valid content, is refused
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-session-outside-'));
    try {
      const outsideFile = path.join(outsideDir, 'secret.json');
      fs.writeFileSync(outsideFile, JSON.stringify({ rawMarkdown: 'secret' }), 'utf8');
      fs.symlinkSync(outsideFile, path.join(sessionsDir, 'l3-symlink.json'));
      const symlinkRes = await handler(buildRequest('.kb/studio-sessions/l3-symlink.json'));
      assert.equal(symlinkRes.status, 403);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
