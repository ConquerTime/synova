import { createAiSessionsCollectionHandlers } from '@/lib/kb/ai-session-http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createAiSessionsCollectionHandlers();

export const GET = handlers.GET;
export const PUT = handlers.PUT;
