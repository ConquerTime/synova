import { NextResponse } from 'next/server';
import { getInterviewCorpusManager } from '@/lib/interview/corpus';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    const manager = getInterviewCorpusManager();
    return NextResponse.json(manager.getPayload(), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '加载面试语料失败' },
      { status: 500 }
    );
  }
}
