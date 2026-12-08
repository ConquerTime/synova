import fs from 'node:fs';
import { NextRequest, NextResponse } from 'next/server';
import { getKbRoot } from '@/lib/kb/index-manager';
import { resolveAssetContentType } from '@/lib/kb/asset-policy';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const rel = req.nextUrl.searchParams.get('path')?.trim() ?? '';
  const contentType = resolveAssetContentType(rel);
  if (!contentType) {
    return NextResponse.json({ error: '不提供该文件' }, { status: 403 });
  }

  const abs = resolveSafeKbFile(getKbRoot(), rel);
  if (!abs) {
    return NextResponse.json({ error: '未找到图片' }, { status: 404 });
  }

  const buf = fs.readFileSync(abs);
  return new NextResponse(buf, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
