import fs from 'node:fs';
import { NextResponse } from 'next/server';
import { streamText } from 'ai';
import { resolveLanguageModel } from '@/lib/kb/ai-provider';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import type { AiRuntimeOverride } from '@/lib/kb/types';
import type { StudioCorpusManager } from './corpus';
import {
  findMatchingProjectPolicy,
  loadRedactionConfig,
  readPacketDocumentsSafe,
  redactMarkdownWithConfig,
  sanitizeDraftForExternalLlm,
  scrubSensitiveMatches,
  type LoadedRedactionConfig,
} from './redaction-engine';
import {
  normalizeL3DriftRisks,
  normalizeL3FingerprintRisks,
  type StudioStore,
} from './store';
import type {
  ProjectPolicyKind,
  ProjectPolicyRule,
  RedactionProfile,
  StudioKbDocRef,
  StudioL3AuditVerdict,
  StudioPacketSummary,
} from './types';

export type StudioLlmMessage = { role: 'user' | 'assistant'; content: string };

export interface StudioAiStreamRequest {
  system: string;
  messages: StudioLlmMessage[];
  maxOutputTokens: number;
  providerConfig?: AiRuntimeOverride;
}

export interface StudioAiStreamResult {
  textStream: AsyncIterable<string>;
  provider?: string;
  modelId?: string;
}

export type StudioAiTextStreamer = (
  params: StudioAiStreamRequest
) => StudioAiStreamResult | Promise<StudioAiStreamResult>;

export interface Gate3BasedOnContextItem {
  docId: string;
  relPath: string;
  title: string;
  layer: string;
  policy: ProjectPolicyKind;
  policyReason?: string;
  excerpt: string;
}

export interface Gate3AuditPromptInput {
  slug: string;
  title: string;
  redactionProfile: RedactionProfile;
  articleMarkdown: string;
  videoScriptMarkdown: string;
  basedOnDocs: Gate3BasedOnContextItem[];
  brokenBasedOn: string[];
  aliasMap: Record<string, string>;
  projectPolicies: Record<string, ProjectPolicyRule>;
  gate1Summary?: { blockCount: number; warnCount: number };
  gate2Summary?: {
    verified: number;
    generalized: number;
    external: number;
    unverified: number;
  };
}

const PLACEHOLDER_TOKENS = [
  'your-openai-compatible-key',
  'your-anthropic-key',
  'paste-your-key',
  'your_key_here',
];

function isValidExplicitApiKey(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 8) return false;
  return !PLACEHOLDER_TOKENS.some((tok) => trimmed.includes(tok));
}

