import { NextResponse } from 'next/server';
import { getIndexManager } from '@/lib/kb/index-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const manager = getIndexManager();
  return NextResponse.json(manager.getCorpus());
}
