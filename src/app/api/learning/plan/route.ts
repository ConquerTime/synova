import { NextResponse } from 'next/server';
import { createLearningPlanHandlers } from '@/lib/kb/learning-service';
import { isSameOriginRequest } from '@/lib/kb/same-origin';
import { withKbWrite } from '@/lib/kb/runtime-switch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createLearningPlanHandlers();

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'forbidden', message: '仅允许同源请求' },
      { status: 403 }
    );
  }
  return withKbWrite(() => handlers.POST(req));
}