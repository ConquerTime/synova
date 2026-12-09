import { NextResponse } from 'next/server';
import { resolveOrcaCommand } from '@/lib/kb/revision-queue/orca-bridge';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * Command presence only. The entry stays visible even when Orca is not running;
 * `bot list` and send failures surface separately.
 */
export async function GET() {
  return NextResponse.json(
    { ok: true, available: Boolean(resolveOrcaCommand()) },
    { headers: NO_STORE }
  );
}