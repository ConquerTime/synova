import { NextResponse } from 'next/server';
import { getIndexManager, type KbIndexManager } from '../index-manager';
import {
  buildHandoffPrompt,
  buildStudyContextForItems,
  clearClosedQueueItems,
  createQueueItem,
  getQueueItem,
  listQueue,
  queueCore,
  readQueue,
  transitionQueueItem,
} from './service';
import type {
  RevisionCreateInput,
  RevisionStatus,
  RevisionTransitionInput,
} from './types';

export interface QueueHandlerDeps {
  getIndexManager?: () => KbIndexManager;
}

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function managerFrom(deps?: QueueHandlerDeps): KbIndexManager {
  return (deps?.getIndexManager ?? getIndexManager)();
}

function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

function errorStatus(code: string): number {
  switch (code) {
    case 'invalid-input':
    case 'invalid-path':
    case 'invalid-target':
    case 'invalid-anchor':
    case 'invalid-channel':
    case 'invalid-intent':
    case 'invalid-action':
    case 'invalid-file':
    case 'note-required':
    case 'missing-payload':
      return 400;
    case 'not-found':
      return 404;
    case 'invalid-transition':
      return 409;
    default:
      return 500;
  }
}

function errorResponse(err: unknown): NextResponse {
  if (err instanceof queueCore.RevisionQueueError) {
    return json({ error: err.code, message: err.message }, errorStatus(err.code));
  }
  const message = err instanceof Error ? err.message : String(err);
  return json({ error: 'internal', message }, 500);
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new queueCore.RevisionQueueError('invalid-input', '无效的 JSON 请求体');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new queueCore.RevisionQueueError('invalid-input', '请求体必须是 JSON 对象');
  }
  return body as Record<string, unknown>;
}

export function createQueueCollectionHandlers(deps?: QueueHandlerDeps) {
  async function GET(req: Request): Promise<Response> {
    try {
      const manager = managerFrom(deps);
      const url = new URL(req.url);
      const includeClosed = url.searchParams.get('includeClosed') !== '0';
      const result = listQueue(manager.kbRoot, {
        status: url.searchParams.get('status') ?? undefined,
        relPath: url.searchParams.get('path') ?? undefined,
        kind: url.searchParams.get('kind') ?? undefined,
        planId: url.searchParams.get('plan') ?? undefined,
        includeClosed,
      });
      return json({
        ok: true,
        items: result.items,
        counts: result.counts,
        updatedAt: result.queue.updatedAt,
        recovered: result.recovered,
      });
    } catch (err) {
      return errorResponse(err);
    }
  }

  async function POST(req: Request): Promise<Response> {
    try {
      const manager = managerFrom(deps);
      const body = await readJson(req);
      const result = await createQueueItem(
        manager.kbRoot,
        body as unknown as RevisionCreateInput
      );
      return json(
        {
          ok: true,
          item: result.item,
          deduped: result.deduped,
          counts: result.counts,
          updatedAt: result.updatedAt,
        },
        result.deduped ? 200 : 201
      );
    } catch (err) {
      return errorResponse(err);
    }
  }

  return { GET, POST };
}

export function createQueueItemHandlers(deps?: QueueHandlerDeps) {
  async function GET(
    _req: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    try {
      const manager = managerFrom(deps);
      const { id } = await context.params;
      const item = getQueueItem(manager.kbRoot, id);
      if (!item) return json({ error: 'not-found', message: `未找到修订项：${id}` }, 404);
      return json({ ok: true, item });
    } catch (err) {
      return errorResponse(err);
    }
  }

  async function PATCH(
    req: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    try {
      const manager = managerFrom(deps);
      const { id } = await context.params;
      const body = await readJson(req);
      if (typeof body.action !== 'string' || !body.action.trim()) {
        throw new queueCore.RevisionQueueError('invalid-action', '缺少状态操作 action');
      }
      const result = await transitionQueueItem(
        manager.kbRoot,
        id,
        body as unknown as RevisionTransitionInput
      );
      return json({
        ok: true,
        item: result.item,
        counts: result.counts,
        updatedAt: result.updatedAt,
      });
    } catch (err) {
      return errorResponse(err);
    }
  }

  return { GET, PATCH };
}

export function createQueuePromptHandler(deps?: QueueHandlerDeps) {
  async function POST(req: Request): Promise<Response> {
    try {
      const manager = managerFrom(deps);
      const body: Record<string, unknown> = await readJson(req).catch(
        () => ({}) as Record<string, unknown>
      );
      const ids = Array.isArray(body.ids)
        ? body.ids.map((id: unknown) => String(id)).filter(Boolean)
        : undefined;
      const status =
        typeof body.status === 'string' && body.status.trim()
          ? (body.status.trim() as RevisionStatus | 'active')
          : undefined;
      const result = buildHandoffPrompt(manager.kbRoot, { ids, status });
      return json({ ok: true, ...result });
    } catch (err) {
      return errorResponse(err);
    }
  }

  return { POST };
}

export function createQueueClearHandler(deps?: QueueHandlerDeps) {
  async function POST(_req?: Request): Promise<Response> {
    try {
      const manager = managerFrom(deps);
      const result = await clearClosedQueueItems(manager.kbRoot);
      return json({ ok: true, ...result });
    } catch (err) {
      return errorResponse(err);
    }
  }

  return { POST };
}

/**
 * Structured study-context package for one item (`ids`) or the current filter
 * (`kind` / `plan` / `status`). Mirrors the CLI's `synova study brief` vocabulary
 * so the copied handoff can be pasted straight into an external tutoring agent.
 */
export function createQueueStudyPromptHandler(deps?: QueueHandlerDeps) {
  async function POST(req: Request): Promise<Response> {
    try {
      const manager = managerFrom(deps);
      const body: Record<string, unknown> = await readJson(req).catch(
        () => ({}) as Record<string, unknown>
      );
      const loaded = readQueue(manager.kbRoot);
      const ids = Array.isArray(body.ids)
        ? body.ids.map((id) => String(id)).filter(Boolean)
        : [];
      let items;
      if (ids.length > 0) {
        const byId = new Map(loaded.queue.items.map((item) => [item.id, item]));
        items = ids.map((id) => {
          const item = byId.get(id);
          if (!item) throw new queueCore.RevisionQueueError('not-found', `未找到修订项：${id}`);
          return item;
        });
      } else {
        items = queueCore.filterRevisionItems(loaded.queue.items, {
          status:
            typeof body.status === 'string' && body.status.trim()
              ? body.status.trim()
              : 'open,needs-info,applied',
          kind:
            typeof body.kind === 'string' && body.kind.trim()
              ? body.kind.trim()
              : 'question,note',
          planId:
            typeof body.planId === 'string' && body.planId.trim()
              ? body.planId.trim()
              : undefined,
        });
      }

      const corpus = manager.getCorpus();
      const docTitles = new Map(corpus.docs.map((doc) => [doc.id, doc.title]));
      const result = buildStudyContextForItems(items, corpus.plans, docTitles);
      return json({ ok: true, ...result });
    } catch (err) {
      return errorResponse(err);
    }
  }

  return { POST };
}