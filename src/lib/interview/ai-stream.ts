import { NextResponse } from 'next/server';
import { streamText } from 'ai';
import { z } from 'zod';
import { resolveLanguageModel } from '@/lib/kb/ai-provider';
import type { InterviewLlmMessage } from './ai-prompts';

export const ProviderConfigSchema = z
  .object({
    provider: z.enum(['openai-compatible', 'anthropic']).optional(),
    apiKey: z.string().optional(),
    baseURL: z.string().optional(),
    model: z.string().optional(),
  })
  .optional();

export const ProjectOverviewPromptSchema = z
  .object({
    slug: z.string(),
    title: z.string(),
    cvName: z.string(),
    roleVerbs: z.string(),
    cvMetricsSummary: z.string(),
    sixtySecondPitch: z.string(),
    oneLineClosing: z.string(),
    dTierWarnings: z.array(z.string()),
  })
  .optional();

export const FollowUpTurnSchema = z.object({
  prompt: z.string(),
  userReply: z.string(),
  aiReply: z.string(),
});

export function createInterviewAiSseResponse(params: {
  system: string;
  messages: InterviewLlmMessage[];
  maxOutputTokens: number;
  providerConfig?: z.infer<typeof ProviderConfigSchema>;
}): Response {
  let resolvedModel;
  try {
    resolvedModel = resolveLanguageModel(params.providerConfig);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'AI 模型配置错误' },
      { status: 400 }
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      try {
        const result = streamText({
          model: resolvedModel.model,
          system: params.system,
          messages: params.messages,
          temperature: 0.3,
          maxOutputTokens: params.maxOutputTokens,
        });

        for await (const delta of result.textStream) {
          if (delta) {
            sendEvent({ delta });
          }
        }
        sendEvent({ done: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendEvent({ error: message });
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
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
