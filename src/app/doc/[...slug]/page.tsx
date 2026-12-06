import { Suspense } from 'react';
import { DocReaderView } from '@/components/DocReaderView';

export const dynamic = 'force-dynamic';

export default async function DocPage({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  const docId = slug.map((s) => decodeURIComponent(s)).join('/').replace(/\.md$/i, '');

  return (
    <Suspense
      fallback={
        <div className="p-8 text-sm text-[var(--ink-secondary)]">
          正在加载文档…
        </div>
      }
    >
      <DocReaderView docId={docId} />
    </Suspense>
  );
}
