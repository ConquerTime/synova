import { createQueuePromptHandler } from '@/lib/kb/revision-queue/http-handlers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createQueuePromptHandler();

export const POST = handlers.POST;