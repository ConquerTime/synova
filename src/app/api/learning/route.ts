import { createLearningHandlers } from '@/lib/kb/learning-service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createLearningHandlers();

export const GET = handlers.GET;