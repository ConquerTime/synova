import { NextResponse } from 'next/server';
import { getIndexManager } from '@/lib/kb/index-manager';
import { isSameOriginRequest } from '@/lib/kb/same-origin';
import { buildOrcaHandoffTitle } from '@/lib/kb/revision-queue/orca-handoff';
import { listOrcaBots, OrcaBridgeError, sendOrcaHandoff } from '@/lib/kb/revision-queue/orca-bridge';
import {
  buildStudyContextForItems,
  queueCore,
  readQueue,
} from '@/lib/kb/revision-queue/service';
import type { RevisionItem } from '@/lib/kb/revision-queue/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

type HandoffKind = 'revision' | 'study';

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

function bridgeStatus(code: string): number {
  switch (code) {
    case 'orca-unavailable':
      return 503;
    case 'bot-not-listed':
      return 400;
    default:
      return 502;
  }
}

/**
 * Rebuild the exact same handoff body the copy endpoints render, then hand it
 * to a fresh chat of one bot from the *current* `bot list`. Queue state and
 * Markdown stay untouched.
 */
export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return json({ error: 'forbidden', message: '仅允许同源请求' }, 403);
  }

  let payload: Record<string, unknown>;
  try {
    const body: unknown = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('not an object');
    }
    payload = body as Record<string, unknown>;
  } catch {
    return json({ error: 'invalid-input', message: '无效的 JSON 请求体' }, 400);
  }

  const bot = typeof payload.bot === 'string' ? payload.bot : '';
  const kind: HandoffKind | null =
    payload.kind === 'study' ? 'study' : payload.kind === 'revision' ? 'revision' : null;
  const ids = Array.isArray(payload.ids)
    ? Array.from(new Set(payload.ids.map((id) => String(id).trim()).filter(Boolean)))
    : [];

  if (!bot || !kind || ids.length === 0) {
    return json(
      { error: 'invalid-input', message: '需要 bot、kind（revision/study）与至少一个修订项 id' },
      400
    );
  }

  try {
    const manager = getIndexManager();
    const loaded = readQueue(manager.kbRoot);
    const byId = new Map(loaded.queue.items.map((item) => [item.id, item]));
    const items: RevisionItem[] = ids.map((id) => {
      const item = byId.get(id);
      if (!item) {
        throw new queueCore.RevisionQueueError('not-found', `未找到修订项：${id}`);
      }
      return item;
    });

    let prompt: string;
    if (kind === 'study') {
      const corpus = manager.getCorpus();
      const docTitles = new Map(corpus.docs.map((doc) => [doc.id, doc.title]));
      prompt = buildStudyContextForItems(items, corpus.plans, docTitles).prompt;
    } else {
      prompt = queueCore.renderBatchHandoffPrompt(items);
    }

    const subject = buildOrcaHandoffTitle(
      kind,
      items.map((item) => item.relPath)
    );
    // A stale UI list must not be able to send: re-list right before sending.
    const { bots } = await listOrcaBots();
    await sendOrcaHandoff({ bots, botName: bot, subject, body: prompt });

    return json({ ok: true, bot, kind, count: items.length, title: subject });
  } catch (err) {
    if (err instanceof queueCore.RevisionQueueError) {
      return json(
        { error: err.code, message: err.message },
        err.code === 'not-found' ? 404 : 400
      );
    }
    if (err instanceof OrcaBridgeError) {
      return json({ error: err.code, message: err.message }, bridgeStatus(err.code));
    }
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: 'internal', message }, 500);
  }
}