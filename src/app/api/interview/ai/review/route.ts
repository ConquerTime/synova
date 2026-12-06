import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { buildReviewMessages, buildReviewSystemPrompt } from '@/lib/interview/ai-prompts';
import {
  createInterviewAiSseResponse,
  FollowUpTurnSchema,
  ProjectOverviewPromptSchema,
  ProviderConfigSchema,
} from '@/lib/interview/ai-stream';
import type { ProjectOverview } from '@/lib/interview/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const AiReviewRequestSchema = z.object({
  question: z.string().min(1),
  referenceAnswer: z.string(),
  userAnswer: z.string().min(1),
  projectOverview: ProjectOverviewPromptSchema,
  followUpHistory: z.array(FollowUpTurnSchema).optional(),
  followUpUserReply: z.string().optional(),
  providerConfig: ProviderConfigSchema,
});

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = AiReviewRequestSchema.safeParse(rawBody);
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
    followUpHistory: parsed.data.followUpHistory,
    followUpUserReply: parsed.data.followUpUserReply,
  };

  return createInterviewAiSseResponse({
    system: buildReviewSystemPrompt(promptReq),
    messages: buildReviewMessages(promptReq),
    maxOutputTokens: 1200,
    providerConfig: parsed.data.providerConfig,
  });
}
