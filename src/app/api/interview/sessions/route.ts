import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getInterviewCorpusManager } from '@/lib/interview/corpus';
import { withKbWrite } from '@/lib/kb/runtime-switch';
import type { MockSession } from '@/lib/interview/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MockSessionTurnSchema = z.object({
  cardId: z.string().min(1),
  topic: z.string(),
  question: z.string(),
  userAnswer: z.string(),
  durationSeconds: z.number().nonnegative(),
  selfRating: z.enum(['untested', 'gap', 'partial', 'strong']),
  aiReviewMarkdown: z.string().optional(),
  aiCoachMarkdown: z.string().optional(),
  aiFollowUps: z
    .array(
      z.object({
        prompt: z.string(),
        userReply: z.string(),
        aiReply: z.string(),
      })
    )
    .optional(),
});

const MockSessionSchema = z.object({
  id: z.string().min(1),
  preset: z.enum(['due-weak', 'project-stress', 'interview', 'full-45min']),
  title: z.string().min(1),
  startedAt: z.string().min(1),
  completedAt: z.string().min(1),
  totalSeconds: z.number().nonnegative(),
  turns: z.array(MockSessionTurnSchema),
});

export async function GET() {
  const manager = getInterviewCorpusManager();
  return NextResponse.json(
    { sessions: manager.store.listSessions() },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

async function handlePost(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = MockSessionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'session.id and valid MockSession fields are required', issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const manager = getInterviewCorpusManager();
  const saved = manager.store.saveSession(parsed.data as MockSession);
  return NextResponse.json({ session: saved }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  return withKbWrite(() => handlePost(req));
}
