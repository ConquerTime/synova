'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ClipboardList, ListChecks, Loader2, Quote, Send } from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { buildInterviewDebriefBridgeAction } from '@/lib/kb/interview-bridge';
import type { DebriefOutcome, InterviewDebrief } from '@/lib/interview/types';
import { normalizeDebriefList } from '@/lib/interview/view-normalizers';
import { InterviewMarkdown } from './InterviewMarkdown';

const OUTCOME_META: Record<DebriefOutcome, { label: string; className: string }> = {
  pass: { label: '通过', className: 'bg-[#E7F6EC] text-[#136C3E] border-[#B7E4C7]' },
  reject: { label: '未通过', className: 'bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]' },
  pending: { label: '待结果', className: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]' },
  unknown: {
    label: '未标注',
    className: 'bg-[var(--bg-canvas)] text-[var(--ink-secondary)] border-[var(--line-hairline)]',
  },
};

export function InterviewDebriefsView({ debriefs }: { debriefs: InterviewDebrief[] }) {
  const { corpus, revisionQueue, createRevisionItem, openQueueDrawer } = useKb();
  const safeDebriefs = normalizeDebriefList(debriefs);
  const [expandedId, setExpandedId] = useState<string | null>(safeDebriefs[0]?.id ?? null);
  const [bridgeBusyId, setBridgeBusyId] = useState<string | null>(null);
  const [bridgeNotice, setBridgeNotice] = useState<Record<string, string>>({});

  const docsById = useMemo(
    () => new Map((corpus?.docs ?? []).map((doc) => [doc.id, doc])),
    [corpus]
  );
  const activeItems = revisionQueue?.items ?? [];

  const runBridge = async (debrief: InterviewDebrief) => {
    const action = buildInterviewDebriefBridgeAction(debrief, docsById);
    if (!action) return;
    setBridgeBusyId(debrief.id);
    try {
      const created = await createRevisionItem(action.queueInput);
      setBridgeNotice((prev) => ({
        ...prev,
        [debrief.id]: created.deduped
          ? '该场复盘短板已在伴学队列中'
          : '已把本场短板送入伴学待补队列（面试复盘）',
      }));
    } catch (err) {
      setBridgeNotice((prev) => ({
        ...prev,
        [debrief.id]: err instanceof Error ? err.message : '送入伴学队列失败',
      }));
    } finally {
      setBridgeBusyId(null);
    }
  };

  if (safeDebriefs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] p-8 text-center">
        <ClipboardList className="mx-auto h-6 w-6 text-[var(--ink-secondary)]" />
        <h2 className="mt-2 text-sm font-bold text-[var(--ink-primary)]">暂无真实面试复盘</h2>
        <p className="mx-auto mt-1 max-w-xl text-xs leading-relaxed text-[var(--ink-secondary)]">
          在私有 KB 的 <code className="font-mono">self/interviews/</code>{' '}
          中记录真实面试复盘后，这里会按日期倒序只读展示公司、轮次、结果、面试官表露的优先级与正文。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <h2 className="text-base font-bold text-[var(--ink-primary)]">真实面试复盘</h2>
        <p className="text-xs text-[var(--ink-secondary)]">
          只读解析 <code className="font-mono">self/interviews/*.md</code> · 按日期倒序 ·{' '}
          {safeDebriefs.length} 场
        </p>
      </div>

      {safeDebriefs.map((debrief) => {
        const expanded = expandedId === debrief.id;
        const outcome = OUTCOME_META[debrief.outcome];
        const bridgeAction = buildInterviewDebriefBridgeAction(debrief, docsById);
        const activeItem = bridgeAction
          ? activeItems.find(
              (item) =>
                item.dedupeKey === bridgeAction.queueInput.dedupeKey &&
                (item.status === 'open' || item.status === 'needs-info' || item.status === 'applied')
            )
          : null;
        const notice = bridgeNotice[debrief.id];
        return (
          <article
            key={debrief.id}
            className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]"
          >
            <button
              type="button"
              onClick={() => setExpandedId(expanded ? null : debrief.id)}
              className="flex w-full items-start gap-3 p-4 text-left"
            >
              <span className="mt-0.5 text-[var(--ink-secondary)]">
                {expanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs tabular-nums text-[var(--ink-secondary)]">
                    {debrief.date || '日期未标注'}
                  </span>
                  <span className="text-sm font-bold text-[var(--ink-primary)]">
                    {debrief.company || '未标注公司'}
                  </span>
                  {debrief.round && (
                    <span className="rounded bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]">
                      {debrief.round}
                    </span>
                  )}
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${outcome.className}`}
                  >
                    {outcome.label}
                  </span>
                </span>
                {(debrief.role || debrief.interviewerRole) && (
                  <span className="mt-1 block text-[11px] text-[var(--ink-secondary)]">
                    {[debrief.role, debrief.interviewerRole && `面试官：${debrief.interviewerRole}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </span>
            </button>

            {expanded && (
              <div className="space-y-3 border-t border-[var(--line-hairline)] px-4 py-4">
                {debrief.statedPriorities.length > 0 && (
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FEF3C7]/60 p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#92400E]">
                      <Quote className="h-3.5 w-3.5" />
                      <span>面试官表露的优先级</span>
                    </div>
                    <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-[#78350F]">
                      {debrief.statedPriorities.map((priority, idx) => (
                        <li key={`${debrief.id}-priority-${idx}`}>
                          {priority.speaker && (
                            <span className="mr-1 font-semibold">{priority.speaker}：</span>
                          )}
                          {priority.quote}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {debrief.bodyMarkdown ? (
                  <InterviewMarkdown content={debrief.bodyMarkdown} />
                ) : (
                  <p className="text-xs text-[var(--ink-secondary)]">复盘正文为空。</p>
                )}

                {bridgeAction ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-violet-200 bg-violet-50/70 p-2.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-900">
                      <ListChecks className="h-3.5 w-3.5" />
                      把本场短板送回学习闭环
                    </span>
                    {activeItem ? (
                      <button
                        type="button"
                        onClick={() => openQueueDrawer({ relPath: bridgeAction.relPath })}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                      >
                        已入伴学队列（点击查看）
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={bridgeBusyId === debrief.id}
                        onClick={() => void runBridge(debrief)}
                        className="inline-flex items-center gap-1 rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-violet-700 disabled:opacity-50"
                      >
                        {bridgeBusyId === debrief.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Send className="h-3 w-3" />
                        )}
                        送入伴学待补队列
                      </button>
                    )}
                    <span className="text-[10px] text-violet-800">
                      来源渠道：面试复盘 · 按 dedupeKey 幂等不重复生成
                    </span>
                    {notice ? <span className="text-[10px] text-violet-900">{notice}</span> : null}
                  </div>
                ) : null}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}