function truncateText(text: string, maxChars: number): string {
  const normalized = text.trim();
  if (!normalized) return '（空文档）';
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars)}\n\n...[后续内容因上下文窗口限制已截断]`;
}

export function defaultStudioAiTextStreamer(
  params: StudioAiStreamRequest
): StudioAiStreamResult {
  const rawExplicitKey = params.providerConfig?.apiKey;
  if (
    typeof rawExplicitKey === 'string' &&
    rawExplicitKey.trim() !== '' &&
    !isValidExplicitApiKey(rawExplicitKey)
  ) {
    throw new Error('提供的 API Key 格式无效或为占位符，请填写有效的模型密钥。');
  }

  const resolved = resolveLanguageModel(params.providerConfig);
  const result = streamText({
    model: resolved.model,
    system: params.system,
    messages: params.messages,
    temperature: 0.2,
    maxOutputTokens: params.maxOutputTokens,
  });

  return {
    textStream: result.textStream,
    provider: resolved.provider,
    modelId: resolved.modelId,
  };
}

/**
 * Safely collects 01-article.md, 02-video-script.md, sanitized based_on provenance excerpts,
 * and redaction alias_map / project_policies context for Gate 3 semantic audit prompts.
 */
export function buildGate3PromptInput(
  kbRoot: string,
  packet: StudioPacketSummary,
  options?: {
    loadedConfig?: LoadedRedactionConfig;
    kbDocsMap?: Map<string, StudioKbDocRef>;
  }
): Gate3AuditPromptInput {
  const loadedConfig = options?.loadedConfig ?? loadRedactionConfig(kbRoot);
  const documents = readPacketDocumentsSafe(kbRoot, packet);
  const articleDoc = documents.find((d) => d.fileName === '01-article.md');
  const scriptDoc = documents.find((d) => d.fileName === '02-video-script.md');

  const basedOnDocs: Gate3BasedOnContextItem[] = [];
  for (const docId of packet.basedOnDocIds) {
    const relPath = `${docId}.md`;
    const meta = options?.kbDocsMap?.get(docId);
    const matchedPolicy =
      findMatchingProjectPolicy(relPath, loadedConfig.config.project_policies) ??
      findMatchingProjectPolicy(docId, loadedConfig.config.project_policies);
    const policy: ProjectPolicyKind = matchedPolicy?.rule.policy ?? 'public';
    const policyReason = matchedPolicy?.rule.reason;

    let excerpt = '';
    if (policy === 'forbid') {
      excerpt =
        '[受 project_policies=forbid 保护：已拦截正文输入外部模型，请重点审查外发稿是否泄漏该受限项目特征]';
    } else {
      const safeAbs = resolveSafeKbFile(kbRoot, relPath);
      if (safeAbs) {
        try {
          const raw = fs.readFileSync(safeAbs, 'utf8');
          const redacted = redactMarkdownWithConfig({
            text: raw,
            profile: packet.redactionProfile,
            docPolicy: policy,
            loadedConfig,
          });
          const sanitized = scrubSensitiveMatches(redacted, loadedConfig, '[REDACTED]');
          excerpt = truncateText(sanitized, 2600);
        } catch {
          excerpt = '[读取溯源文档失败]';
        }
      } else {
        excerpt = '[溯源文件路径安全校验未通过或不存在]';
      }
    }

    basedOnDocs.push({
      docId,
      relPath,
      title: meta?.title ?? docId,
      layer: meta?.layer ?? docId.split('/')[0] ?? 'unknown',
      policy,
      policyReason,
      excerpt,
    });
  }

  const sanitizedArticle = articleDoc?.exists
    ? sanitizeDraftForExternalLlm({
        text: articleDoc.content,
        profile: packet.redactionProfile,
        loadedConfig,
      })
    : '';
  const sanitizedScript = scriptDoc?.exists
    ? sanitizeDraftForExternalLlm({
        text: scriptDoc.content,
        profile: packet.redactionProfile,
        loadedConfig,
      })
    : '';
  const sanitizedTitle = sanitizeDraftForExternalLlm({
    text: packet.title,
    profile: packet.redactionProfile,
    loadedConfig,
  });

  return {
    slug: packet.slug,
    title: sanitizedTitle,
    redactionProfile: packet.redactionProfile,
    articleMarkdown: sanitizedArticle,
    videoScriptMarkdown: sanitizedScript,
    basedOnDocs,
    brokenBasedOn: packet.brokenBasedOn.map((b) =>
      scrubSensitiveMatches(b, loadedConfig, '[REDACTED]')
    ),
    aliasMap: { ...loadedConfig.config.alias_map },
    projectPolicies: { ...loadedConfig.config.project_policies },
    gate1Summary: packet.gate
      ? {
          blockCount: packet.gate.summary.gate1BlockCount,
          warnCount: packet.gate.summary.gate1WarnCount,
        }
      : undefined,
    gate2Summary: packet.gate ? { ...packet.gate.summary.gate2 } : undefined,
  };
}

export function buildGate3SystemPrompt(input: Gate3AuditPromptInput): string {
  const profileGuide =
    input.redactionProfile === 'strict'
      ? 'strict（严格脱敏：严禁任何可直接或组合反推真实公司、内部系统、具体业务线或非公开精确埋点的表述）'
      : input.redactionProfile === 'generalized'
        ? 'generalized（泛化表达：允许脱敏代号与量级趋势，禁止暴露唯一反推指纹与未经限定的精确内部指标）'
        : 'public（公开项目：重点核查长文与口播脚本跨稿事实口径一致，并确认未越界引入受保护项目细节）';

  // Expose only generalized alias targets (never leak raw secret keys from alias_map to third-party LLMs)
  const generalizedAliases = Array.from(
    new Set(
      Object.values(input.aliasMap)
        .map((v) => v.trim())
        .filter(Boolean)
    )
  );
  const aliasContext =
    generalizedAliases.length > 0
      ? generalizedAliases.map((v) => `- ${v}`).join('\n')
      : '- （当前未配置自定义 alias_map 泛化代号）';

  const policyEntries = Object.entries(input.projectPolicies);
  const policyContext =
    policyEntries.length > 0
      ? policyEntries
          .map(
            ([target, rule]) =>
              `- ${target}: policy=${rule.policy}${rule.reason ? `（${rule.reason}）` : ''}`
          )
          .join('\n')
      : '- （未声明特殊 project_policies 限制）';

  return [
    '你是一位精通技术内容脱敏安全与编辑事实核查的 Gate 3 AI 语义审计专家。',
    'Gate 1 已完成确定性敏感词/密钥扫描，Gate 2 已完成单句数字正则溯源。你的职责是专注排查纯规则无法识别的两类高危语义风险：',
    '',
    '### 审计任务 1：组合反推泄密风险（Semantic Fingerprint / Combination Inference Risk）',
    '- 即使文稿（含 `01-article.md`、`02-video-script.md` 口播稿及 `yaml visual` 动画指令）中没有出现真实公司名或项目真名，也要审查是否存在**「独特业务场景 + 特殊架构选型/改造 + 具体指标组合/节点规模/时间线」**的组合特征，使行业同行、竞争对手或前同事能够反推定位出具体公司、内部产品或非公开团队。',
    '- 注意检查：即使已经替换成了 `alias_map` 中的泛化代号（例如“某在线工程团队”“某调度系统”），其周边描述的独有业务约束或具体数字组合是否依然形成唯一指纹；以及是否触发了 `project_policies`（如 `forbid` / `abstract_only`）限制边界。',
    '',
    '### 审计任务 2：长文母稿 vs 口播脚本跨稿事实口径漂移（Cross-Script Fact & Metric Drift）',
    '- 逐条交叉比对 `01-article.md` 与 `02-video-script.md`（含口播逐字稿和 `yaml visual` 步骤/标签），并参照 `based_on` 溯源材料：',
    '  1. **数值/量级不一致**：同一实验、性能或规模指标在长文和口播中出现数字、单位、比例或时间周期冲突；',
    '  2. **限定条件丢失与口径升级**：长文中严谨标注了「离线评测集 / 设计目标 / 假设场景 / 适用前提」，但口播为了追求传播爽感删掉了前提，变成无条件的线上实测或通用结论；',
    '  3. **悬空新增断言**：口播脚本或动画 `target` 中出现了长文母稿与 `based_on` 资料均未支撑的新量化数据或绝对化结论。',
    '',
    `### 当前制作包脱敏档位：\`${input.redactionProfile}\``,
    `- 档位要求：${profileGuide}`,
    '',
    '### 已声明的泛化代号清单（来自 studio-redaction alias_map 脱敏后目标表达）',
    aliasContext,
    '',
    '### 项目公开策略边界（project_policies）',
    policyContext,
    '',
    '### 输出格式要求（必须严格遵守）',
    '先用紧凑清晰的中文 Markdown 流式输出三部分审计分析：',
    '### 1. 组合反推泄密审计',
    '### 2. 长文 vs 口播跨稿事实口径漂移',
    '### 3. 综合放行建议与改写提示',
    '',
    '然后**必须在文末追加一个合法的 `json verdict` 代码块**，供系统解析并归档放行状态：',
    '```json verdict',
    '{',
    '  "passed": true,',
    '  "summary": "一句话总结本次 Gate 3 语义审计结论",',
    '  "fingerprintRisks": [',
    '    {',
    '      "severity": "high",',
    '      "location": "01-article.md / 02-video-script.md Scene 编号",',
    '      "combination": "触发反推的具体特征组合",',
    '      "reason": "为何可反推定位真实公司或内部系统",',
    '      "suggestion": "具体的泛化或拆解改写建议"',
    '    }',
    '  ],',
    '  "driftRisks": [',
    '    {',
    '      "severity": "medium",',
    '      "articleClaim": "01-article.md 中的原口径（含限定条件）",',
    '      "scriptClaim": "02-video-script.md 中的对应口径",',
    '      "reason": "口径漂移或边界丢失原因",',
    '      "suggestion": "如何对齐长文与口播口径"',
    '    }',
    '  ]',
    '}',
    '```',
    '规则：若存在任何 `high` 或 `medium` 风险，`"passed"` 必须设为 `false`；若两项审计均无实质风险，两个数组均为空 `[]` 且 `"passed"` 设为 `true`。',
  ].join('\n');
}

