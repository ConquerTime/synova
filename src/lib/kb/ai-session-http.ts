import { z } from 'zod';
import {
  collectQuizDedupMemory,
  isSafeAiSessionId,
  resolveDefaultRecallTab,
} from './ai-session-state';
import { AiSessionStore, AiSessionValidationError } from './ai-session-store';
import { getIndexManager, type KbIndexManager } from './index-manager';
import { withKbWrite } from './runtime-switch';
import { isSameOriginRequest } from './same-origin';

export interface AiSessionHttpDeps {
  getIndexManager?: () => KbIndexManager;
}

const ChatMessageInputSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  partial: z.boolean().optional(),
});

const PutAiSessionSchema = z.object({
  docId: z.string().min(1),
  mode: z.enum(['feynman', 'interviewer']),
  sessionId: z.string().optional(),
  focusWeakSpotKeys: z.array(z.string().min(1)).max(20).optional(),
  messages: z.array(ChatMessageInputSchema),
});

function jsonNoStore(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function createAiSessionsCollectionHandlers(deps: AiSessionHttpDeps = {}) {
  const resolveManager = deps.getIndexManager ?? getIndexManager;

  async function GET(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const docId = url.searchParams.get('docId')?.trim() ?? '';
    if (!docId) {
      return jsonNoStore({ error: '缺少有效 docId' }, 400);
    }

    const manager = resolveManager();
    const docContext = manager.getDocContext(docId);
    if (!docContext) {
      return jsonNoStore({ error: `未找到文档: ${docId}` }, 404);
    }
    if (docContext.doc.kind === 'html') {
      return jsonNoStore({ error: 'HTML 原始资料不参与 AI 抽测' }, 400);
    }

    const store = new AiSessionStore(manager.kbRoot);
    const sessions = store.listForDoc(docId);
    const defaultMode = resolveDefaultRecallTab(sessions);
    const quizDedupCount = collectQuizDedupMemory(sessions.quiz).length;

    return jsonNoStore({
      ok: true,
      docId,
      defaultMode,
      quizDedupCount,
      sessions,
    });
  }

  async function PUT(req: Request): Promise<Response> {
    if (!isSameOriginRequest(req)) {
      return jsonNoStore({ error: '仅允许同源请求保存会话' }, 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonNoStore({ error: '无效的 JSON 请求体' }, 400);
    }

    const parsed = PutAiSessionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonNoStore(
        { error: '请求参数格式不正确', issues: parsed.error.issues },
        400
      );
    }

    if (
      parsed.data.sessionId !== undefined &&
      !isSafeAiSessionId(parsed.data.sessionId)
    ) {
      return jsonNoStore({ error: '会话 ID 非法' }, 400);
    }

    const result = await withKbWrite(() => {
      const manager = resolveManager();
      const docContext = manager.getDocContext(parsed.data.docId);
      if (!docContext) {
        return jsonNoStore({ error: `未找到文档: ${parsed.data.docId}` }, 404);
      }
      if (docContext.doc.kind === 'html') {
        return jsonNoStore({ error: 'HTML 原始资料不参与 AI 抽测' }, 400);
      }

      const store = new AiSessionStore(manager.kbRoot);
      try {
        const session = store.saveChatSession({
          docId: parsed.data.docId,
          mode: parsed.data.mode,
          sessionId: parsed.data.sessionId,
          focusWeakSpotKeys: parsed.data.focusWeakSpotKeys,
          messages: parsed.data.messages,
        });
        return jsonNoStore({ ok: true, session }, 200);
      } catch (err) {
        if (err instanceof AiSessionValidationError) {
          return jsonNoStore({ error: err.message, code: err.code }, 400);
        }
        return jsonNoStore(
          { error: err instanceof Error ? err.message : '保存会话失败' },
          500
        );
      }
    });

    return result;
  }

  return { GET, PUT };
}

export function createAiSessionItemHandlers(deps: AiSessionHttpDeps = {}) {
  const resolveManager = deps.getIndexManager ?? getIndexManager;

  async function DELETE(
    req: Request,
    context: { params: Promise<{ id: string }> }
  ): Promise<Response> {
    if (!isSameOriginRequest(req)) {
      return jsonNoStore({ error: '仅允许同源请求删除会话' }, 403);
    }

    const { id } = await context.params;
    const rawId = typeof id === 'string' ? id : '';

    const result = await withKbWrite(() => {
      const manager = resolveManager();
      const store = new AiSessionStore(manager.kbRoot);
      const outcome = store.deleteSession(rawId);
      if (!outcome.deleted) {
        return jsonNoStore({ error: '会话不存在或路径无效' }, 404);
      }
      return jsonNoStore({ ok: true, deletedId: rawId }, 200);
    });

    return result;
  }

  return { DELETE };
}
