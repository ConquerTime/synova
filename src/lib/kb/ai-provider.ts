import fs from 'node:fs';
import path from 'node:path';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import { buildVerdictProtocolInstruction } from './ai-verdict';
import { getKbRoot } from './index-manager';
import type {
  AiProviderKind,
  AiRuntimeOverride,
  AiStatusPayload,
  KbDocDetail,
  LocalOpenMode,
} from './types';

const PLACEHOLDER_TOKENS = [
  'your-openai-compatible-key',
  'your-anthropic-key',
  'paste-your-key',
  'your_key_here',
];

const VALID_OPEN_MODES = new Set<LocalOpenMode>(['file', 'cursor', 'orca', 'vscode']);

function isConfiguredKey(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length < 8) return false;
  return !PLACEHOLDER_TOKENS.some((tok) => trimmed.includes(tok));
}

export function parseEnvFile(filePath: string): Record<string, string> {
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, 'utf8');
    const out: Record<string, string> = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const normalized = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = normalized.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = normalized.slice(0, eqIdx).trim();
      let val = normalized.slice(eqIdx + 1).trim();
      const quotedMatch = val.match(/^(['"])([\s\S]*?)\1(?:\s+#.*)?$/);
      if (quotedMatch) {
        val = quotedMatch[2];
      } else {
        const inlineComment = val.indexOf(' #');
        if (inlineComment !== -1) {
          val = val.slice(0, inlineComment).trim();
        }
      }
      out[key] = val;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Ensures Anthropic-compatible relay URLs include `/v1` when the caller omits it,
 * since @ai-sdk/anthropic appends `/messages` directly onto `baseURL`.
 */
export function normalizeAnthropicBaseURL(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return 'https://api.anthropic.com/v1';
  if (trimmed.endsWith('/v1') || trimmed.endsWith('/messages')) {
    return trimmed;
  }
  return `${trimmed}/v1`;
}

export function loadMergedEnv(appDir = process.cwd(), kbRoot = getKbRoot()): Record<string, string> {
  const appEnv = parseEnvFile(path.join(appDir, '.env'));
  const rootEnvLocal = parseEnvFile(path.join(kbRoot, '.env.local'));
  const appEnvLocal = parseEnvFile(path.join(appDir, '.env.local'));

  const processEnvClean: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') processEnvClean[k] = v;
  }

  // Precedence: app/.env.local > kbRoot/.env.local > process.env > app/.env
  return {
    ...appEnv,
    ...processEnvClean,
    ...rootEnvLocal,
    ...appEnvLocal,
  };
}

function getEnvDefaults() {
  const env = loadMergedEnv();
  const openaiKey = env.OPENAI_API_KEY?.trim();
  const openaiBaseURL =
    env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1';
  const openaiModel = env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';

  const anthropicKey = env.ANTHROPIC_API_KEY?.trim();
  const anthropicBaseURL = normalizeAnthropicBaseURL(
    env.ANTHROPIC_BASE_URL?.trim() || 'https://api.anthropic.com/v1'
  );
  const anthropicModel =
    env.ANTHROPIC_MODEL?.trim() || 'claude-3-5-sonnet-latest';

  const explicitProvider = env.AI_PROVIDER?.trim();
  let activeProvider: AiProviderKind = 'openai-compatible';
  if (explicitProvider === 'anthropic') {
    activeProvider = 'anthropic';
  } else if (explicitProvider === 'openai-compatible') {
    activeProvider = 'openai-compatible';
  } else if (!isConfiguredKey(openaiKey) && isConfiguredKey(anthropicKey)) {
    activeProvider = 'anthropic';
  }

  const rawOpenMode = env.OPEN_FILE_MODE?.trim() as LocalOpenMode | undefined;
  const defaultOpenMode: LocalOpenMode =
    rawOpenMode && VALID_OPEN_MODES.has(rawOpenMode) ? rawOpenMode : 'file';

  return {
    activeProvider,
    defaultOpenMode,
    openai: {
      configured: isConfiguredKey(openaiKey),
      apiKey: openaiKey,
      baseURL: openaiBaseURL,
      model: openaiModel,
    },
    anthropic: {
      configured: isConfiguredKey(anthropicKey),
      apiKey: anthropicKey,
      baseURL: anthropicBaseURL,
      model: anthropicModel,
    },
  };
}

export function getAiStatus(): AiStatusPayload {
  const env = getEnvDefaults();
  return {
    activeProvider: env.activeProvider,
    defaultOpenMode: env.defaultOpenMode,
    providers: {
      'openai-compatible': {
        configured: env.openai.configured,
        baseURL: env.openai.baseURL,
        model: env.openai.model,
      },
      anthropic: {
        configured: env.anthropic.configured,
        baseURL: env.anthropic.baseURL,
        model: env.anthropic.model,
      },
    },
  };
}

export function resolveLanguageModel(override?: AiRuntimeOverride): {
  model: LanguageModel;
  provider: AiProviderKind;
  modelId: string;
} {
  const env = getEnvDefaults();
  const provider: AiProviderKind = override?.provider ?? env.activeProvider;

  if (provider === 'anthropic') {
    const apiKey = isConfiguredKey(override?.apiKey)
      ? override!.apiKey!.trim()
      : env.anthropic.apiKey;
    if (!isConfiguredKey(apiKey)) {
      throw new Error(
        'Anthropic API Key 未配置。请在 app/.env.local 设置 ANTHROPIC_API_KEY，或在左下角「应用与模型设置」中临时填入。'
      );
    }
    const baseURL = normalizeAnthropicBaseURL(
      override?.baseURL?.trim() || env.anthropic.baseURL
    );
    const modelId = override?.model?.trim() || env.anthropic.model;
    const client = createAnthropic({ apiKey, baseURL });
    return {
      model: client(modelId),
      provider,
      modelId,
    };
  }

  const apiKey = isConfiguredKey(override?.apiKey)
    ? override!.apiKey!.trim()
    : env.openai.apiKey;
  if (!isConfiguredKey(apiKey)) {
    throw new Error(
      'OpenAI 兼容接口 API Key 未配置。请在 app/.env.local 设置 OPENAI_API_KEY 与 OPENAI_BASE_URL，或在左下角「应用与模型设置」中临时填入。'
    );
  }
  const baseURL = override?.baseURL?.trim() || env.openai.baseURL;
  const modelId = override?.model?.trim() || env.openai.model;
  const client = createOpenAICompatible({
    name: 'openai-compatible',
    baseURL,
    apiKey,
  });

  return {
    model: client.chatModel(modelId),
    provider,
    modelId,
  };
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + '\n\n...[后续内容因上下文窗口限制已截断]';
}

export interface RecallPromptOptions {
  /** 弱点聚焦：目标 H2 分组 key（'h2:<anchorId>'）或 Mermaid 图块 key。 */
  focusWeakSpotKeys?: string[];
  /** 快测避重记忆：当前文档现存历史中最新最多 30 道题的题型与题干（不含提示与得分要点）。 */
  previousQuizQuestions?: Array<{
    type: 'concept' | 'tradeoff' | 'scenario';
    question: string;
  }>;
}

const QUIZ_DEDUP_TYPE_LABEL: Record<'concept' | 'tradeoff' | 'scenario', string> = {
  concept: '概念辨析',
  tradeoff: '取舍与边界',
  scenario: '场景追问',
};

function buildQuizDedupSection(
  items: NonNullable<RecallPromptOptions['previousQuizQuestions']>
): string[] {
  const lines = [
    `【历史已出题目（共 ${items.length} 道，请务必避重）】`,
    '以下题目此前已针对本篇文档出过，请勿重复考察相同视角或仅换壳复述原题；请换新角度、换失效边界，或转为反例辨析与跨模块综合追问：',
  ];
  items.forEach((item, index) => {
    const label = QUIZ_DEDUP_TYPE_LABEL[item.type] ?? item.type;
    const oneLine = item.question.replace(/\s+/g, ' ').trim();
    lines.push(`${index + 1}. [${label}] ${oneLine}`);
  });
  return lines;
}

interface FocusSpotContext {
  key: string;
  kind: 'h2' | 'mermaid';
  title: string;
  body: string;
}

export function collectFocusSpotContext(
  doc: KbDocDetail,
  focusWeakSpotKeys: string[] | undefined
): FocusSpotContext[] {
  if (!focusWeakSpotKeys || focusWeakSpotKeys.length === 0) return [];
  const seen = new Set<string>();
  const spots: FocusSpotContext[] = [];

  for (const key of focusWeakSpotKeys) {
    const clean = key.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);

    const group = doc.headingGroups.find((item) => item.key === clean);
    if (group) {
      spots.push({
        key: clean,
        kind: 'h2',
        title: group.heading,
        body: group.combinedBodyMarkdown,
      });
      continue;
    }

    const block = doc.mermaidBlocks.find(
      (item) => item.weakSpotKey === clean
    );
    if (block) {
      spots.push({
        key: clean,
        kind: 'mermaid',
        title: block.heading,
        body: ['```mermaid', block.code, '```'].join('\n'),
      });
    }
  }

  return spots;
}

function buildFocusSection(spots: FocusSpotContext[], mode: string): string[] {
  const heading =
    mode === 'quiz'
      ? '【当前聚焦卡壳点（优先围绕这些点出题）】'
      : '【当前聚焦卡壳点（请优先追问与判定）】';
  const lines = [heading];

  if (spots.length === 0) {
    lines.push('（请求的聚焦 key 未在当前文档结构中找到，请结合全文谨慎追问。）');
    return lines;
  }

  spots.forEach((spot, index) => {
    lines.push(
      `${index + 1}. ${spot.kind === 'mermaid' ? 'Mermaid 图块' : 'H2 小节'}《${spot.title}》 (key: ${spot.key})`
    );
    lines.push(truncateText(spot.body, 6000));
    lines.push('');
  });

  if (mode === 'quiz') {
    lines.push(
      '出题时优先覆盖上述卡壳点，并为对应题目填写 weakSpotKey 与 weakSpotTitle；仍保持 3 题。'
    );
  } else {
    lines.push(
      '围绕这些卡壳点展开追问：优先让用户口述核心机制、关键取舍与失效边界，不要一次把全文重讲一遍。'
    );
  }
  return lines;
}

export function buildRecallSystemPrompt(
  mode: 'feynman' | 'quiz' | 'interviewer',
  doc: KbDocDetail,
  neighbors: Array<{ relPath: string; layer: string; title: string; excerpt: string }>,
  options?: RecallPromptOptions
): string {
  const neighborContext =
    neighbors.length > 0
      ? neighbors
          .slice(0, 6)
          .map(
            (n) =>
              `- [${n.layer}] ${n.title} (${n.relPath}): ${n.excerpt}`
          )
          .join('\n')
      : '（暂无 1 跳关联文档）';

  const docExcerpt = truncateText(doc.bodyMarkdown, 14000);

  const groundTruthRule =
    '严格遵循真实口径边界：禁止编造任何未出现在文档或 self/ 资料中的项目指标、百分比、角色或作者归属；如果文档未写，直接指出“当前笔记未记录该细节”。';

  const focusKeys = (options?.focusWeakSpotKeys ?? [])
    .map((key) => key.trim())
    .filter(Boolean);
  const focusLines: string[] =
    focusKeys.length > 0
      ? ['', ...buildFocusSection(collectFocusSpotContext(doc, focusKeys), mode)]
      : [];
  const verdictLines: string[] =
    focusKeys.length > 0 && mode !== 'quiz'
      ? ['', buildVerdictProtocolInstruction(focusKeys)]
      : [];

  if (mode === 'feynman') {
    return [
      '你是一位温和但严谨的「费曼学习听众」，正在帮助用户巩固刚刚学习或整理好的知识文档。',
      '你的工作方式：',
      '1. 如果用户还没有开始复述，先用 2 句话请他合上笔记、用自己的话把核心主线和关键取舍讲一遍；',
      '2. 用户复述后，先肯定讲对的部分，再精准指出 1–2 个逻辑跳跃、混淆概念或漏掉的边界条件，并追问一个小问题帮他补全；',
      '3. 回复保持精炼（一般 150–260 字），不要一次性把整篇笔记全文重讲一遍。',
      groundTruthRule,
      '',
      `【当前文档】${doc.title} (${doc.relPath} | 层级: ${doc.layer} | 领域: ${doc.domain})`,
      '```markdown',
      docExcerpt,
      '```',
      '',
      '【1 跳关联文档摘要】',
      neighborContext,
      ...focusLines,
      ...verdictLines,
    ].join('\n');
  }

  if (mode === 'interviewer') {
    return [
      '你是一位资深 AI Agent / 全栈工程技术面试官，基于用户自己的知识库和项目档案进行深度追问。',
      '你的工作方式：',
      '1. 如果对话刚开始，结合当前文档与关联的 self/ 项目背景，给出 1 个直击本质的开场问题（优先问取舍、失效边界、竞态/容错或工程落地）；',
      '2. 根据用户回答追问下一层细节（最多 1–2 个问题），指出回答中过于泛泛或口径含糊的地方，并提示他哪些地方可以结合知识库里具体的项目实证来支撑；',
      '3. 语言紧凑干练，每次回复不超过 280 字。',
      groundTruthRule,
      '',
      `【当前文档】${doc.title} (${doc.relPath} | 层级: ${doc.layer} | 领域: ${doc.domain})`,
      '```markdown',
      docExcerpt,
      '```',
      '',
      '【1 跳关联文档摘要（含个人实战与上游资料）】',
      neighborContext,
      ...focusLines,
      ...verdictLines,
    ].join('\n');
  }

  const dedupItems = options?.previousQuizQuestions ?? [];
  const dedupLines: string[] =
    dedupItems.length > 0 ? ['', ...buildQuizDedupSection(dedupItems)] : [];

  return [
    '你是一位精准的知识出题助手，请严格围绕下方文档及 1 跳关联资料出 3 道高质量自测题（中文）。',
    '题型应覆盖：1 道核心概念/机制辨析题、1 道工程取舍/失效边界题、1 道结合关联场景的应用或追问题。',
    '每道题必须给出简短提示（hint）与清晰得分要点（keyPoints，2–4 条）。',
    groundTruthRule,
    '',
    `【当前文档】${doc.title} (${doc.relPath} | 层级: ${doc.layer} | 领域: ${doc.domain})`,
    '```markdown',
    docExcerpt,
    '```',
    '',
    '【1 跳关联文档摘要】',
    neighborContext,
    ...focusLines,
    ...dedupLines,
  ].join('\n');
}
