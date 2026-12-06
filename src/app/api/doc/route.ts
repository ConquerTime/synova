import { NextRequest, NextResponse } from 'next/server';
import { getIndexManager } from '@/lib/kb/index-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const rawId = req.nextUrl.searchParams.get('id')?.trim();
  if (!rawId) {
    return NextResponse.json({ error: '缺少参数 id' }, { status: 400 });
  }

  let docId = rawId;
  try {
    docId = decodeURIComponent(rawId);
  } catch {
    // keep rawId
  }
  docId = docId.replace(/\.md$/i, '');

  const manager = getIndexManager();
  const context = manager.getDocContext(docId);
  if (!context) {
    return NextResponse.json({ error: `未找到文档: ${docId}` }, { status: 404 });
  }

  return NextResponse.json(context);
}
