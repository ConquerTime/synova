import { NextRequest, NextResponse } from 'next/server';
import { convertToModelMessages, streamText, type UIMessage } from 'ai';
import { z } from 'zod';
import { buildRecallSystemPrompt, resolveLanguageModel } from '@/lib/kb/ai-provider';
import { getIndexManager } from '@/lib/kb/index-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ProviderOverrideSchema = z
  .object({
    provider: z.enum(['openai-compatible', 'anthropic']).optional(),
    apiKey: z.string().optional(),
    baseURL: z.string().optional(),
    model: z.string().optional(),
  })
  .optional();

const ChatRequestSchema = z.object({
  docId: z.string().min(1),
  mode: z.enum(['feynman', 'interviewer']).default('feynman'),
  messages: z.array(z.any()),
  providerConfig: ProviderOverrideSchema,
  focusWeakSpotKeys: z.array(z.string().min(1)).max(20).optional(),
});

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = ChatRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: '请求参数格式不正确', issues: parsed.error.issues },
      { status: 400 }
    );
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
    parsed.data.mode,
    docContext.doc,
    neighbors,
    { focusWeakSpotKeys: parsed.data.focusWeakSpotKeys }
  );
  try {
    const modelMessages = await convertToModelMessages(parsed.data.messages as UIMessage[]);

    const result = streamText({
      model: resolvedModel.model,
      system,
      messages: modelMessages,
    });

    return result.toUIMessageStreamResponse({
      onError: (err) => (err instanceof Error ? err.message : String(err)),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '调用 AI 对话接口失败' },
      { status: 502 }
    );
  }
}
