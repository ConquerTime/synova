import { createQueueCollectionHandlers } from '@/lib/kb/revision-queue/http-handlers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createQueueCollectionHandlers();

export const GET = handlers.GET;
export const POST = handlers.POST;