import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import {
  createStudioCorpusGetHandler,
  createStudioPackPostHandler,
} from '../src/lib/studio/http-handlers';
import type {
  StudioCorpusPayload,
  StudioPackResponse,
} from '../src/lib/studio/types';

const FAKE_SECRET = 'sk-' + 'live1234567890abcdef';

function writeKbFile(root: string, relPath: string, content: string): void {
  const absPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}

function makePackRequest(body: unknown): Request {
  return new Request('http://localhost/api/studio/pack', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('POST /api/studio/pack applies alias_map, strips private markers/sections, masks blocked_terms, and never leaks secrets', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pack-redact-'));
  try {
    writeKbFile(
      tmpKb,
      '.kb/studio-redaction.local.json',
      JSON.stringify(
        {
          version: 1,
          blocked_terms: [
            'AcmeCorp',
            'proj-titan-internal',
            'SecretStaffName',
          ],
          alias_map: {
            AcmeCorp: '某头部工程团队',
            'proj-titan-internal': '某核心调度系统',
          },
          sensitive_patterns: [
            {
              id: 'ticket-id',
              label: '内部工单号',
              pattern: '\\bJIRA-[0-9]{3,}\\b',
              flags: '',
              severity: 'block',
            },
          ],
          project_policies: {
            'self/projects/titan-walkthrough.md': {
              policy: 'abstract_only',
              reason: '仅允许抽象架构，严禁暴露内部代号与私有段落',
            },
          },
        },
        null,
        2
      )
    );

    writeKbFile(
      tmpKb,
      'wiki/demo/05-memory.md',
      `---
title: Agent 分层记忆架构
domain: ai-agent
status: evergreen
---
# Agent 分层记忆架构

库存预占与释放解耦可以避免超卖。

\`\`\`ts
// sample code block
export const layer = 'semantic';
\`\`\`

\`\`\`mermaid
flowchart LR
  A[Working] --> B[Semantic]
\`\`\`
`
    );

    writeKbFile(
      tmpKb,
      'self/projects/titan-walkthrough.md',
      `---
title: proj-titan-internal 实战复盘
domain: ai-agent
status: evergreen
---
# proj-titan-internal 实战复盘

我们在 AcmeCorp 落地了 proj-titan-internal，负责人 SecretStaffName 跟踪工单 JIRA-9527，且切勿泄露 ${FAKE_SECRET}。

<!-- studio:private:start -->
绝密私有段落：真实 QPS 为 48201，内网地址 http://db.corp.internal:5432。
<!-- studio:private:end -->

## [私有] 内部故障详情

这里记录了仅限内部复盘的真实故障时间线 SECRET_TIMELINE_999。

## 公开可聊的抽象架构

将长会话上下文按半衰期异步压缩。
`
    );

    const handler = createStudioPackPostHandler({ kbRoot: tmpKb });

    const res = await handler(
      makePackRequest({
        slug: 'agent-memory-deep-dive',
        title: '为什么 Agent 记忆会衰减',
        docIds: ['wiki/demo/05-memory', 'self/projects/titan-walkthrough'],
        redactionProfile: 'strict',
        tracks: ['video'],
        createPacket: false,
      })
    );

    assert.equal(res.status, 200);
    const payload = (await res.json()) as StudioPackResponse;
    assert.equal(payload.blocked, false);
    assert.equal(payload.createdRelPath, undefined);

    // Alias replacements occurred and are reported in appliedAliases
    assert.ok(payload.contextPackMarkdown.includes('某头部工程团队'));
    assert.ok(payload.contextPackMarkdown.includes('某核心调度系统'));
    assert.ok(
      payload.appliedAliases.some(
        (a) => a.original === 'AcmeCorp' && a.replacement === '某头部工程团队' && a.count >= 1
      )
    );
    assert.ok(
      payload.appliedAliases.some(
        (a) =>
          a.original === 'proj-titan-internal' &&
          a.replacement === '某核心调度系统' &&
          a.count >= 1
      )
    );

    // Zero raw leakage of aliases, blocked terms, private markers, private headings, or secrets
    assert.equal(payload.contextPackMarkdown.includes('AcmeCorp'), false);
    assert.equal(payload.contextPackMarkdown.includes('proj-titan-internal'), false);
    assert.equal(payload.contextPackMarkdown.includes('SecretStaffName'), false);
    assert.equal(payload.contextPackMarkdown.includes('JIRA-9527'), false);
    assert.equal(payload.contextPackMarkdown.includes(FAKE_SECRET), false);
    assert.equal(payload.contextPackMarkdown.includes('48201'), false);
    assert.equal(payload.contextPackMarkdown.includes('db.corp.internal'), false);
    assert.equal(payload.contextPackMarkdown.includes('SECRET_TIMELINE_999'), false);
    assert.ok(payload.contextPackMarkdown.includes('将长会话上下文按半衰期异步压缩'));

    // Generated briefMarkdown skeleton contains valid relative based_on links
    assert.ok(payload.briefMarkdown.includes('slug: agent-memory-deep-dive'));
    assert.ok(payload.briefMarkdown.includes('stage: brief'));
    assert.ok(payload.briefMarkdown.includes('redaction_profile: strict'));
    assert.ok(payload.briefMarkdown.includes('../../wiki/demo/05-memory.md'));
    assert.ok(payload.briefMarkdown.includes('../../self/projects/titan-walkthrough.md'));
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/pack blocks forbid policy docs with 409 by default and strips/warns cleanly when stripForbidden is true', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pack-forbid-'));
  try {
    writeKbFile(
      tmpKb,
      '.kb/studio-redaction.local.json',
      JSON.stringify({
        version: 1,
        blocked_terms: ['TopSecretCore'],
        alias_map: {
          InternalGateway: '某网关服务',
        },
        sensitive_patterns: [],
        project_policies: {
          'self/projects/classified-project.md': {
            policy: 'forbid',
            reason: '涉密核心交易链路，严禁公开',
          },
          'self/projects/arch-only-project.md': {
            policy: 'abstract_only',
            reason: '仅限抽象架构图与泛化趋势',
          },
        },
      })
    );

    writeKbFile(
      tmpKb,
      'self/projects/classified-project.md',
      `---
title: TopSecretCore 机密项目
domain: system-design
status: evergreen
---
# TopSecretCore 机密项目

绝对不可外泄内容：CLASSIFIED_PAY_SECRET_XYZ。
`
    );

    writeKbFile(
      tmpKb,
      'self/projects/arch-only-project.md',
      `---
title: InternalGateway 抽象架构
domain: system-design
status: evergreen
---
# InternalGateway 抽象架构

<!-- private:start -->
内部压测秘密数字：99123 QPS
<!-- private:end -->

使用 InternalGateway 实现多活网关路由。
`
    );

    writeKbFile(
      tmpKb,
      'wiki/system-design/01-gateway.md',
      `---
title: 网关设计模式
domain: system-design
status: evergreen
---
# 网关设计模式

\`\`\`go
func route() {}
\`\`\`
`
    );

    const handler = createStudioPackPostHandler({ kbRoot: tmpKb });

    // 1. Default strict mode with forbid doc + createPacket: true -> 409 blocked, ZERO file created, ZERO secret leak
    const blockedRes = await handler(
      makePackRequest({
        slug: 'blocked-gateway-pack',
        docIds: [
          'self/projects/classified-project',
          'wiki/system-design/01-gateway',
        ],
        redactionProfile: 'strict',
        createPacket: true,
      })
    );
    assert.equal(blockedRes.status, 409);
    const blockedBody = (await blockedRes.json()) as StudioPackResponse & { error: string };
    assert.equal(blockedBody.blocked, true);
    assert.equal(blockedBody.blockedDocs.length, 1);
    assert.equal(blockedBody.blockedDocs[0].docId, 'self/projects/classified-project');
    assert.equal(blockedBody.blockedDocs[0].policy, 'forbid');
    assert.equal(blockedBody.contextPackMarkdown, '');
    assert.equal(JSON.stringify(blockedBody).includes('CLASSIFIED_PAY_SECRET_XYZ'), false);
    assert.equal(
      fs.existsSync(path.join(tmpKb, 'studio', 'blocked-gateway-pack', '00-brief.md')),
      false
    );

    // 2. Even public profile MUST still block forbid docs
    const publicBlockedRes = await handler(
      makePackRequest({
        slug: 'blocked-gateway-pack',
        docIds: ['self/projects/classified-project'],
        redactionProfile: 'public',
      })
    );
    assert.equal(publicBlockedRes.status, 409);

    // 3. stripForbidden: true -> 200, strips forbidden doc completely with warning, packs allowed docs cleanly
    const strippedRes = await handler(
      makePackRequest({
        slug: 'gateway-stripped-pack',
        docIds: [
          'self/projects/classified-project',
          'self/projects/arch-only-project',
          'wiki/system-design/01-gateway',
        ],
        redactionProfile: 'generalized',
        stripForbidden: true,
      })
    );
    assert.equal(strippedRes.status, 200);
    const strippedBody = (await strippedRes.json()) as StudioPackResponse;
    assert.equal(strippedBody.blocked, false);
    assert.equal(strippedBody.blockedDocs.length, 0);
    assert.ok(
      strippedBody.policyChecks.some(
        (c) =>
          c.docId === 'self/projects/classified-project' &&
          c.policy === 'forbid' &&
          c.action === 'stripped'
      )
    );
    assert.ok(strippedBody.warnings.some((w) => w.includes('classified-project')));
    assert.equal(strippedBody.contextPackMarkdown.includes('CLASSIFIED_PAY_SECRET_XYZ'), false);
    assert.equal(strippedBody.contextPackMarkdown.includes('TopSecretCore'), false);
    assert.equal(strippedBody.contextPackMarkdown.includes('99123'), false);
    assert.ok(strippedBody.contextPackMarkdown.includes('某网关服务'));
    // Excluded forbidden doc from based_on in briefMarkdown
    assert.equal(strippedBody.briefMarkdown.includes('classified-project.md'), false);
    assert.ok(strippedBody.briefMarkdown.includes('../../self/projects/arch-only-project.md'));
    assert.ok(strippedBody.briefMarkdown.includes('../../wiki/system-design/01-gateway.md'));

    // 4. public profile still protects abstract_only docs (strips private markers + aliases + warns)
    const publicArchRes = await handler(
      makePackRequest({
        slug: 'public-arch-pack',
        docIds: ['self/projects/arch-only-project'],
        redactionProfile: 'public',
      })
    );
    assert.equal(publicArchRes.status, 200);
    const publicArchBody = (await publicArchRes.json()) as StudioPackResponse;
    assert.equal(publicArchBody.contextPackMarkdown.includes('99123'), false);
    assert.ok(publicArchBody.contextPackMarkdown.includes('某网关服务'));
    assert.ok(publicArchBody.warnings.some((w) => w.includes('abstract_only')));
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/pack atomically initializes studio/<slug>/00-brief.md, refuses overwrite (409), and integrates with GET /api/studio/corpus', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pack-create-'));
  try {
    writeKbFile(
      tmpKb,
      '.kb/studio-redaction.local.json',
      JSON.stringify({
        version: 1,
        blocked_terms: [],
        alias_map: {},
        sensitive_patterns: [],
        project_policies: {
          'self/projects/demo-arch.md': {
            policy: 'abstract_only',
            reason: '仅抽象架构',
          },
        },
      })
    );

    writeKbFile(
      tmpKb,
      'wiki/ai-agent/01-react.md',
      `---
title: ReAct 推理循环
domain: ai-agent
status: evergreen
---
# ReAct 推理循环

\`\`\`ts
const step = 'act';
\`\`\`

\`\`\`ts
const next = 'observe';
\`\`\`

\`\`\`mermaid
flowchart TD
  Thought --> Action --> Observation
\`\`\`
`
    );

    writeKbFile(
      tmpKb,
      'self/projects/demo-arch.md',
      `---
title: 实战推理引擎
domain: ai-agent
status: evergreen
related:
  - ../../wiki/ai-agent/01-react.md
---
# 实战推理引擎

落地异步工具调度。
`
    );

    writeKbFile(
      tmpKb,
      'sources/papers/react-paper.md',
      `---
title: ReAct Paper
domain: ai-agent
status: digesting
---
# ReAct Paper
`
    );

    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const packPost = createStudioPackPostHandler({ getCorpusManager: () => manager });

    // Before creation: corpus exposes codeBlockCount and projectPolicy on kbDocs
    const beforeCorpusRes = await corpusGet();
    assert.equal(beforeCorpusRes.status, 200);
    const beforeCorpus = (await beforeCorpusRes.json()) as StudioCorpusPayload;
    const reactDoc = beforeCorpus.kbDocs.find((d) => d.id === 'wiki/ai-agent/01-react');
    const selfDoc = beforeCorpus.kbDocs.find((d) => d.id === 'self/projects/demo-arch');
    assert.equal(reactDoc?.codeBlockCount, 2);
    assert.equal(reactDoc?.mermaidCount, 1);
    assert.equal(selfDoc?.projectPolicy?.policy, 'abstract_only');

    // Create packet atomically
    const createRes = await packPost(
      makePackRequest({
        slug: '2026-12-react-loop',
        title: 'ReAct 推理循环：实战踩坑',
        docIds: [
          'wiki/ai-agent/01-react',
          'self/projects/demo-arch',
          'sources/papers/react-paper',
        ],
        redactionProfile: 'strict',
        tracks: ['video', 'demo'],
        createPacket: true,
      })
    );
    assert.equal(createRes.status, 200);
    const createBody = (await createRes.json()) as StudioPackResponse;
    assert.equal(createBody.createdRelPath, 'studio/2026-12-react-loop/00-brief.md');

    const briefAbs = path.join(tmpKb, 'studio', '2026-12-react-loop', '00-brief.md');
    assert.equal(fs.existsSync(briefAbs), true);
    // Ensure no leftover .tmp files
    const packetFiles = fs.readdirSync(path.join(tmpKb, 'studio', '2026-12-react-loop'));
    assert.deepEqual(packetFiles, ['00-brief.md']);

    // Verify GET /api/studio/corpus immediately detects new packet & valid based_on links
    const afterCorpusRes = await corpusGet();
    assert.equal(afterCorpusRes.status, 200);
    const afterCorpus = (await afterCorpusRes.json()) as StudioCorpusPayload;
    const pkt = afterCorpus.packets.find((p) => p.slug === '2026-12-react-loop');
    assert.ok(pkt, 'created packet should appear in /api/studio/corpus');
    assert.equal(pkt.title, 'ReAct 推理循环：实战踩坑');
    assert.equal(pkt.stage, 'brief');
    assert.equal(pkt.redactionProfile, 'strict');
    assert.deepEqual(pkt.workspace, {
      subpath: '2026-12-react-loop',
      tracks: ['video', 'demo'],
    });
    assert.deepEqual(pkt.brokenBasedOn, []);
    assert.deepEqual(pkt.basedOnDocIds, [
      'wiki/ai-agent/01-react',
      'self/projects/demo-arch',
      'sources/papers/react-paper',
    ]);

    // Refuses overwrite on existing 00-brief.md -> 409
    const dupRes = await packPost(
      makePackRequest({
        slug: '2026-12-react-loop',
        docIds: ['wiki/ai-agent/01-react'],
        redactionProfile: 'strict',
        createPacket: true,
      })
    );
    assert.equal(dupRes.status, 409);

    // Must never touch .kb/review-state.json or .kb/interview-*
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'review-state.json')), false);
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'interview-state.json')), false);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/pack rejects invalid slugs, invalid layers/missing docIds, and symlink escapes cleanly', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pack-sec-'));
  const tmpKb = path.join(tmpRoot, 'kb');
  const outsideDir = path.join(tmpRoot, 'outside');
  try {
    fs.mkdirSync(path.join(tmpKb, 'wiki', 'ai-agent'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'spaces', 'interview'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'studio'), { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    writeKbFile(tmpKb, 'wiki/ai-agent/valid.md', '# Valid Doc\nSafe content');
    writeKbFile(tmpKb, 'spaces/interview/plan.md', '# Space Plan\nShould not be packed');
    writeKbFile(outsideDir, 'secret.md', '# Outside Secret\nSHOULD_NEVER_READ');

    // Create real symlinks escaping kbRoot for both doc source and studio/<slug> target
    fs.symlinkSync(
      path.join(outsideDir, 'secret.md'),
      path.join(tmpKb, 'wiki', 'ai-agent', 'evil-link.md')
    );
    fs.symlinkSync(outsideDir, path.join(tmpKb, 'studio', 'escaped-slug'));

    const handler = createStudioPackPostHandler({ kbRoot: tmpKb });

    // 1. Invalid slugs rejected (400/403) without writing outside studio/
    for (const badSlug of ['../outside', '/abs/path', 'Upper_Case', 'a/b', '   ']) {
      const res = await handler(
        makePackRequest({
          slug: badSlug,
          docIds: ['wiki/ai-agent/valid'],
          redactionProfile: 'strict',
          createPacket: true,
        })
      );
      assert.ok(res.status === 400 || res.status === 403, `expected 400/403 for slug ${badSlug}, got ${res.status}`);
    }
    assert.equal(fs.existsSync(path.join(tmpRoot, 'outside', '00-brief.md')), false);

    // 2. Empty docIds / spaces layer / nonexistent doc -> 400
    const emptyDocsRes = await handler(
      makePackRequest({
        slug: 'valid-slug',
        docIds: [],
        redactionProfile: 'strict',
      })
    );
    assert.equal(emptyDocsRes.status, 400);

    const spacesDocRes = await handler(
      makePackRequest({
        slug: 'valid-slug',
        docIds: ['spaces/interview/plan'],
        redactionProfile: 'strict',
      })
    );
    assert.equal(spacesDocRes.status, 400);

    const missingDocRes = await handler(
      makePackRequest({
        slug: 'valid-slug',
        docIds: ['wiki/ai-agent/does-not-exist'],
        redactionProfile: 'strict',
      })
    );
    assert.equal(missingDocRes.status, 400);

    // 3. Path traversal in docId & symlink doc escape -> 403
    const traversalDocRes = await handler(
      makePackRequest({
        slug: 'valid-slug',
        docIds: ['../../outside/secret'],
        redactionProfile: 'strict',
      })
    );
    assert.equal(traversalDocRes.status, 403);

    const symlinkDocRes = await handler(
      makePackRequest({
        slug: 'valid-slug',
        docIds: ['wiki/ai-agent/evil-link'],
        redactionProfile: 'strict',
      })
    );
    assert.equal(symlinkDocRes.status, 403);

    // 4. Symlink studio/<slug> target escape -> 403 without writing into outsideDir
    const symlinkTargetRes = await handler(
      makePackRequest({
        slug: 'escaped-slug',
        docIds: ['wiki/ai-agent/valid'],
        redactionProfile: 'strict',
        createPacket: true,
      })
    );
    assert.equal(symlinkTargetRes.status, 403);
    assert.equal(fs.existsSync(path.join(outsideDir, '00-brief.md')), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('POST /api/studio/pack handles malformed JSON (400) and integrates with KbIndexManager-backed StudioCorpusManager', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-pack-kbidx-'));
  try {
    writeKbFile(
      tmpKb,
      '.kb/studio-redaction.local.json',
      JSON.stringify({
        version: 1,
        blocked_terms: ['InternalBrand'],
        alias_map: { InternalBrand: '某研发团队' },
        sensitive_patterns: [],
        project_policies: {
          'self/projects/kb-demo.md': {
            policy: 'public',
            reason: '可公开工程实践',
          },
        },
      })
    );

    writeKbFile(
      tmpKb,
      'self/projects/kb-demo.md',
      `---
title: InternalBrand 工具调用实践
domain: ai-agent
status: evergreen
---
# InternalBrand 工具调用实践

\`\`\`ts
export function invokeTool() {
  return true;
}
\`\`\`
`
    );

    const kbIndex = new KbIndexManager(tmpKb, { watchEnabled: false });
    const studioMgr = new StudioCorpusManager(tmpKb, { kbManager: kbIndex });
    const packPost = createStudioPackPostHandler({ getCorpusManager: () => studioMgr });
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => studioMgr });

    // Malformed JSON -> 400
    const badJsonRes = await packPost(makePackRequest('{ broken json'));
    assert.equal(badJsonRes.status, 400);

    // Corpus exposes codeBlockCount and projectPolicy via KbIndexManager path too
    const c1 = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const docRef = c1.kbDocs.find((d) => d.id === 'self/projects/kb-demo');
    assert.equal(docRef?.codeBlockCount, 1);
    assert.equal(docRef?.projectPolicy?.policy, 'public');

    // Pack + createPacket invalidates corpus cache and immediately appears in corpus
    const pRes = await packPost(
      makePackRequest({
        slug: 'kb-index-pack',
        docIds: ['self/projects/kb-demo'],
        redactionProfile: 'generalized',
        createPacket: true,
      })
    );
    assert.equal(pRes.status, 200);
    const pBody = (await pRes.json()) as StudioPackResponse;
    assert.equal(pBody.title, '某研发团队 工具调用实践');
    assert.equal(pBody.createdRelPath, 'studio/kb-index-pack/00-brief.md');

    const c2 = (await (await corpusGet()).json()) as StudioCorpusPayload;
    assert.ok(c2.packets.some((p) => p.slug === 'kb-index-pack'));
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
