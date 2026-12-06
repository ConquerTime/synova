import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { buildCoachMessages, buildCoachSystemPrompt } from '@/lib/interview/ai-prompts';
import {
  createInterviewAiSseResponse,
  FollowUpTurnSchema,
  ProjectOverviewPromptSchema,
  ProviderConfigSchema,
} from '@/lib/interview/ai-stream';
import type { ProjectOverview } from '@/lib/interview/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const AiCoachRequestSchema = z.object({
  question: z.string().min(1),
  referenceAnswer: z.string(),
  userAnswer: z.string().min(1),
  projectOverview: ProjectOverviewPromptSchema,
  aiReviewMarkdown: z.string().optional(),
  followUpHistory: z.array(FollowUpTurnSchema).optional(),
  providerConfig: ProviderConfigSchema,
});

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = AiCoachRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: '请求参数格式不正确', issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const promptReq = {
    question: parsed.data.question,
    referenceAnswer: parsed.data.referenceAnswer,
    userAnswer: parsed.data.userAnswer,
    projectOverview: parsed.data.projectOverview as ProjectOverview | undefined,
    aiReviewMarkdown: parsed.data.aiReviewMarkdown,
    followUpHistory: parsed.data.followUpHistory,
  };

  return createInterviewAiSseResponse({
    system: buildCoachSystemPrompt(promptReq),
    messages: buildCoachMessages(promptReq),
    maxOutputTokens: 2000,
    providerConfig: parsed.data.providerConfig,
  });
}
