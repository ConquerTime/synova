import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { getKbRoot } from '@/lib/kb/index-manager';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

const ASSET_LAYERS = new Set(['sources', 'wiki', 'self', 'spaces']);

export async function GET(req: NextRequest) {
  const rel = req.nextUrl.searchParams.get('path')?.trim() ?? '';
  const ext = path.posix.extname(rel).toLowerCase();
  const top = rel.split('/')[0];
  if (
    !rel ||
    !CONTENT_TYPES[ext] ||
    !ASSET_LAYERS.has(top) ||
    rel.includes('..') ||
    rel.includes('\\') ||
    rel.includes('\0') ||
    path.isAbsolute(rel)
  ) {
    return NextResponse.json({ error: '不提供该文件' }, { status: 403 });
  }

  const abs = resolveSafeKbFile(getKbRoot(), rel);
  if (!abs) {
    return NextResponse.json({ error: '未找到图片' }, { status: 404 });
  }

  const buf = fs.readFileSync(abs);
  return new NextResponse(buf, {
    headers: {
      'Content-Type': CONTENT_TYPES[ext],
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
