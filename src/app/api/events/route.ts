import { NextRequest } from 'next/server';
import { getIndexManager } from '@/lib/kb/index-manager';
import { subscribeKbRuntime } from '@/lib/kb/runtime-switch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const manager = getIndexManager();
  const encoder = new TextEncoder();

  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
          cleanup?.();
        }
      };

      safeEnqueue('retry: 3000\n');
      safeEnqueue(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);

      const unsubscribe = manager.subscribe((evt) => {
        safeEnqueue(`data: ${JSON.stringify(evt)}\n\n`);
      });
      const unsubscribeQueue = manager.subscribeQueue((evt) => {
        safeEnqueue(`data: ${JSON.stringify(evt)}\n\n`);
      });
      const unsubscribeLearning = manager.subscribeLearning((evt) => {
        safeEnqueue(`data: ${JSON.stringify(evt)}\n\n`);
      });
      const unsubscribeRuntime = subscribeKbRuntime(() => {
        safeEnqueue(`data: ${JSON.stringify({ type: 'kb-switched', ts: Date.now() })}\n\n`);
      });

      const timer = setInterval(() => {
        safeEnqueue(': keepalive\n\n');
      }, 25000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        unsubscribe();
        unsubscribeQueue();
        unsubscribeLearning();
        unsubscribeRuntime();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      req.signal.addEventListener('abort', () => {
        cleanup?.();
      });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
