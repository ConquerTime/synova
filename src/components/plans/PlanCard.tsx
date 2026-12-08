'use client';

import Link from 'next/link';
import { ArrowRight, Pin, PinOff, Sparkles } from 'lucide-react';
import { buildPlanDocHref } from '@/lib/kb/study-plan';
import { PLAN_STATUS_BADGES, PLAN_STATUS_LABELS, planPrimaryAction, type PlanWithProgress } from '@/lib/kb/plan-view';
import { PlanProgressBars } from './PlanProgressBars';

export function PlanCard({
  entry,
  selected,
  busy,
  onSelect,
  onTogglePin,
}: {
  entry: PlanWithProgress;
  selected: boolean;
  busy: boolean;
  onSelect: () => void;
  onTogglePin: (pinned: boolean) => void;
}) {
  const { plan, progress } = entry;
  const action = planPrimaryAction(progress);

  return (
    <article
      className={`rounded-xl border bg-[var(--bg-surface)] p-4 transition ${
        selected
          ? 'border-blue-300 ring-1 ring-blue-200'
          : 'border-[var(--line-hairline)] hover:border-slate-300'
      }`}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={onSelect}
          className="min-w-0 flex-1 text-left"
          aria-pressed={selected}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${PLAN_STATUS_BADGES[progress.status]}`}
            >
              {PLAN_STATUS_LABELS[progress.status]}
            </span>
            <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]">
              {plan.domain}
            </span>
            {plan.structureMode === 'fallback' ? (
              <span
                className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800"
                title="未找到 ## 学习阶段，按关联阅读路线顺序展示"
              >
                兼容模式
              </span>
            ) : null}
          </div>
          <h3 className="mt-1.5 truncate text-sm font-semibold text-[var(--ink-primary)]">
            {plan.title}
          </h3>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onTogglePin(!progress.pinned)}
          aria-pressed={progress.pinned}
          title={progress.pinned ? '取消置顶' : '置顶计划'}
          className={`shrink-0 rounded-md border p-1.5 transition disabled:opacity-50 ${
            progress.pinned
              ? 'border-blue-200 bg-blue-50 text-blue-700'
              : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
          }`}
        >
          {progress.pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className="mt-3">
        <PlanProgressBars progress={progress} compact />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {action.kind === 'review' ? (
          <Link
            href="/review"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            去复习
          </Link>
        ) : action.kind === 'continue' ? (
          <Link
            href={buildPlanDocHref(action.docId, plan.id)}
            title={`继续学习：${action.title}`}
            className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-blue-800"
          >
            <span className="min-w-0 truncate">继续学习：{action.title}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </Link>
        ) : (
          <button
            type="button"
            onClick={onSelect}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-1.5 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
          >
            查看计划详情
          </button>
        )}
        {action.kind !== 'detail' ? (
          <button
            type="button"
            onClick={onSelect}
            className="rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-1.5 text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
          >
            计划详情
          </button>
        ) : null}
      </div>
    </article>
  );
}