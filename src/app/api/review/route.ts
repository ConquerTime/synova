import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getIndexManager } from '@/lib/kb/index-manager';
import { withKbWrite } from '@/lib/kb/runtime-switch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ReviewRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('rate'),
    docId: z.string().min(1),
    rating: z.enum(['again', 'hard', 'good', 'easy']),
    note: z.string().max(1000).optional(),
  }),
  z.object({
    action: z.literal('status'),
    docId: z.string().min(1),
    status: z.enum(['inbox', 'digesting', 'evergreen', 'stale']),
  }),
]);

async function handlePost(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = ReviewRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: '参数校验失败', issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const manager = getIndexManager();
  const docExists = manager.getDocContext(parsed.data.docId);
  if (!docExists) {
    return NextResponse.json({ error: `未找到文档: ${parsed.data.docId}` }, { status: 404 });
  }
  if (docExists.doc.kind === 'html') {
    return NextResponse.json(
      { error: 'HTML 原始资料为只读预览，不参与复习与状态管理' },
      { status: 400 }
    );
  }

  const outcome =
    parsed.data.action === 'rate'
      ? manager.reviewStore.rateDocument(
          parsed.data.docId,
          parsed.data.rating,
          parsed.data.note
        )
      : manager.reviewStore.setStatusOverride(parsed.data.docId, parsed.data.status);

  const corpus = manager.getCorpus();
  return NextResponse.json({
    ok: true,
    record: outcome.record,
    dueIds: corpus.dueIds,
    reviewState: corpus.reviewState,
  });
}

export async function POST(req: NextRequest) {
  return withKbWrite(() => handlePost(req));
}
