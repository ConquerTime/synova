import { Suspense } from 'react';
import { StudioShell } from '@/components/studio/StudioShell';

export default function StudioPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-sm text-[var(--ink-secondary)]">
          正在加载创作中台…
        </div>
      }
    >
      <StudioShell />
    </Suspense>
  );
}
