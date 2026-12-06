import { Suspense } from 'react';
import { InterviewStudioShell } from '@/components/interview/InterviewStudioShell';

export default function InterviewPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-sm text-[var(--ink-secondary)]">
          正在加载面试排练台…
        </div>
      }
    >
      <InterviewStudioShell />
    </Suspense>
  );
}