export function buildGate3Messages(input: Gate3AuditPromptInput): StudioLlmMessage[] {
  const basedOnSection =
    input.basedOnDocs.length > 0
      ? input.basedOnDocs
          .map(
            (doc) =>
              `#### [${doc.layer}] ${doc.title} (${doc.relPath}) | policy=${doc.policy}${doc.policyReason ? ` (${doc.policyReason})` : ''}\n${doc.excerpt}`
          )
          .join('\n\n')
      : '（当前制作包未关联有效的 based_on 溯源文档）';

  const brokenNote =
    input.brokenBasedOn.length > 0
      ? `\n- 注意：存在 ${input.brokenBasedOn.length} 处 broken based_on 断链：${input.brokenBasedOn.join('、')}`
      : '';

  const gateStatsLine = [
    input.gate1Summary
      ? `Gate1(阻断=${input.gate1Summary.blockCount}, 告警=${input.gate1Summary.warnCount})`
      : null,
    input.gate2Summary
      ? `Gate2(已溯源=${input.gate2Summary.verified}, 泛化=${input.gate2Summary.generalized}, 外部=${input.gate2Summary.external}, 悬空=${input.gate2Summary.unverified})`
      : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const content = [
    `## 待审计制作包元信息`,
    `- slug: \`${input.slug}\``,
    `- 标题: ${input.title}`,
    `- redactionProfile: \`${input.redactionProfile}\``,
    gateStatsLine ? `- 规则扫描前置快照: ${gateStatsLine}` : null,
    brokenNote || null,
    '',
    '## 一、`based_on` 溯源与口径边界参考（已按策略预脱敏）',
    basedOnSection,
    '',
    '## 二、`01-article.md`（技术长文母稿）',
    '```markdown',
    truncateText(input.articleMarkdown, 14000),
    '```',
    '',
    '## 三、`02-video-script.md`（双轨视频分镜脚本）',
    '```markdown',
    truncateText(input.videoScriptMarkdown, 14000),
    '```',
    '',
    '请严格围绕「组合反推泄密风险」与「01-article.md vs 02-video-script.md 跨稿事实口径漂移」完成审计，并在最后附上 `json verdict` 结论块。',
  ]
    .filter((line) => line !== null)
    .join('\n');

  return [{ role: 'user', content }];
}

function extractCandidateVerdictJson(rawMarkdown: string): Record<string, unknown> | null {
  const commentMatch = rawMarkdown.match(/<!--\s*studio:verdict\s*([\s\S]*?)\s*-->/i);
  if (commentMatch) {
    try {
      const parsed = JSON.parse(commentMatch[1].trim()) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // fall through to fenced blocks
    }
  }

  const fenceRegex = /```(?:json\s+verdict|verdict|json)\s*\r?\n([\s\S]*?)\r?\n\s*```/gi;
  const fencedCandidates: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(rawMarkdown)) !== null) {
    fencedCandidates.push(match[1].trim());
  }

  for (let i = fencedCandidates.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(fencedCandidates[i]) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        if (
          'passed' in obj ||
          'fingerprintRisks' in obj ||
          'driftRisks' in obj ||
          'summary' in obj
        ) {
          return obj;
        }
      }
    } catch {
      // try earlier block
    }
  }

  // Last-resort scan for a trailing JSON object containing "passed"
  const lastBrace = rawMarkdown.lastIndexOf('}');
  if (lastBrace !== -1) {
    let cursor = rawMarkdown.lastIndexOf('{', lastBrace);
    while (cursor !== -1) {
      const slice = rawMarkdown.slice(cursor, lastBrace + 1);
      if (slice.includes('"passed"')) {
        try {
          const parsed = JSON.parse(slice) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          // keep scanning backwards
        }
      }
      cursor = rawMarkdown.lastIndexOf('{', cursor - 1);
    }
  }

  return null;
}

