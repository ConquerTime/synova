import { createStudioHandoffPostHandler } from '@/lib/studio/http-handlers';

import { withKbWrite } from '@/lib/kb/runtime-switch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handler = createStudioHandoffPostHandler();

export async function POST(req: Request) {
  return withKbWrite(() => handler(req));
}
