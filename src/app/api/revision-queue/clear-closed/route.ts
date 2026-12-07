import { createQueueClearHandler } from '@/lib/kb/revision-queue/http-handlers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createQueueClearHandler();

export const POST = handlers.POST;