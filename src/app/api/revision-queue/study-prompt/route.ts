import { NextResponse } from 'next/server';
import { createQueueStudyPromptHandler } from '@/lib/kb/revision-queue/http-handlers';
import { isSameOriginRequest } from '@/lib/kb/same-origin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createQueueStudyPromptHandler();

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'forbidden', message: '仅允许同源请求' },
      { status: 403 }
    );
  }
  return handlers.POST(req);
}