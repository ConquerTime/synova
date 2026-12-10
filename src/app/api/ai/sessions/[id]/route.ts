import { createAiSessionItemHandlers } from '@/lib/kb/ai-session-http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createAiSessionItemHandlers();

export const DELETE = handlers.DELETE;
