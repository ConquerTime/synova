'use client';

import Link from 'next/link';
import {
  BookOpen,
  CheckSquare2,
  ExternalLink,
  FlaskConical,
  Link2Off,
  Pin,
  PinOff,
  Sparkles,
  Square,
} from 'lucide-react';
import { buildPlanDocHref } from '@/lib/kb/study-plan';
import {
  PLAN_STATUS_BADGES,
  PLAN_STATUS_LABELS,
  resolvePlanLinkedDocId,
  type PlanWithProgress,
} from '@/lib/kb/plan-view';
import type { SprintLink } from '@/lib/kb/interview-bridge';
import { docHref, LAYER_META, MASTERY_META } from '@/lib/kb/ui-meta';
import type { DocLearningStatus, KbDocSummary } from '@/lib/kb/types';
import { PlanProgressBars } from './PlanProgressBars';

const LEARNING_BADGE: Record<DocLearningStatus, string> = {
  not_started: 'border-slate-200 bg-slate-50 text-slate-600',
  in_progress: 'border-blue-200 bg-blue-50 text-blue-800',
  learned: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  archived: 'border-slate-200 bg-slate-50 text-slate-500',
};

const LEARNING_LABEL: Record<DocLearningStatus, string> = {
  not_started: '未开始',
  in_progress: '学习中',
  learned: '已学完',
  archived: '已归档',
};

