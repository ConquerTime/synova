import { generateText, Output, type LanguageModel } from 'ai';
import { z } from 'zod';
import { buildRecallSystemPrompt, resolveLanguageModel } from './ai-provider';
import {
  collectQuizDedupMemory,
  QUIZ_DEDUP_LIMIT,
  type AiQuizQuestionRecord,
} from './ai-session-state';
import { AiSessionStore } from './ai-session-store';
import { getIndexManager, type KbIndexManager } from './index-manager';
import { withKbWrite } from './runtime-switch';
import type { AiProviderKind, AiRuntimeOverride } from './types';

const QuizRequestSchema = z.object({
  docId: z.string().min(1),
  providerConfig: z
    .object({
      provider: z.enum(['openai-compatible', 'anthropic']).optional(),
      apiKey: z.string().optional(),
      baseURL: z.string().optional(),
      model: z.string().optional(),
    })
    .optional(),
  focusWeakSpotKeys: z.array(z.string().min(1)).max(20).optional(),
});

const QuizQuestionSchema = z.object({
  id: z.string(),
  type: z.enum(['concept', 'tradeoff', 'scenario']),
  question: z.string(),
  hint: z.string(),
  keyPoints: z.array(z.string()).min(1).max(6),
  weakSpotKey: z.string().optional(),
  weakSpotTitle: z.string().optional(),
});

const QuizResponseSchema = z.object({
  questions: z.array(QuizQuestionSchema).min(1).max(5),
});

function extractJsonObject(text: string): unknown {
  const cleaned = text.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : cleaned;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error('模型输出中未找到有效 JSON 对象');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

function jsonNoStore(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function defaultGenerateQuiz(params: {
  model: LanguageModel;
  system: string;
  prompt: string;
}): Promise<AiQuizQuestionRecord[]> {
  try {
    const result = await generateText({
      model: params.model,
      output: Output.object({ schema: QuizResponseSchema }),
      system: params.system,
      prompt: params.prompt,
    });
    return result.output.questions;
  } catch (structuredErr) {
    // Fallback for third-party OpenAI-compatible relays that reject JSON schema response_format
    try {
      const fallback = await generateText({
        model: params.model,
        system:
          params.system +
          '\n\n严格只返回纯 JSON，不要任何额外解释或 Markdown 代码块，格式：{"questions":[{"id":"q1","type":"concept","question":"...","hint":"...","keyPoints":["...","..."],"weakSpotKey":"h2:example","weakSpotTitle":"卡壳小节标题"}]}（type 只能是 concept | tradeoff | scenario，共 3 题；weakSpotKey/weakSpotTitle 仅在围绕卡壳点出题时填写）。',
        prompt: params.prompt,
      });
      const json = extractJsonObject(fallback.text);
      const validated = QuizResponseSchema.parse(json);
      return validated.questions;
    } catch (fallbackErr) {
      throw fallbackErr instanceof Error
        ? fallbackErr
        : structuredErr instanceof Error
          ? structuredErr
          : new Error('生成自测题失败');
    }
  }
}

export interface AiQuizHttpDeps {
  getIndexManager?: () => KbIndexManager;
  resolveLanguageModel?: (override?: AiRuntimeOverride) => {
    model: LanguageModel;
    provider: AiProviderKind;
    modelId: string;
  };
  generateQuiz?: (params: {
    model: LanguageModel;
    system: string;
    prompt: string;
  }) => Promise<AiQuizQuestionRecord[]>;
}

export function createAiQuizPostHandler(deps: AiQuizHttpDeps = {}) {
  const resolveManager = deps.getIndexManager ?? getIndexManager;
  const resolveModel = deps.resolveLanguageModel ?? resolveLanguageModel;
  const runGenerateQuiz = deps.generateQuiz ?? defaultGenerateQuiz;

  return async function POST(req: Request): Promise<Response> {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonNoStore({ error: '无效的 JSON 请求体' }, 400);
    }

    const parsed = QuizRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonNoStore({ error: '缺少有效 docId' }, 400);
    }

    const manager = resolveManager();
    const docContext = manager.getDocContext(parsed.data.docId);
    if (!docContext) {
      return jsonNoStore({ error: `未找到文档: ${parsed.data.docId}` }, 404);
    }
    if (docContext.doc.kind === 'html') {
      return jsonNoStore({ error: 'HTML 原始资料不参与 AI 抽测' }, 400);
    }

    let resolvedModel;
    try {
      resolvedModel = resolveModel(parsed.data.providerConfig);
    } catch (err) {
      return jsonNoStore(
        { error: err instanceof Error ? err.message : 'AI 模型配置错误' },
        400
      );
    }

    const neighbors = docContext.subgraphNodes
      .filter((n) => n.id !== docContext.doc.id)
      .map((n) => ({
        relPath: n.relPath,
        layer: n.layer,
        title: n.title,
        excerpt: n.excerpt,
      }));

    const store = new AiSessionStore(manager.kbRoot);
    const activeQuizSessions = store.listForDoc(docContext.doc.id).quiz;
    const dedupMemory = collectQuizDedupMemory(activeQuizSessions, QUIZ_DEDUP_LIMIT);

    const focusKeys = parsed.data.focusWeakSpotKeys?.filter(Boolean) ?? [];
    const system = buildRecallSystemPrompt('quiz', docContext.doc, neighbors, {
      focusWeakSpotKeys: focusKeys.length > 0 ? focusKeys : undefined,
      previousQuizQuestions: dedupMemory,
    });
    const prompt =
      focusKeys.length > 0
        ? `请针对《${docContext.doc.title}》优先围绕当前聚焦卡壳点生成 3 道高质量主动回忆自测题，并为对应题目填写 weakSpotKey 与 weakSpotTitle。`
        : `请针对《${docContext.doc.title}》生成 3 道高质量主动回忆自测题。`;

    let questions: AiQuizQuestionRecord[];
    try {
      questions = await runGenerateQuiz({
        model: resolvedModel.model,
        system,
        prompt,
      });
    } catch (err) {
      return jsonNoStore(
        { error: err instanceof Error ? err.message : '生成自测题失败' },
        502
      );
    }

    // Ensure strictly unique, non-empty question ids within this set
    const seenIds = new Set<string>();
    const normalizedQuestions = questions.map((q, idx) => {
      const baseId = q.id?.trim() ? q.id.trim() : `q-${idx + 1}`;
      let uniqueId = baseId;
      let suffix = 2;
      while (seenIds.has(uniqueId)) {
        uniqueId = `${baseId}-${suffix}`;
        suffix += 1;
      }
      seenIds.add(uniqueId);
      return {
        ...q,
        id: uniqueId,
      };
    });

    const saveOutcome = await withKbWrite(() => {
      const writeStore = new AiSessionStore(resolveManager().kbRoot);
      const session = writeStore.saveQuizSession({
        docId: docContext.doc.id,
        questions: normalizedQuestions,
        focusWeakSpotKeys: focusKeys.length > 0 ? focusKeys : undefined,
      });
      return jsonNoStore({
        ok: true,
        provider: resolvedModel.provider,
        model: resolvedModel.modelId,
        questions: session.questions,
        session,
        dedupCount: dedupMemory.length,
      });
    });

    return saveOutcome;
  };
}