/**
 * Extracts structured Gate 3 verdict from the streamed Markdown + JSON footer.
 * Fails safe (`passed: false`) if the model omits a parseable verdict block.
 */
export function parseGate3Verdict(rawMarkdown: string): StudioL3AuditVerdict {
  const candidate = extractCandidateVerdictJson(rawMarkdown);
  if (!candidate) {
    return {
      passed: false,
      summary: 'AI 语义审计已输出文本分析，但未解析出结构化 JSON 结论尾注，请人工复核上方完整报告。',
      fingerprintRisks: [],
      driftRisks: [],
    };
  }

  const fingerprintRisks = normalizeL3FingerprintRisks(candidate.fingerprintRisks);
  const driftRisks = normalizeL3DriftRisks(candidate.driftRisks);
  const hasBlockingRisk =
    fingerprintRisks.some((r) => r.severity === 'high' || r.severity === 'medium') ||
    driftRisks.some((r) => r.severity === 'high' || r.severity === 'medium');

  let passed: boolean;
  if (typeof candidate.passed === 'boolean') {
    passed = candidate.passed && !hasBlockingRisk;
  } else {
    passed = fingerprintRisks.length === 0 && driftRisks.length === 0;
  }

  const rawSummary = typeof candidate.summary === 'string' ? candidate.summary.trim() : '';
  const summary =
    rawSummary ||
    (passed
      ? 'Gate 3 AI 语义审计通过：未发现组合反推泄密或跨稿事实口径漂移风险'
      : `Gate 3 AI 语义审计检出 ${fingerprintRisks.length} 项反推指纹风险、${driftRisks.length} 项跨稿漂移风险`);

  return {
    passed,
    summary,
    fingerprintRisks,
    driftRisks,
  };
}

