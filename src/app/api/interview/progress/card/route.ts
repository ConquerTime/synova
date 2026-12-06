import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getInterviewCorpusManager } from '@/lib/interview/corpus';
import { withKbWrite } from '@/lib/kb/runtime-switch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CardProgressSchema = z.object({
  cardId: z.string().min(1),
  status: z.enum(['untested', 'gap', 'partial', 'strong']),
  notes: z.string().max(4000).optional(),
  durationSeconds: z.number().nonnegative().optional(),
});

async function handlePost(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = CardProgressSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'cardId and status are required', issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const manager = getInterviewCorpusManager();
  const state = manager.store.updateCardProgress(parsed.data.cardId, {
    status: parsed.data.status,
    notes: parsed.data.notes,
    durationSeconds: parsed.data.durationSeconds,
  });

  return NextResponse.json({ state }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  return withKbWrite(() => handlePost(req));
}
