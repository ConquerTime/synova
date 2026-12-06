import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getInterviewCorpusManager } from '@/lib/interview/corpus';
import { withKbWrite } from '@/lib/kb/runtime-switch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const RehearsalProgressSchema = z.object({
  scriptId: z.string().min(1),
  durationSeconds: z.number().nonnegative().optional(),
  targetSeconds: z.number().positive().optional(),
  mode: z.enum(['read', 'skeleton', 'cloze']).optional(),
  checkedHooks: z.array(z.string()).optional(),
  hardSegmentIds: z.array(z.string()).optional(),
  logRun: z.boolean().optional(),
});

async function handlePost(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = RehearsalProgressSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'scriptId is required', issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const manager = getInterviewCorpusManager();
  const state = manager.store.recordRehearsal(parsed.data);

  return NextResponse.json({ state }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  return withKbWrite(() => handlePost(req));
}
