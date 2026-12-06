import { createStudioCorpusGetHandler } from '@/lib/studio/http-handlers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = createStudioCorpusGetHandler();
