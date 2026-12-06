import { createStudioPackPostHandler } from '@/lib/studio/http-handlers';

import { withKbWrite } from '@/lib/kb/runtime-switch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handler = createStudioPackPostHandler();

export async function POST(req: Request) {
  return withKbWrite(() => handler(req));
}
