'use client';

import type { PlanProgressSummary } from '@/lib/kb/types';

const REVIEW_SEGMENTS: Array<{ key: 'strong' | 'partial' | 'gap' | 'enrolledPending'; color: string; label: string }> = [
  { key: 'strong', color: 'bg-emerald-500', label: '稳固' },
  { key: 'partial', color: 'bg-amber-400', label: '半熟' },
  { key: 'gap', color: 'bg-red-500', label: '缺口' },
  { key: 'enrolledPending', color: 'bg-slate-300', label: '待首测' },
];

function ratioWidth(value: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.round((value / total) * 100)}%`;
}

export function PlanProgressBars({
  progress,
  compact = false,
}: {
  progress: PlanProgressSummary;
  compact?: boolean;
}) {
  const { learning, review } = progress;
  const reviewTotal = Math.max(review.learnedTotal, 1);
  const currentStageLabel = learning.currentStage?.title ?? (learning.allLearned ? '已全部学完' : '—');

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-[var(--ink-primary)]">
            学习进度 · 已学 {learning.learned}/{learning.total} 篇 · 实践{' '}
            {learning.checkpointsDone}/{learning.checkpointsTotal} 项
          </span>
          <span className="text-[var(--ink-secondary)]">{Math.round(learning.ratio * 100)}%</span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-blue-500 transition-[width]"
            style={{ width: `${Math.round(learning.ratio * 100)}%` }}
          />
        </div>
        <div className="mt-1 truncate text-[10px] text-[var(--ink-secondary)]">
          当前阶段：{currentStageLabel}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-[var(--ink-primary)]">复习稳固度（仅计已学）</span>
          <span className="text-[var(--ink-secondary)]">{review.learnedTotal} 篇已学</span>
        </div>
        <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-slate-100">
          {REVIEW_SEGMENTS.map((segment) => {
            const value = review[segment.key];
            if (value <= 0) return null;
            return (
              <div
                key={segment.key}
                className={`h-full ${segment.color}`}
                style={{ width: ratioWidth(value, reviewTotal) }}
                title={`${segment.label} ${value} 篇`}
              />
            );
          })}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--ink-secondary)]">
          {REVIEW_SEGMENTS.map((segment) => (
            <span key={segment.key} className="inline-flex items-center gap-1">
              <span className={`h-1.5 w-1.5 rounded-full ${segment.color}`} />
              {segment.label} {review[segment.key]}
            </span>
          ))}
          <span className="ml-auto inline-flex items-center gap-2">
            <span className={review.dueCount > 0 ? 'font-medium text-amber-700' : ''}>
              到期 {review.dueCount} 篇
            </span>
            <span className={review.weakCount > 0 ? 'font-medium text-red-700' : ''}>
              卡壳 {review.weakCount} 处
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}