import { createQueueStudyPromptHandler } from '@/lib/kb/revision-queue/http-handlers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createQueueStudyPromptHandler();

export const POST = handlers.POST;