'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Link2Off,
  ListTodo,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { buildPlanDocHref, buildPlanDocSequence, findStageForDoc } from '@/lib/kb/study-plan';
import { docHref, LAYER_META, MASTERY_META } from '@/lib/kb/ui-meta';
import type { DocReviewRecord, PlanProgressSummary, StudyPlan } from '@/lib/kb/types';

export function DocPlanBar({
  plan,
  progress,
  docId,
  reviewRecord,
  busy,
  compact = false,
  onMarkLearned,
  onUndoLearned,
  onToggleCheckpoint,
}: {
  plan: StudyPlan;
  progress: PlanProgressSummary;
  docId: string;
  reviewRecord: DocReviewRecord | null;
  busy: boolean;
  compact?: boolean;
  onMarkLearned: () => void;
  onUndoLearned: () => void;
  onToggleCheckpoint: (key: string, done: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const sequence = buildPlanDocSequence(plan);
  const index = sequence.indexOf(docId);
  const position = index >= 0 ? index + 1 : 0;
  const prev = index > 0 ? sequence[index - 1] : null;
  const next = index >= 0 && index < sequence.length - 1 ? sequence[index + 1] : null;
  const stage = findStageForDoc(plan, docId);
  const docProgress = progress.docs[docId];
  const status = docProgress?.status ?? 'not_started';
  const learned = status === 'learned';
  const masteryMeta = MASTERY_META[docProgress?.mastery ?? 'untested'];
  const enrolledInReview = Boolean(
    reviewRecord?.enrolledAt || (reviewRecord?.reviewCount ?? 0) > 0
  );
  const checkpoints = stage
    ? stage.checkpoints.map((checkpoint) => ({
        ...checkpoint,
        done: progress.checkpoints.find((item) => item.key === checkpoint.key)?.done ?? false,
      }))
    : [];

  const navButton =
    'inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)]';

  return (
    <div
      className={`border-b border-[var(--line-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur ${
        compact ? 'sticky top-0 z-20' : ''
      }`}
    >
      <div
        className={`mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 ${
          compact ? 'px-4 py-2 pr-28' : 'px-6 py-2.5'
        }`}
      >
        <Link
          href="/plans"
          className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
          title="返回学习计划工作台"
        >
          <ListTodo className="h-3.5 w-3.5" />
          <span className="max-w-[12rem] truncate">{plan.title}</span>
        </Link>

        <span className="min-w-0 max-w-[16rem] truncate text-[11px] text-[var(--ink-secondary)]">
          {stage ? stage.title : '计划外文档'}
        </span>

        <span className="shrink-0 font-mono text-[11px] text-[var(--ink-secondary)]">
          第 {position > 0 ? position : '?'} / {sequence.length} 篇
        </span>

        <span
          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${masteryMeta.badgeClass}`}
        >
          {learned ? masteryMeta.label : status === 'in_progress' ? '学习中' : '未学完'}
        </span>

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
          title="本阶段上游资料与实践检查点"
        >
          阶段配套
          {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>

        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1.5">
          {learned ? (
            <>
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                已学完 · {enrolledInReview ? '已入复习' : '未入复习'}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={onUndoLearned}
                className="rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] disabled:opacity-50"
                title="撤销学完并继续学习"
              >
                撤销学完
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onMarkLearned}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              标记学完并加入复习
            </button>
          )}
          <Link
            href={`${buildPlanDocHref(docId, plan.id)}&mode=outline`}
            className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-100"
            title="进入大纲盲讲自测，保留当前计划上下文"
          >
            <Sparkles className="h-3.5 w-3.5" />
            立即盲讲自测
          </Link>
          <button
            type="button"
            onClick={() => prev && router.push(buildPlanDocHref(prev, plan.id))}
            disabled={!prev}
            className={`${navButton} disabled:cursor-not-allowed disabled:opacity-40`}
            title="上一篇（保留计划上下文）"
          >
            <ChevronLeft className="h-3 w-3" />
            上一篇
          </button>
          <button
            type="button"
            onClick={() => next && router.push(buildPlanDocHref(next, plan.id))}
            disabled={!next}
            className={`${navButton} disabled:cursor-not-allowed disabled:opacity-40`}
            title="下一篇（保留计划上下文）"
          >
            下一篇
            <ChevronRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {open ? (
        <div className={`mx-auto max-w-7xl border-t border-[var(--line-hairline)] py-2 ${compact ? 'px-4' : 'px-6'}`}>
          {!stage ? (
            <p className="text-[11px] text-[var(--ink-secondary)]">当前文档不在本计划的分阶段路线中。</p>
          ) : (
            <div className="space-y-2">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--ink-secondary)]">
                  本阶段上游参考资料
                </div>
                {stage.upstream.length === 0 ? (
                  <p className="text-[11px] text-slate-400">本阶段没有显式上游资料。</p>
                ) : (
                  <ul className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1">
                    {stage.upstream.map((link, index) => {
                      const layerMeta = link.layer
                        ? LAYER_META[link.layer as keyof typeof LAYER_META]
                        : null;
                      return (
                        <li key={`${link.rawTarget}:${index}`} className="flex items-center gap-1 text-[11px]">
                          {link.docId && !link.broken ? (
                            <Link href={docHref(link.docId)} className="text-blue-700 hover:underline">
                              {link.label}
                            </Link>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700">
                              <Link2Off className="h-3 w-3" />
                              {link.label}
                            </span>
                          )}
                          {layerMeta ? (
                            <span className={`rounded border px-1 py-0.5 text-[9px] ${layerMeta.badgeClass}`}>
                              {layerMeta.shortLabel}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--ink-secondary)]">
                  本阶段实践 / 验收项
                </div>
                {checkpoints.length === 0 ? (
                  <p className="text-[11px] text-slate-400">本阶段没有实践检查点。</p>
                ) : (
                  <ul className="mt-0.5 space-y-1">
                    {checkpoints.map((checkpoint) => (
                      <li key={checkpoint.key}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onToggleCheckpoint(checkpoint.key, !checkpoint.done)}
                          className="flex w-full items-start gap-1.5 rounded px-1 py-0.5 text-left text-[11px] hover:bg-[var(--bg-tint)] disabled:opacity-50"
                        >
                          {checkpoint.done ? (
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300" />
                          )}
                          <span
                            className={
                              checkpoint.done
                                ? 'text-[var(--ink-secondary)] line-through'
                                : 'text-[var(--ink-primary)]'
                            }
                          >
                            {checkpoint.label}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}