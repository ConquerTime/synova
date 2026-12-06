import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { StudioCorpusManager } from '../src/lib/studio/corpus';
import {
  createStudioAuditPostHandler,
  createStudioCorpusGetHandler,
  createStudioStatePostHandler,
} from '../src/lib/studio/http-handlers';
import type {
  PublishGateReport,
  StudioCorpusPayload,
  StudioStateMutationResponse,
} from '../src/lib/studio/types';

const FAKE_KEY = 'sk-' + 'live1234567890abcd';
const FAKE_GITHUB = 'ghp_' + 'SecretTokenValue12345';
const FAKE_OUTSIDE = 'sk-' + 'outside1234567890';
const FAKE_DRIFT = 'sk-' + 'driftRedPrecedence123456';
const FAKE_BRIEF = 'sk-' + 'briefSecret12345678';

function writeKbFile(root: string, relPath: string, content: string): void {
  const absPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}

function makeJsonPostRequest(body: unknown): Request {
  return new Request('http://localhost/api/studio/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('Gate 1 & 2 degrade gracefully when .kb/studio-redaction.local.json is missing or malformed and still enforce built-in patterns', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-gate-cfg-'));
  try {
    writeKbFile(
      tmpKb,
      'wiki/ai-agent/01-memory.md',
      `---
title: Agent 记忆机制
domain: ai-agent
status: evergreen
---
# Agent 记忆机制
工作记忆与长期缓存隔离。
`
    );

    writeKbFile(
      tmpKb,
      'studio/leak-demo/00-brief.md',
      `---
title: 泄密测试选题
slug: leak-demo
stage: article
redaction_profile: strict
based_on:
  - ../../wiki/ai-agent/01-memory.md
workspace:
  subpath: leak-demo
  tracks: [video]
---
# 泄密测试选题
`
    );

    writeKbFile(
      tmpKb,
      'studio/leak-demo/01-article.md',
      `---
title: 泄密测试长文
---
# 泄密测试长文

正文误贴了密钥 ${FAKE_KEY} 以及 GitHub Token ${FAKE_GITHUB}。

\`\`\`ts
// 内部节点配置：192.168.10.42

const endpoint = "https://rpc.acme.internal/v1";
// 本地路径 /home/example-user/private-repo/config.ts
\`\`\`
`
    );

    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const auditPost = createStudioAuditPostHandler({ getCorpusManager: () => manager });

    // 1. Missing .kb/studio-redaction.local.json -> no crash, configStatus: 'missing', built-in patterns caught
    const corpusRes = await corpusGet();
    assert.equal(corpusRes.status, 200);
    const corpusPayload = (await corpusRes.json()) as StudioCorpusPayload;
    assert.equal(corpusPayload.redactionConfigStatus?.status, 'missing');
    assert.ok(
      (corpusPayload.redactionConfigStatus?.guidance.length ?? 0) > 10,
      'expected config guidance when local redaction config is missing'
    );

    const pkt = corpusPayload.packets.find((p) => p.slug === 'leak-demo');
    assert.ok(pkt?.gate, 'expected gate report attached to packet summary');
    assert.equal(pkt.gate.configStatus, 'missing');
    assert.equal(pkt.gate.trafficLight, 'red');
    assert.ok(pkt.gate.gate1Hits.some((h) => h.matchedText.includes(FAKE_KEY)));
    assert.ok(pkt.gate.gate1Hits.some((h) => h.matchedText.includes(FAKE_GITHUB)));
    assert.ok(pkt.gate.gate1Hits.some((h) => h.matchedText.includes('192.168.10.42') && h.region === 'code'));
    assert.ok(pkt.gate.gate1Hits.some((h) => h.matchedText.includes('rpc.acme.internal') && h.region === 'code'));
    assert.ok(pkt.gate.gate1Hits.some((h) => h.matchedText.includes('/home/example-user/private-repo/config.ts') && h.region === 'code'));

    // 2. Malformed JSON in .kb/studio-redaction.local.json -> graceful 'invalid' degradation, still runs built-in rules
    writeKbFile(tmpKb, '.kb/studio-redaction.local.json', '{ "blocked_terms": [ broken json ');
    const auditRes = await auditPost(makeJsonPostRequest({ slug: 'leak-demo' }));
    assert.equal(auditRes.status, 200);
    const auditPayload = (await auditRes.json()) as {
      packet: { slug: string };
      gate: PublishGateReport;
    };
    assert.equal(auditPayload.packet.slug, 'leak-demo');
    assert.equal(auditPayload.gate.configStatus, 'invalid');
    assert.ok(auditPayload.gate.configGuidance.length > 10);
    assert.equal(auditPayload.gate.trafficLight, 'red');
    assert.ok(auditPayload.gate.gate1Hits.length >= 5);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('Gate 1 scans prose, fenced code comments, mermaid node labels, yaml visual blocks, derivatives, and project policies with exact file/line/region', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-gate1-regions-'));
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
            'corp-intranet.example.local',
          ],
          alias_map: {
            'proj-titan-internal': '某高并发调度平台',
            AcmeCorp: '某头部在线教育团队',
          },
          sensitive_patterns: [
            {
              id: 'ticket-id',
              label: '内部工单编号',
              pattern: '\\b(JIRA|INC)-[0-9]{3,}\\b',
              flags: '',
              severity: 'block',
            },
          ],
          project_policies: {
            'self/projects/secret-proj.md': {
              policy: 'forbid',
              reason: '尚未完成脱敏评审，严禁发布',
            },
          },
        },
        null,
        2
      )
    );

    writeKbFile(
      tmpKb,
      'self/projects/secret-proj.md',
      `---
title: Secret Proj
domain: ai-agent
status: evergreen
---
# Secret Proj
内部细节。
`
    );

    writeKbFile(
      tmpKb,
      'studio/multi-region/00-brief.md',
      `---
title: 多区域扫描验证
slug: multi-region
stage: video-scripting
redaction_profile: strict
based_on:
  - ../../self/projects/secret-proj.md
workspace:
  subpath: multi-region
  tracks: [video]
---
# 多区域扫描验证
`
    );

    // Line-by-line deterministic layout
    writeKbFile(
      tmpKb,
      'studio/multi-region/01-article.md',
      [
        '---',
        'title: 多区域测试长文',
        '---',
        '# 多区域测试长文',
        '',
        '我们在 AcmeCorp 内部落地了分布式调度架构。', // Line 6 (prose)
        '',
        '```ts',
        '// 注释里漏掉了 proj-titan-internal 仓库地址', // Line 9 (code comment)
        'const url = "https://git.corp-intranet.example.local/repo";', // Line 10 (code)
        '```',
        '',
        '```mermaid',
        'flowchart LR',
        '  A[客户端] --> B[proj-titan-internal 核心网关]', // Line 15 (mermaid node label)
        '```',
      ].join('\n')
    );

    writeKbFile(
      tmpKb,
      'studio/multi-region/02-video-script.md',
      [
        '---',
        'title: 多区域测试脚本',
        '---',
        '# 多区域测试脚本',
        '',
        '> 口播提及 AcmeCorp 的工程实践。', // Line 6 (prose)
        '',
        '```yaml visual',
        'layout: diagram-step',
        'steps:',
        '  - at: 0s | action: show_node | target: "proj-titan-internal 拓扑图"', // Line 11 (yaml-visual)
        '```',
      ].join('\n')
    );

    writeKbFile(
      tmpKb,
      'studio/multi-region/03-derivatives.md',
      [
        '---',
        'title: 衍生分发稿',
        '---',
        '# 衍生分发稿',
        '',
        '排查细节见工单 INC-4096 复盘记录。', // Line 6 (prose sensitive_pattern)
      ].join('\n')
    );

    const manager = new StudioCorpusManager(tmpKb);
    const auditPost = createStudioAuditPostHandler({ getCorpusManager: () => manager });
    const res = await auditPost(makeJsonPostRequest({ slug: 'multi-region' }));
    assert.equal(res.status, 200);

    const data = (await res.json()) as { gate: PublishGateReport };
    const gate = data.gate;
    assert.equal(gate.configStatus, 'loaded');
    assert.equal(gate.trafficLight, 'red');

    // 1. Prose hit in 01-article.md line 6
    const artProse = gate.gate1Hits.find(
      (h) =>
        h.fileRelPath === 'studio/multi-region/01-article.md' &&
        h.line === 6 &&
        h.region === 'prose' &&
        h.matchedText === 'AcmeCorp'
    );
    assert.ok(artProse, 'expected prose hit in 01-article.md line 6');
    assert.equal(artProse.severity, 'block');
    assert.equal(artProse.ruleKind, 'blocked_term');
    assert.ok(artProse.suggestion?.includes('某头部在线教育团队'));
    assert.ok(artProse.snippet.includes('AcmeCorp'));

    // 2. Code comment hit in 01-article.md line 9
    const artCodeComment = gate.gate1Hits.find(
      (h) =>
        h.fileRelPath === 'studio/multi-region/01-article.md' &&
        h.line === 9 &&
        h.region === 'code' &&
        h.matchedText === 'proj-titan-internal'
    );
    assert.ok(artCodeComment, 'expected code comment hit in 01-article.md line 9');
    assert.equal(artCodeComment.severity, 'block');
    assert.ok(artCodeComment.suggestion?.includes('某高并发调度平台'));

    // 3. Code string hit in 01-article.md line 10
    const artCodeUrl = gate.gate1Hits.find(
      (h) =>
        h.fileRelPath === 'studio/multi-region/01-article.md' &&
        h.line === 10 &&
        h.region === 'code'
    );
    assert.ok(artCodeUrl, 'expected code region hit in 01-article.md line 10');

    // 4. Mermaid node label hit in 01-article.md line 15
    const artMermaid = gate.gate1Hits.find(
      (h) =>
        h.fileRelPath === 'studio/multi-region/01-article.md' &&
        h.line === 15 &&
        h.region === 'mermaid' &&
        h.matchedText === 'proj-titan-internal'
    );
    assert.ok(artMermaid, 'expected mermaid region hit in 01-article.md line 15');
    assert.equal(artMermaid.severity, 'block');

    // 5. Script prose & yaml-visual hits in 02-video-script.md
    const scriptProse = gate.gate1Hits.find(
      (h) =>
        h.fileRelPath === 'studio/multi-region/02-video-script.md' &&
        h.line === 6 &&
        h.region === 'prose' &&
        h.matchedText === 'AcmeCorp'
    );
    assert.ok(scriptProse, 'expected prose hit in 02-video-script.md line 6');

    const scriptYaml = gate.gate1Hits.find(
      (h) =>
        h.fileRelPath === 'studio/multi-region/02-video-script.md' &&
        h.line === 11 &&
        h.region === 'yaml-visual' &&
        h.matchedText === 'proj-titan-internal'
    );
    assert.ok(scriptYaml, 'expected yaml-visual region hit in 02-video-script.md line 11');
    assert.equal(scriptYaml.severity, 'block');

    // 6. Derivatives custom sensitive_pattern hit in 03-derivatives.md
    const derivHit = gate.gate1Hits.find(
      (h) =>
        h.fileRelPath === 'studio/multi-region/03-derivatives.md' &&
        h.line === 6 &&
        h.region === 'prose' &&
        h.matchedText === 'INC-4096'
    );
    assert.ok(derivHit, 'expected custom sensitive_pattern hit in 03-derivatives.md line 6');
    assert.equal(derivHit.ruleKind, 'sensitive_pattern');

    // 7. Project policy forbid hit on 00-brief.md based_on
    const policyHit = gate.gate1Hits.find(
      (h) => h.ruleKind === 'project_policy' && h.severity === 'block'
    );
    assert.ok(policyHit, 'expected project_policy forbid hit');
    assert.equal(policyHit.fileRelPath, 'studio/multi-region/00-brief.md');
    assert.equal(policyHit.line, 7);
    assert.equal(gate.summary.canExportHandoff, false);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('Gate 2 classifies verified, generalized, external, and unverified/Tier-D metrics against based_on docs and yields yellow light', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-gate2-prov-'));
  try {
    writeKbFile(
      tmpKb,
      'self/projects/orion-memory.md',
      `---
title: Orion 记忆实战复盘
domain: ai-agent
status: evergreen
---
# Orion 记忆实战复盘

离线评测数据集包含 260 + 90 条样本，在历史样本上离线集召回 91–96%。
上下文缓存衰减半衰期设置为 21 天，压缩触发阈值 160 条。
`
    );

    writeKbFile(
      tmpKb,
      'wiki/ai-agent/05-memory.md',
      `---
title: Agent 三层记忆系统
domain: ai-agent
status: evergreen
---
# Agent 三层记忆系统
按生命周期隔离工作记忆、情节记忆与语义记忆。
`
    );

    writeKbFile(
      tmpKb,
      'studio/prov-check/00-brief.md',
      `---
title: 口径溯源检查测试
slug: prov-check
stage: video-scripting
redaction_profile: generalized
based_on:
  - ../../self/projects/orion-memory.md
  - ../../wiki/ai-agent/05-memory.md
workspace:
  subpath: prov-check
  tracks: [video]
---
# 口径溯源检查测试
`
    );

    writeKbFile(
      tmpKb,
      'studio/prov-check/01-article.md',
      [
        '---',
        'title: 口径溯源测试长文',
        '---',
        '# 口径溯源测试长文',
        '',
        '## 一、实测基线与泛化规模',
        '',
        '在历史离线集中，我们用 260 + 90 条样本验证，召回 91–96%，衰减半衰期为 21 天。',
        '面向十万级日活场景时，系统可保持百毫秒级调度响应。',
        '根据 [Anthropic 官方工程实践](https://www.anthropic.com/research/building-effective-agents)，复杂多 Agent 系统可能带来 15x tokens 消耗。',
        '未经核实的幻觉数据：线上 P99 延迟稳定在 12ms，吞吐量暴涨 87.3%。',
        '历史旧口径误用：任务完成率 百分之八十六。',
        '跨项目张冠李戴测试：系统共维护 36 种语句形态。',
      ].join('\n')
    );

    writeKbFile(
      tmpKb,
      'studio/prov-check/02-video-script.md',
      [
        '---',
        'title: 口径溯源测试脚本',
        '---',
        '# 口径溯源测试脚本',
        '',
        '## Scene 01 · [开场] 三层隔离收益',
        '',
        '<!-- studio:scene id=s01 type=diagram-step article_ref=01-article.md#一实测基线与泛化规模 target_sec=20 -->',
        '',
        '> 当上下文超过 160 条阈值时触发异步摘要，避免单次问答掉入噪声池。',
        '',
        '```yaml visual',
        'layout: split-diagram-metric',
        'source_asset: 01-article.md#mermaid-1',
        'steps:',
        '  - at: 0s | action: animate_chart | target: "15 轮准确率衰减曲线（泛化趋势）"',
        'code_highlight: null',
        '```',
      ].join('\n')
    );

    writeKbFile(
      tmpKb,
      'self/projects/_interview-profile.json',
      JSON.stringify({
        version: 1,
        projects: [],
        provenance: [
          { id: 'fx-a-260', projectSlug: 'global', pattern: '260 + 90', tier: 'A', label: 'A', rule: 'fixture' },
          { id: 'fx-a-recall', projectSlug: 'global', pattern: '91–96%', tier: 'A', label: 'A', rule: 'fixture' },
          { id: 'fx-a-21d', projectSlug: 'global', pattern: '21 天', tier: 'A', label: 'A', rule: 'fixture' },
          { id: 'fx-a-160', projectSlug: 'global', pattern: '160 条', tier: 'A', label: 'A', rule: 'fixture' },
          { id: 'fx-a-ms', projectSlug: 'global', pattern: '百毫秒级', tier: 'A', label: 'A', rule: 'fixture' },
          { id: 'fx-a-ast', projectSlug: 'global', pattern: '36 种语句形态', tier: 'A', label: 'A', rule: 'fixture' },
          { id: 'fx-d-task', projectSlug: 'global', pattern: '任务完成率 百分之八十六', tier: 'D', label: 'D', rule: 'fixture' },
        ],
      })
    );

    const manager = new StudioCorpusManager(tmpKb);
    const auditPost = createStudioAuditPostHandler({ getCorpusManager: () => manager });
    const res = await auditPost(makeJsonPostRequest({ slug: 'prov-check' }));
    assert.equal(res.status, 200);

    const data = (await res.json()) as { gate: PublishGateReport };
    const gate = data.gate;

    assert.equal(gate.gate1Hits.length, 0);
    assert.equal(gate.trafficLight, 'yellow');
    assert.equal(gate.summary.canExportHandoff, true);

    // Verified metrics from based_on + the KB profile provenance catalog
    const verifiedTexts = gate.gate2Findings
      .filter((f) => f.classification === 'verified')
      .map((f) => f.matchedText);
    assert.ok(verifiedTexts.some((t) => t.includes('260 + 90')));
    assert.ok(verifiedTexts.some((t) => t.includes('91–96%')));
    assert.ok(verifiedTexts.some((t) => t.includes('21 天')));
    assert.ok(verifiedTexts.some((t) => t.includes('160 条')));

    const verifiedSample = gate.gate2Findings.find(
      (f) => f.classification === 'verified' && f.matchedText.includes('260 + 90')
    );
    assert.equal(verifiedSample?.sourceDocId, 'self/projects/orion-memory');

    // Generalized expressions
    const generalizedTexts = gate.gate2Findings
      .filter((f) => f.classification === 'generalized')
      .map((f) => f.matchedText);
    assert.ok(generalizedTexts.some((t) => t.includes('十万级')));
    assert.ok(generalizedTexts.some((t) => t.includes('百毫秒级')));
    assert.ok(
      gate.gate2Findings.some(
        (f) =>
          f.classification === 'generalized' &&
          f.fileRelPath.endsWith('02-video-script.md') &&
          f.region === 'yaml-visual'
      ),
      'expected yaml-visual generalized metric to be classified as generalized'
    );

    // External citation
    const externalFinding = gate.gate2Findings.find(
      (f) =>
        f.classification === 'external' &&
        f.externalUrl === 'https://www.anthropic.com/research/building-effective-agents'
    );
    assert.ok(externalFinding, 'expected external citation finding');

    // Unverified dangling numbers, Tier D deleted claim, and cross-project misattribution
    const unverifiedTexts = gate.gate2Findings
      .filter((f) => f.classification === 'unverified')
      .map((f) => f.matchedText);
    assert.ok(unverifiedTexts.some((t) => t.includes('12ms')));
    assert.ok(unverifiedTexts.some((t) => t.includes('87.3%')));
    assert.ok(unverifiedTexts.some((t) => t.includes('任务完成率 百分之八十六')));
    assert.ok(
      unverifiedTexts.some((t) => t.includes('36 种语句形态')),
      'expected cross-project Atlas metric without based_on backing to be flagged unverified'
    );

    const tierDFinding = gate.gate2Findings.find(
      (f) => f.matchedText === '任务完成率 百分之八十六'
    );
    assert.equal(tierDFinding?.catalogTier, 'D');
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('POST /api/studio/audit validates input (400/404), returns green light when clean, hot-syncs redaction config, and blocks symlink escapes', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-audit-api-'));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-outside-gate-'));
  try {
    writeKbFile(
      tmpKb,
      'self/projects/clean-project.md',
      `---
title: 脱敏检索项目
domain: ai-agent
status: evergreen
---
# 脱敏检索项目
离线样本共 300 条，混合检索权重采用 0.65/0.35。
`
    );

    writeKbFile(
      tmpKb,
      'studio/clean-packet/00-brief.md',
      `---
title: 干净发布包
slug: clean-packet
stage: video-scripting
redaction_profile: strict
based_on:
  - ../../self/projects/clean-project.md
workspace:
  subpath: clean-packet
  tracks: [video]
---
# 干净发布包
`
    );

    writeKbFile(
      tmpKb,
      'studio/clean-packet/01-article.md',
      `---
title: 干净发布长文
---
# 干净发布长文

## 一、核心取舍

基于 300 条离线样本与 0.65/0.35 混合检索权重验证，面向十万级请求场景保持亚秒级降级保护。
参考 [LangGraph 文档](https://langchain-ai.github.io/langgraph/) 了解更多编排模式。
`
    );

    writeKbFile(
      tmpKb,
      'studio/clean-packet/02-video-script.md',
      `---
title: 干净发布分镜
---
# 干净发布分镜

## Scene 01 · [引入] 混合检索权重

<!-- studio:scene id=s01 type=code-walkthrough article_ref=01-article.md#一核心取舍 target_sec=22 -->

> 我们在 300 条离线评测中采用 **0.65/0.35 混合权重**，确保稳定退路。

\`\`\`yaml visual
layout: code-focus-callout
source_asset: 01-article.md#code-1
steps:
  - at: 0s | action: show_title | target: "异步降级架构"
code_highlight: null
\`\`\`
`
    );

    // Symlink inside a second packet pointing outside tmpKb must NOT be read
    writeKbFile(outsideDir, 'outside-secret.md', '# secret ${FAKE_OUTSIDE}');
    writeKbFile(
      tmpKb,
      'studio/symlink-check/00-brief.md',
      `---
title: Symlink Check
slug: symlink-check
stage: article
---
# Symlink Check
`
    );
    fs.symlinkSync(
      path.join(outsideDir, 'outside-secret.md'),
      path.join(tmpKb, 'studio', 'symlink-check', '01-article.md')
    );

    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const auditPost = createStudioAuditPostHandler({ getCorpusManager: () => manager });

    // 1. 400 validation errors
    const badJsonRes = await auditPost(makeJsonPostRequest('{not json'));
    assert.equal(badJsonRes.status, 400);

    const emptySlugRes = await auditPost(makeJsonPostRequest({ slug: '   ' }));
    assert.equal(emptySlugRes.status, 400);

    const traversalSlugRes = await auditPost(makeJsonPostRequest({ slug: '../evil' }));
    assert.equal(traversalSlugRes.status, 400);

    const badModeRes = await auditPost(
      makeJsonPostRequest({ slug: 'clean-packet', mode: 'invalid-mode' })
    );
    assert.equal(badModeRes.status, 400);

    // 2. 404 unknown slug
    const notFoundRes = await auditPost(makeJsonPostRequest({ slug: 'does-not-exist' }));
    assert.equal(notFoundRes.status, 404);

    // 3. 200 clean packet -> green light + documents returned
    const cleanRes = await auditPost(makeJsonPostRequest({ slug: 'clean-packet' }));
    assert.equal(cleanRes.status, 200);
    const cleanData = (await cleanRes.json()) as {
      packet: { slug: string };
      gate: PublishGateReport;
      documents: Array<{ fileName: string; exists: boolean; content: string }>;
    };
    assert.equal(cleanData.packet.slug, 'clean-packet');
    assert.equal(cleanData.gate.trafficLight, 'green');
    assert.equal(cleanData.gate.gate1Hits.length, 0);
    assert.equal(cleanData.gate.summary.gate2.unverified, 0);
    assert.ok(cleanData.gate.summary.gate2.verified >= 2);
    assert.ok(cleanData.gate.summary.gate2.generalized >= 1);
    assert.ok(cleanData.gate.summary.gate2.external >= 1);
    assert.equal(cleanData.gate.summary.canExportHandoff, true);
    assert.ok(
      cleanData.documents.some(
        (d) => d.fileName === '01-article.md' && d.exists && d.content.includes('300 条')
      )
    );

    // 4. Symlink outside kbRoot is ignored (never reads outside-secret.md)
    const symlinkRes = await auditPost(makeJsonPostRequest({ slug: 'symlink-check' }));
    assert.equal(symlinkRes.status, 200);
    const symlinkData = (await symlinkRes.json()) as {
      gate: PublishGateReport;
      documents: Array<{ fileName: string; exists: boolean; content: string }>;
    };
    const articleDoc = symlinkData.documents.find((d) => d.fileName === '01-article.md');
    assert.equal(articleDoc?.exists, false);
    assert.equal(symlinkData.gate.gate1Hits.length, 0);

    // 5. Hot-sync when .kb/studio-redaction.local.json is atomically added -> turns green packet red
    const cfgDir = path.join(tmpKb, '.kb');
    fs.mkdirSync(cfgDir, { recursive: true });
    const tmpCfg = path.join(cfgDir, '.studio-redaction.local.json.tmp');
    fs.writeFileSync(
      tmpCfg,
      JSON.stringify({
        version: 1,
        blocked_terms: ['混合检索'],
      }),
      'utf8'
    );
    fs.renameSync(tmpCfg, path.join(cfgDir, 'studio-redaction.local.json'));

    const corpusAfterCfgRes = await corpusGet();
    assert.equal(corpusAfterCfgRes.status, 200);
    const corpusAfterCfg = (await corpusAfterCfgRes.json()) as StudioCorpusPayload;
    assert.equal(corpusAfterCfg.redactionConfigStatus?.status, 'loaded');
    const updatedCleanPkt = corpusAfterCfg.packets.find((p) => p.slug === 'clean-packet');
    assert.equal(updatedCleanPkt?.gate?.trafficLight, 'red');
    assert.ok((updatedCleanPkt?.gate?.gate1Hits.length ?? 0) >= 1);

    // 6. Never touches .kb/review-state.json or .kb/interview-state.json
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'review-state.json')), false);
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'interview-state.json')), false);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('Upstream asset drift turns PublishGateReport yellow and ack_asset_drift returns it to green', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-gate-drift-'));
  try {
    writeKbFile(
      tmpKb,
      'wiki/ai-agent/05-memory.md',
      `---
title: 分层记忆模型
domain: ai-agent
status: evergreen
---
# 分层记忆模型
按生命周期划分三层记忆。
`
    );

    writeKbFile(
      tmpKb,
      'studio/drift-gate/00-brief.md',
      `---
title: 上游资产漂移安检门测试
slug: drift-gate
stage: video-scripting
redaction_profile: strict
based_on:
  - ../../wiki/ai-agent/05-memory.md
workspace:
  subpath: drift-gate
  tracks: [video]
---
# 上游资产漂移安检门测试
`
    );

    const articlePath = path.join(tmpKb, 'studio', 'drift-gate', '01-article.md');
    const initialArticle = `---
title: 漂移测试长文
---
# 漂移测试长文

## 一、三层架构图

\`\`\`mermaid
flowchart LR
  A[Working] --> B[Episodic]
\`\`\`
`;
    writeKbFile(tmpKb, 'studio/drift-gate/01-article.md', initialArticle);

    writeKbFile(
      tmpKb,
      'studio/drift-gate/02-video-script.md',
      `---
title: 漂移测试分镜
---
# 漂移测试分镜

## Scene 01 · [架构图]

<!-- studio:scene id=s01 type=diagram-step article_ref=01-article.md#一三层架构图 target_sec=20 -->

> 按工作记忆和情节记忆分层处理，面向十万级请求场景。

\`\`\`yaml visual
layout: split-diagram
source_asset: 01-article.md#mermaid-1
steps:
  - at: 0s | action: show_node | target: "Working -> Episodic"
\`\`\`
`
    );

    const manager = new StudioCorpusManager(tmpKb);
    const corpusGet = createStudioCorpusGetHandler({ getCorpusManager: () => manager });
    const auditPost = createStudioAuditPostHandler({ getCorpusManager: () => manager });
    const statePost = createStudioStatePostHandler({ getCorpusManager: () => manager });

    // 1. Baseline: clean green light, no drift
    const baseCorpus = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const basePkt = baseCorpus.packets.find((p) => p.slug === 'drift-gate')!;
    assert.equal(basePkt.storyboard?.hasUpstreamDrift, false);
    assert.equal(basePkt.gate?.trafficLight, 'green');
    assert.equal(basePkt.gate?.summary.hasUpstreamDrift, false);

    // 2. Edit mermaid-1 in 01-article.md -> upstream drift sets gate trafficLight='yellow'
    const updatedArticle = initialArticle.replace(
      'A[Working] --> B[Episodic]',
      'A[Working] --> B[Episodic] --> C[Semantic]'
    );
    fs.writeFileSync(articlePath, updatedArticle, 'utf8');

    const driftedCorpus = (await (await corpusGet()).json()) as StudioCorpusPayload;
    const driftedPkt = driftedCorpus.packets.find((p) => p.slug === 'drift-gate')!;
    assert.equal(driftedPkt.storyboard?.hasUpstreamDrift, true);
    assert.equal(driftedPkt.gate?.trafficLight, 'yellow');
    assert.equal(driftedPkt.gate?.summary.hasUpstreamDrift, true);
    assert.equal(driftedPkt.gate?.summary.canExportHandoff, true);
    assert.ok(driftedPkt.gate?.summary.headline.includes('上游长文资产已变更待同步'));

    const driftedAuditRes = await auditPost(makeJsonPostRequest({ slug: 'drift-gate' }));
    assert.equal(driftedAuditRes.status, 200);
    const driftedAudit = (await driftedAuditRes.json()) as { gate: PublishGateReport };
    assert.equal(driftedAudit.gate.trafficLight, 'yellow');
    assert.equal(driftedAudit.gate.summary.hasUpstreamDrift, true);
    assert.ok(driftedAudit.gate.summary.headline.includes('上游长文资产已变更待同步'));

    // 3. ack_asset_drift clears drift and returns trafficLight back to 'green'
    const ackRes = await statePost(
      new Request('http://localhost/api/studio/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ack_asset_drift',
          slug: 'drift-gate',
          assetHashes: driftedPkt.storyboard!.articleAssetHashes,
        }),
      })
    );
    assert.equal(ackRes.status, 200);
    const ackBody = (await ackRes.json()) as StudioStateMutationResponse;
    assert.equal(ackBody.packet.storyboard?.hasUpstreamDrift, false);
    assert.equal(ackBody.packet.gate?.trafficLight, 'green');
    assert.equal(ackBody.packet.gate?.summary.hasUpstreamDrift, false);

    // Cold reload preserves green
    const coldMgr = new StudioCorpusManager(tmpKb);
    const coldPayload = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => coldMgr })()
    ).json()) as StudioCorpusPayload;
    const coldPkt = coldPayload.packets.find((p) => p.slug === 'drift-gate')!;
    assert.equal(coldPkt.gate?.trafficLight, 'green');
    assert.equal(coldPkt.gate?.summary.hasUpstreamDrift, false);

    // 4. If L1 blocker co-occurs with upstream drift, red takes precedence over yellow
    fs.writeFileSync(
      articlePath,
      updatedArticle + '\n泄露密钥 ' + FAKE_DRIFT + '\n',
      'utf8'
    );
    const redCorpus = (await (
      await createStudioCorpusGetHandler({ getCorpusManager: () => coldMgr })()
    ).json()) as StudioCorpusPayload;
    const redPkt = redCorpus.packets.find((p) => p.slug === 'drift-gate')!;
    assert.equal(redPkt.storyboard?.hasUpstreamDrift, true);
    assert.equal(redPkt.gate?.trafficLight, 'red');
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('Gate 1 scans 00-brief.md frontmatter & prose for blocked_terms, sensitive_patterns, builtin_pattern, and absolute_path while keeping relative based_on links valid', async () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-studio-gate-brief-'));
  try {
    writeKbFile(
      tmpKb,
      '.kb/studio-redaction.local.json',
      JSON.stringify({
        version: 1,
        blocked_terms: ['AcmeCorp'],
        alias_map: { AcmeCorp: '某工程团队' },
        sensitive_patterns: [
          {
            id: 'inc-ticket',
            label: '内部工单号',
            pattern: '\\bINC-[0-9]{4,}\\b',
            flags: '',
            severity: 'block',
          },
        ],
        project_policies: {},
      })
    );

    writeKbFile(
      tmpKb,
      'wiki/ai-agent/01-memory.md',
      `---
title: 分层记忆基础
domain: ai-agent
status: evergreen
---
# 分层记忆基础
工作记忆与语义记忆隔离。
`
    );

    writeKbFile(
      tmpKb,
      'studio/brief-leak/00-brief.md',
      [
        '---',
        'title: AcmeCorp 架构选题', // Line 2: blocked_term
        'slug: brief-leak',
        'stage: brief',
        'redaction_profile: strict',
        'based_on:',
        '  - ../../wiki/ai-agent/01-memory.md', // Line 7: relative link (must remain valid, no hit)
        'workspace:',
        '  subpath: /home/example-user/private-workspace', // Line 9: absolute_path
        '  tracks: [video]',
        '---',
        '# 选题简报',
        '',
        `跟进工单 INC-9001 并切勿泄露密钥 ${FAKE_BRIEF}。`, // Line 14: sensitive_pattern + builtin_pattern
      ].join('\n')
    );

    writeKbFile(
      tmpKb,
      'studio/brief-leak/01-article.md',
      `---
title: 安全长文
---
# 安全长文
仅描述抽象架构与泛化趋势。
`
    );

    const manager = new StudioCorpusManager(tmpKb);
    const auditPost = createStudioAuditPostHandler({ getCorpusManager: () => manager });
    const res = await auditPost(makeJsonPostRequest({ slug: 'brief-leak' }));
    assert.equal(res.status, 200);

    const data = (await res.json()) as { gate: PublishGateReport };
    const gate = data.gate;
    assert.equal(gate.trafficLight, 'red');
    assert.equal(gate.summary.canExportHandoff, false);

    const briefHits = gate.gate1Hits.filter(
      (h) => h.fileRelPath === 'studio/brief-leak/00-brief.md'
    );
    assert.ok(
      briefHits.some((h) => h.line === 2 && h.ruleKind === 'blocked_term' && h.matchedText === 'AcmeCorp'),
      'expected blocked_term hit in 00-brief.md frontmatter title'
    );
    assert.ok(
      briefHits.some((h) => h.line === 9 && h.ruleKind === 'absolute_path'),
      'expected absolute_path hit in 00-brief.md workspace.subpath'
    );
    assert.ok(
      briefHits.some((h) => h.line === 14 && h.ruleKind === 'sensitive_pattern' && h.matchedText === 'INC-9001'),
      'expected sensitive_pattern hit in 00-brief.md prose'
    );
    assert.ok(
      briefHits.some((h) => h.line === 14 && h.ruleKind === 'builtin_pattern' && h.matchedText.includes(FAKE_BRIEF)),
      'expected builtin_pattern hit in 00-brief.md prose'
    );
    assert.equal(
      briefHits.some((h) => h.line === 7),
      false,
      'relative ../../ based_on link in 00-brief.md must not trigger Gate 1 hits'
    );
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
