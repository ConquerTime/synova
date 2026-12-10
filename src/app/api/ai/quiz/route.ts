import { createAiQuizPostHandler } from '@/lib/kb/ai-quiz-http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = createAiQuizPostHandler();
