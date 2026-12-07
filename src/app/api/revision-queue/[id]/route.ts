import { createQueueItemHandlers } from '@/lib/kb/revision-queue/http-handlers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createQueueItemHandlers();

export const GET = handlers.GET;
export const PATCH = handlers.PATCH;