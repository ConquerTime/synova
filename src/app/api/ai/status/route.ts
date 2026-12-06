import { NextResponse } from 'next/server';
import { getAiStatus } from '@/lib/kb/ai-provider';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json(getAiStatus());
}
