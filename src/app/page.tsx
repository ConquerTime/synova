'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flag,
  Inbox,
  ListChecks,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { HealthLedgerDrawer } from '@/components/home/HealthLedgerDrawer';
import { PlanProgressBars } from '@/components/plans/PlanProgressBars';
import { buildHomeView } from '@/lib/kb/home-view';
import { PLAN_STATUS_BADGES, PLAN_STATUS_LABELS } from '@/lib/kb/plan-view';
import { queueBadgeCount } from '@/lib/kb/revision-queue/drawer';
import { docHref, formatRelativeTime, LAYER_META } from '@/lib/kb/ui-meta';

const INTERVIEW_COLLAPSE_KEY = 'synova-home-interview-collapsed-v1';

function readInterviewCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(INTERVIEW_COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function persistInterviewCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(INTERVIEW_COLLAPSE_KEY, collapsed ? '1' : '0');
  } catch {
    // 存储不可用时只保留内存态，不抛错。
  }
}

export default function HomePage() {
  const { corpus, learningState, loading, error, revisionQueue, openQueueDrawer } = useKb();
  const [healthOpen, setHealthOpen] = useState(false);
  const [standaloneExpanded, setStandaloneExpanded] = useState(false);
  const [interviewCollapsed, setInterviewCollapsed] = useState(false);

  // 首屏固定 false 与服务端一致，挂载后再同步 localStorage，避免水合 mismatch。
  useEffect(() => {
    setInterviewCollapsed(readInterviewCollapsed());
  }, []);

  const view = useMemo(() => {
    if (!corpus) return null;
    return buildHomeView({
      docs: corpus.docs,
      plans: corpus.plans,
      learningState: learningState ?? corpus.learningState,
      reviewState: corpus.reviewState,
      dueIds: corpus.dueIds,
      weakSpots: corpus.weakSpots,
      revisionItems: revisionQueue?.items ?? [],
      health: corpus.health,
    });
  }, [corpus, learningState, revisionQueue]);

  if (loading && !corpus) {
    return (
      <div className="p-8 text-sm text-[var(--ink-secondary)]">正在扫描并索引知识库…</div>
    );
  }

  if (error || !corpus || !view) {
    return (
      <div className="p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          知识库加载失败：{error || '未知错误'}
        </div>
      </div>
    );
  }

  const queueCount = queueBadgeCount(revisionQueue?.items ?? []);
  const standaloneVisible = standaloneExpanded
    ? view.standalone.docs
    : view.standalone.preview;
  const hiddenStandaloneCount = view.standalone.total - view.standalone.preview.length;

  return (
    <div className="mx-auto max-w-7xl px-6 py-6">
      <header className="mb-6 flex flex-col justify-between gap-4 border-b border-[var(--line-hairline)] pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--ink-primary)]">
            今日行动台
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            推进一个学习计划、补掉今天的复习与弱点，再把面试短板送回学习闭环。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openQueueDrawer()}
            className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-800 hover:bg-violet-100"
          >
            <ListChecks className="h-3.5 w-3.5" />
            伴学与修订
            <span className="tabular-nums rounded-full bg-white/80 px-1.5 py-0.5 text-[11px] font-semibold">
              {queueCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setHealthOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            健康台账
            <span className="tabular-nums rounded-full bg-white/80 px-1.5 py-0.5 text-[11px] font-semibold">
              {view.health.total}
            </span>
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {/* 今日推进 · 学新 */}
          <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line-hairline)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">今日推进 · 学新</h2>
              </div>
              <Link
                href="/plans"
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
              >
                学习计划工作台
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="space-y-3 p-4">
              {view.focusPlans.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-4 py-8 text-center">
                  <p className="text-sm font-medium text-[var(--ink-primary)]">还没有进行中的学习计划</p>
                  <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                    在 {'spaces/study-plans/'} 下用显式 <code>## 学习阶段</code> 建立计划，首页会优先推进它。
                  </p>
                  <Link
                    href={view.emptyPlanCta.href}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {view.emptyPlanCta.label}
                  </Link>
                </div>
              ) : (
                view.focusPlans.map((focus) => (
                  <article
                    key={focus.plan.id}
                    className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="min-w-0 truncate text-sm font-semibold text-[var(--ink-primary)]">
                        {focus.plan.title}
                      </h3>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${PLAN_STATUS_BADGES[focus.progress.status]}`}
                      >
                        {PLAN_STATUS_LABELS[focus.progress.status]}
                      </span>
                      {focus.progress.pinned ? (
                        <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700">
                          已置顶
                        </span>
                      ) : null}
                      <span className="ml-auto font-mono text-[10px] text-[var(--ink-secondary)]">
                        {focus.plan.domain}
                      </span>
                    </div>

                    <div className="mt-3">
                      <PlanProgressBars progress={focus.progress} compact />
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--ink-secondary)]">
                        当前阶段：{focus.progress.learning.currentStage?.title ?? '—'}
                      </span>
                      <Link
                        href={focus.cta.href}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                      >
                        {focus.cta.label}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </article>
                ))
              )}

              {/* 孤点快学收件箱 */}
              <div className="rounded-lg border border-amber-200 bg-amber-50/50">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Inbox className="h-4 w-4 text-amber-700" />
                    <span className="text-xs font-semibold text-amber-900">孤点快学收件箱</span>
                    <span className="tabular-nums rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                      {view.standalone.total}
                    </span>
                  </div>
                  <Link href="/plans" className="text-[11px] font-medium text-amber-800 hover:underline">
                    在计划工作台查看全部
                  </Link>
                </div>

                {view.standalone.total === 0 ? (
                  <p className="px-4 pb-3 text-[11px] text-[var(--ink-secondary)]">
                    暂无待消化孤点：所有单篇资料都已进入计划或完成归档。
                  </p>
                ) : (
                  <ul className="divide-y divide-amber-100 border-t border-amber-100">
                    {standaloneVisible.map((item) => (
                      <li key={item.id}>
                        <Link
                          href={docHref(item.id)}
                          className="flex items-center gap-2 px-4 py-2 hover:bg-amber-50"
                        >
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${LAYER_META[item.layer].badgeClass}`}
                          >
                            {LAYER_META[item.layer].shortLabel}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--ink-primary)]">
                            {item.title}
                          </span>
                          <span className="shrink-0 text-[10px] text-[var(--ink-secondary)]">
                            {formatRelativeTime(item.mtimeIso)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}

                {hiddenStandaloneCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setStandaloneExpanded((value) => !value)}
                    className="flex w-full items-center justify-center gap-1 border-t border-amber-100 py-1.5 text-[11px] text-amber-800 hover:bg-amber-50"
                  >
                    {standaloneExpanded ? (
                      <>
                        <ChevronUp className="h-3 w-3" />
                        收起其余孤点
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3 w-3" />
                        展开全部 {view.standalone.total} 篇孤点
                      </>
                    )}
                  </button>
                ) : null}
              </div>
            </div>
          </section>

          {/* 今日巩固 · 复习 */}
          <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {view.review.state === 'weak' ? (
                    <Flag className="h-4 w-4 text-red-600" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  )}
                  <h2 className="text-sm font-semibold text-[var(--ink-primary)]">今日巩固 · 复习</h2>
                  <span className="tabular-nums rounded-full bg-[var(--bg-tint)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                    {view.review.weakCount} 个待补弱点 · {view.review.dueCount} 篇到期
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                  {view.review.state === 'weak'
                    ? `先补掉 ${view.review.weakCount} 个卡壳弱点，再处理今日到期复习；弱点和 FSRS 到期合并成一次心流。`
                    : view.review.state === 'due'
                      ? `今天有 ${view.review.dueCount} 篇已学文档到期，逐篇盲讲或口头复述即可。`
                      : '今天没有弱点也暂无到期复习，保持节奏去推进学习计划即可。'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {view.review.state === 'clear' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {view.review.label}
                  </span>
                ) : (
                  <Link
                    href={view.review.href}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white ${
                      view.review.state === 'weak' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    <Brain className="h-3.5 w-3.5" />
                    {view.review.label}
                  </Link>
                )}
                {view.review.secondary ? (
                  <Link
                    href={view.review.secondary.href}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                    {view.review.secondary.label}
                  </Link>
                ) : null}
              </div>
            </div>
          </section>
        </div>

        {/* 面试冲刺与短板 */}
        <aside className="lg:col-span-4">
          <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
            <header className="flex items-center justify-between border-b border-[var(--line-hairline)] px-4 py-3">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-violet-600" />
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">面试冲刺与短板</h2>
                {view.interview.gapCount > 0 ? (
                  <span className="tabular-nums rounded-full bg-violet-100 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800">
                    {view.interview.gapCount}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setInterviewCollapsed((value) => {
                    persistInterviewCollapsed(!value);
                    return !value;
                  });
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
              >
                {interviewCollapsed ? (
                  <>
                    <ChevronDown className="h-3 w-3" />
                    展开面试区
                  </>
                ) : (
                  <>
                    <ChevronUp className="h-3 w-3" />
                    收起面试区
                  </>
                )}
              </button>
            </header>

            {!interviewCollapsed ? (
              <div className="space-y-3 p-4">
                <div>
                  <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-[var(--ink-secondary)]">
                    面试冲刺包
                  </div>
                  {view.interview.sprints.length === 0 ? (
                    <p className="text-[11px] text-[var(--ink-secondary)]">
                      暂无 {'spaces/interview-sprints/'} 冲刺文档。需要时可在私有 KB 中建立公司/轮次冲刺包。
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {view.interview.sprints.map((sprint) => (
                        <li key={sprint.id}>
                          <Link
                            href={docHref(sprint.id)}
                            className="flex items-center gap-1.5 rounded px-2 py-1 text-xs text-[var(--ink-primary)] hover:bg-violet-50"
                          >
                            <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-600" />
                            <span className="truncate">{sprint.title}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-lg border border-violet-200 bg-violet-50/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-violet-900">
                      面试复盘待补短板
                    </span>
                    <span className="tabular-nums text-xs font-semibold text-violet-800">
                      {view.interview.gapCount}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-violet-800">
                    模拟考场与真实复盘里标为缺口的题目会回流到「伴学疑问与笔记」，在这里统一看。
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => openQueueDrawer({ kindFilter: 'study' })}
                      className="inline-flex items-center gap-1 rounded-md border border-violet-300 bg-white px-2.5 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-50"
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      打开待补队列
                    </button>
                    <Link
                      href="/interview"
                      className="inline-flex items-center gap-1 rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-violet-700"
                    >
                      去面试排练台
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <p className="px-4 py-3 text-[11px] text-[var(--ink-secondary)]">
                面试冲刺区已收起，{view.interview.gapCount} 条复盘短板仍在队列中。
              </p>
            )}
          </section>
        </aside>
      </div>

      <HealthLedgerDrawer open={healthOpen} onClose={() => setHealthOpen(false)} corpus={corpus} />
    </div>
  );
}