export async function createStudioL3AuditSseResponse(params: {
  manager: StudioCorpusManager;
  store: StudioStore;
  packet: StudioPacketSummary;
  kbDocsMap: Map<string, StudioKbDocRef>;
  providerConfig?: AiRuntimeOverride;
  aiStreamer?: StudioAiTextStreamer;
}): Promise<Response> {
  const { manager, store, packet, kbDocsMap, providerConfig } = params;
  const loadedConfig = loadRedactionConfig(manager.kbRoot);
  const promptInput = buildGate3PromptInput(manager.kbRoot, packet, {
    loadedConfig,
    kbDocsMap,
  });
  const system = buildGate3SystemPrompt(promptInput);
  const messages = buildGate3Messages(promptInput);
  const streamer = params.aiStreamer ?? defaultStudioAiTextStreamer;

  let streamResult: StudioAiStreamResult;
  try {
    streamResult = await streamer({
      system,
      messages,
      maxOutputTokens: 1800,
      providerConfig,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'AI 模型配置错误' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      let fullText = '';
      try {
        for await (const delta of streamResult.textStream) {
          if (delta) {
            fullText += delta;
            sendEvent({ delta });
          }
        }

        const verdict = parseGate3Verdict(fullText);
        const archived = store.recordL3Audit(packet.slug, {
          summary: verdict.summary,
          passed: verdict.passed,
          redactionProfile: packet.redactionProfile,
          basedOnDocIds: packet.basedOnDocIds,
          provider: streamResult.provider,
          modelId: streamResult.modelId,
          fingerprintRisks: verdict.fingerprintRisks,
          driftRisks: verdict.driftRisks,
          rawMarkdown: fullText,
        });

        manager.invalidateCache();
        const nextPayload = manager.getPayload();
        const updatedPacket = nextPayload.packets.find((p) => p.slug === packet.slug);

        sendEvent({
          done: true,
          record: archived.record,
          l3Audit: archived.record,
          state: archived.state,
          gate: updatedPacket?.gate,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendEvent({ error: message });
      } finally {
        try {
          controller.close();
        } catch {
          // stream already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
