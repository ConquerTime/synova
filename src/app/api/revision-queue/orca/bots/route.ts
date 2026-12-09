import { NextResponse } from 'next/server';
import { listOrcaBots, OrcaBridgeError } from '@/lib/kb/revision-queue/orca-bridge';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

/** Unpaused bot names from `orca bot list --json` (name, id, specialty only). */
export async function GET() {
  try {
    const { bots } = await listOrcaBots();
    return json({ ok: true, available: true, bots });
  } catch (err) {
    if (err instanceof OrcaBridgeError && err.code === 'orca-unavailable') {
      return json({ ok: true, available: false, bots: [] });
    }
    const message = err instanceof Error ? err.message : String(err);
    return json({ ok: false, available: true, bots: [], message }, 502);
  }
}