export function PlanDetailPanel({
  entry,
  docsById,
  sprintLinks = [],
  busy,
  onToggleCheckpoint,
  onTogglePin,
}: {
  entry: PlanWithProgress | null;
  docsById: Map<string, KbDocSummary>;
  sprintLinks?: SprintLink[];
  busy: boolean;
  onToggleCheckpoint: (key: string, done: boolean) => void;
  onTogglePin: (pinned: boolean) => void;
}) {
  if (!entry) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] p-8 text-center text-xs text-[var(--ink-secondary)]">
        选择左侧任一学习计划查看分阶段路线图。
      </div>
    );
  }

  const { plan, progress } = entry;
  const journalDocId = resolvePlanLinkedDocId(plan, plan.journal);
  const journalExists = journalDocId ? docsById.has(journalDocId) : false;

  return (
    <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
      <header className="border-b border-[var(--line-hairline)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${PLAN_STATUS_BADGES[progress.status]}`}
          >
            {PLAN_STATUS_LABELS[progress.status]}
          </span>
          <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]">
            {plan.domain}
          </span>
          <span className="font-mono text-[10px] text-[var(--ink-secondary)]">{plan.relPath}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => onTogglePin(!progress.pinned)}
            className={`ml-auto inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition disabled:opacity-50 ${
              progress.pinned
                ? 'border-blue-200 bg-blue-50 text-blue-700'
                : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
            }`}
          >
            {progress.pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
            {progress.pinned ? '已置顶' : '置顶'}
          </button>
        </div>
        <h2 className="mt-1.5 text-base font-semibold text-[var(--ink-primary)]">{plan.title}</h2>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Link
            href={docHref(plan.id)}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
          >
            <BookOpen className="h-3 w-3" />
            打开计划原文档
            <ExternalLink className="h-3 w-3 text-[var(--ink-secondary)]" />
          </Link>
          {plan.journal ? (
            journalExists ? (
              <Link
                href={docHref(journalDocId!)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              >
                <ExternalLink className="h-3 w-3 text-emerald-600" />
                学习日志
              </Link>
            ) : (
              <span
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-800"
                title={`日志尚未进入索引：${plan.journal}`}
              >
                学习日志（未索引）
              </span>
            )
          ) : null}
          {plan.labRef ? (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-1 font-mono text-[11px] text-[var(--ink-secondary)]"
              title="仓外实验仓逻辑名"
            >
              <FlaskConical className="h-3 w-3" />
              {plan.labRef}
            </span>
          ) : null}
        </div>

        {sprintLinks.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-medium text-violet-800">关联面试冲刺：</span>
            {sprintLinks.map((sprint) => (
              <Link
                key={sprint.id}
                href={docHref(sprint.id)}
                className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-800 hover:bg-violet-100"
                title={`关联 ${sprint.matchedDocCount ?? 0} 篇计划核心文档`}
              >
                <Sparkles className="h-3 w-3" />
                {sprint.title}
              </Link>
            ))}
          </div>
        ) : null}

        {plan.structureMode === 'fallback' ? (
          <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
            兼容模式：该计划没有显式 <code>## 学习阶段</code>，按关联地图的阅读路线（或
            related 中的 wiki/self 链接）展示单阶段清单。
          </div>
        ) : null}

        <div className="mt-3">
          <PlanProgressBars progress={progress} />
        </div>
      </header>

      <div className="px-4 py-3">
        {plan.stages.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--line-hairline)] px-3 py-3 text-[11px] text-[var(--ink-secondary)]">
            该计划暂无可解析的学习阶段。请在计划文档中补充 <code>## 学习阶段</code> 与核心文档链接。
          </p>
        ) : (
          <ol className="space-y-4">
            {plan.stages.map((stage) => {
              const current = progress.learning.currentStage?.index === stage.index;
              return (
                <li key={`${stage.index}:${stage.title}`}>
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-[10px] text-[var(--ink-secondary)]">
                      {stage.index}
                    </span>
                    <h3 className="text-xs font-semibold text-[var(--ink-primary)]">{stage.title}</h3>
                    {current ? (
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                        当前阶段
                      </span>
                    ) : null}
                  </div>

                  {stage.upstream.length > 0 ? (
                    <div className="mt-1.5 pl-6">
                      <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--ink-secondary)]">
                        上游资料
                      </div>
                      <ul className="mt-0.5 space-y-0.5">
                        {stage.upstream.map((link, index) => {
                          const exists = link.docId ? docsById.has(link.docId) : false;
                          const layerMeta = link.layer
                            ? LAYER_META[link.layer as keyof typeof LAYER_META]
                            : null;
                          return (
                            <li
                              key={`${link.rawTarget}:${index}`}
                              className="flex items-center gap-1.5 text-[11px]"
                            >
                              {exists && link.docId ? (
                                <Link
                                  href={docHref(link.docId)}
                                  className="truncate text-blue-700 hover:underline"
                                >
                                  {link.label}
                                </Link>
                              ) : (
                                <span className="inline-flex items-center gap-1 truncate text-amber-700">
                                  <Link2Off className="h-3 w-3" />
                                  {link.label}
                                </span>
                              )}
                              {layerMeta ? (
                                <span
                                  className={`shrink-0 rounded border px-1 py-0.5 text-[9px] ${layerMeta.badgeClass}`}
                                >
                                  {layerMeta.shortLabel}
                                </span>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  <div className="mt-2 pl-6">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--ink-secondary)]">
                      核心学习项
                    </div>
                    {stage.coreDocs.length === 0 ? (
                      <p className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                        暂无核心文档链接。
                      </p>
                    ) : (
                      <ul className="mt-0.5 space-y-1">
                        {stage.coreDocs.map((doc, index) => {
                          const docProgress = doc.docId ? progress.docs[doc.docId] : undefined;
                          if (!doc.docId || doc.broken) {
                            return (
                              <li
                                key={`broken:${doc.rawTarget}:${index}`}
                                className="flex items-center gap-1.5 text-[11px] text-amber-700"
                              >
                                <span className="w-4 text-right font-mono text-[10px]">—</span>
                                <Link2Off className="h-3 w-3 shrink-0" />
                                <span className="truncate">{doc.label}</span>
                                <span className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1 py-0.5 text-[9px]">
                                  断链
                                </span>
                              </li>
                            );
                          }
                          const status = docProgress?.status ?? 'not_started';
                          const mastery = docProgress?.mastery ?? 'untested';
                          const masteryMeta = MASTERY_META[mastery];
                          return (
                            <li key={`${doc.docId}:${index}`} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="w-4 shrink-0 text-right font-mono text-[10px] text-[var(--ink-secondary)]">
                                {doc.orderNumber ?? '—'}
                              </span>
                              <Link
                                href={buildPlanDocHref(doc.docId, plan.id)}
                                className="min-w-0 max-w-[16rem] truncate text-[var(--ink-primary)] hover:text-blue-700 hover:underline"
                                title={doc.relPath}
                              >
                                {doc.label}
                              </Link>
                              <span
                                className={`shrink-0 rounded border px-1 py-0.5 text-[9px] ${LEARNING_BADGE[status]}`}
                              >
                                {LEARNING_LABEL[status]}
                              </span>
                              {status === 'learned' ? (
                                <span
                                  className={`shrink-0 rounded border px-1 py-0.5 text-[9px] ${masteryMeta.badgeClass}`}
                                >
                                  {masteryMeta.label}
                                </span>
                              ) : null}
                              {docProgress?.due ? (
                                <span className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1 py-0.5 text-[9px] text-amber-800">
                                  到期
                                </span>
                              ) : null}
                              {docProgress && docProgress.weakCount > 0 ? (
                                <span className="shrink-0 rounded border border-red-200 bg-red-50 px-1 py-0.5 text-[9px] text-red-700">
                                  卡壳 {docProgress.weakCount}
                                </span>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {stage.checkpoints.length > 0 ? (
                    <div className="mt-2 pl-6">
                      <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--ink-secondary)]">
                        实践 / 验收检查点
                      </div>
                      <ul className="mt-0.5 space-y-1">
                        {stage.checkpoints.map((checkpoint) => {
                          const done =
                            progress.checkpoints.find((item) => item.key === checkpoint.key)?.done ??
                            false;
                          return (
                            <li key={checkpoint.key}>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onToggleCheckpoint(checkpoint.key, !done)}
                                className="flex w-full items-start gap-1.5 rounded px-1 py-0.5 text-left text-[11px] transition hover:bg-[var(--bg-tint)] disabled:opacity-50"
                              >
                                {done ? (
                                  <CheckSquare2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                ) : (
                                  <Square className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300" />
                                )}
                                <span
                                  className={
                                    done
                                      ? 'text-[var(--ink-secondary)] line-through'
                                      : 'text-[var(--ink-primary)]'
                                  }
                                >
                                  {checkpoint.label}
                                </span>
                                <span className="ml-auto shrink-0 font-mono text-[9px] text-slate-400">
                                  {checkpoint.key}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}