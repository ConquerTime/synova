import { NextRequest, NextResponse } from 'next/server';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { buildRecallSystemPrompt, resolveLanguageModel } from '@/lib/kb/ai-provider';
import { getIndexManager } from '@/lib/kb/index-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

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

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = QuizRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: '缺少有效 docId' }, { status: 400 });
  }

  const manager = getIndexManager();
  const docContext = manager.getDocContext(parsed.data.docId);
  if (!docContext) {
    return NextResponse.json({ error: `未找到文档: ${parsed.data.docId}` }, { status: 404 });
  }
  if (docContext.doc.kind === 'html') {
    return NextResponse.json(
      { error: 'HTML 原始资料不参与 AI 抽测' },
      { status: 400 }
    );
  }

  let resolvedModel;
  try {
    resolvedModel = resolveLanguageModel(parsed.data.providerConfig);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'AI 模型配置错误' },
      { status: 400 }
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

  const system = buildRecallSystemPrompt(
    'quiz',
    docContext.doc,
    neighbors,
    { focusWeakSpotKeys: parsed.data.focusWeakSpotKeys }
  );
  const focusKeys = parsed.data.focusWeakSpotKeys?.filter(Boolean) ?? [];
  const prompt =
    focusKeys.length > 0
      ? `请针对《${docContext.doc.title}》优先围绕当前聚焦卡壳点生成 3 道高质量主动回忆自测题，并为对应题目填写 weakSpotKey 与 weakSpotTitle。`
      : `请针对《${docContext.doc.title}》生成 3 道高质量主动回忆自测题。`;

  try {
    const result = await generateText({
      model: resolvedModel.model,
      output: Output.object({ schema: QuizResponseSchema }),
      system,
      prompt,
    });
    return NextResponse.json({
      ok: true,
      provider: resolvedModel.provider,
      model: resolvedModel.modelId,
      questions: result.output.questions,
    });
  } catch (structuredErr) {
    // Fallback for third-party OpenAI-compatible relays that reject JSON schema response_format
    try {
      const fallback = await generateText({
        model: resolvedModel.model,
        system:
          system +
          '\n\n严格只返回纯 JSON，不要任何额外解释或 Markdown 代码块，格式：{"questions":[{"id":"q1","type":"concept","question":"...","hint":"...","keyPoints":["...","..."],"weakSpotKey":"h2:example","weakSpotTitle":"卡壳小节标题"}]}（type 只能是 concept | tradeoff | scenario，共 3 题；weakSpotKey/weakSpotTitle 仅在围绕卡壳点出题时填写）。',
        prompt,
      });
      const json = extractJsonObject(fallback.text);
      const validated = QuizResponseSchema.parse(json);
      return NextResponse.json({
        ok: true,
        provider: resolvedModel.provider,
        model: resolvedModel.modelId,
        questions: validated.questions,
      });
    } catch (fallbackErr) {
      const msg =
        fallbackErr instanceof Error
          ? fallbackErr.message
          : structuredErr instanceof Error
            ? structuredErr.message
            : '生成自测题失败';
      return NextResponse.json({ error: msg }, { status: 502 });
    }
  }
}
