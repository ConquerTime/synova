import { NextRequest, NextResponse } from 'next/server';
import { getIndexManager } from '@/lib/kb/index-manager';
import type { KbLayer } from '@/lib/kb/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const VALID_LAYERS = new Set<KbLayer>(['sources', 'wiki', 'self', 'spaces']);

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q') ?? '';
  const layerParam = req.nextUrl.searchParams.get('layer')?.trim();
  const domainParam = req.nextUrl.searchParams.get('domain')?.trim();

  const layer =
    layerParam && VALID_LAYERS.has(layerParam as KbLayer)
      ? (layerParam as KbLayer)
      : undefined;
  const domain = domainParam && domainParam !== 'all' ? domainParam : undefined;

  const manager = getIndexManager();
  const hits = manager.search(q, { layer, domain });
  return NextResponse.json({ query: q, hits });
}
