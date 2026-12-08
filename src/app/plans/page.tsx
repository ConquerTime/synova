'use client';

import { useEffect, useMemo, useState } from 'react';
import { useKb } from '@/components/KbProvider';
import { PlanCard } from '@/components/plans/PlanCard';
import { PlanDetailPanel } from '@/components/plans/PlanDetailPanel';
import {
  buildPlanEntries,
  filterPlanEntries,
  PLAN_TABS,
} from '@/lib/kb/plan-view';
import type { PlanStatus } from '@/lib/kb/types';

export default function PlansPage() {
  const { corpus, learningState, loading, error, updatePlanProgress } = useKb();
  const [tab, setTab] = useState<PlanStatus | 'all'>('active');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const entries = useMemo(
    () =>
      buildPlanEntries({
        plans: corpus?.plans,
        learningState: learningState ?? corpus?.learningState,
        reviewState: corpus?.reviewState,
        dueIds: corpus?.dueIds,
        weakSpots: corpus?.weakSpots,
      }),
    [corpus, learningState]
  );

  const filtered = useMemo(() => filterPlanEntries(entries, tab), [entries, tab]);

  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filtered.some((entry) => entry.plan.id === selectedId)) {
      setSelectedId(filtered[0].plan.id);
    }
  }, [filtered, selectedId]);

  const selected = filtered.find((entry) => entry.plan.id === selectedId) ?? null;

  const docsById = useMemo(
    () => new Map((corpus?.docs ?? []).map((doc) => [doc.id, doc])),
    [corpus]
  );

  const runAction = async (action: () => Promise<void>) => {
    setBusy(true);
    setActionError('');
    try {
      await action();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '更新学习计划失败');
    } finally {
      setBusy(false);
    }
  };

  const toggleCheckpoint = (key: string, done: boolean) => {
    if (!selected) return;
    void runAction(() =>
      updatePlanProgress({ action: 'toggle-checkpoint', planId: selected.plan.id, key, done })
    );
  };

  const togglePin = (pinned: boolean) => {
    if (!selected) return;
    void runAction(() => updatePlanProgress({ action: 'set-pin', planId: selected.plan.id, pinned }));
  };

  const togglePinFor = (planId: string, pinned: boolean) => {
    void runAction(() => updatePlanProgress({ action: 'set-pin', planId, pinned }));
  };

  const activeCount = entries.filter((entry) => entry.progress.status === 'active').length;

  return (
    <div className="mx-auto max-w-7xl px-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-[var(--ink-primary)]">学习计划</h1>
          <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
            {activeCount} 个进行中 · 学习推进与复习留存分开看，学完再进入间隔复习。
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-xs font-medium">
          {PLAN_TABS.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setTab(option.key)}
              className={`rounded-md px-2.5 py-1 transition ${
                tab === option.key
                  ? 'bg-white text-[var(--ink-primary)] shadow-2xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </header>

      {error ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
          {error}
        </div>
      ) : null}
      {actionError ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
          {actionError}
        </div>
      ) : null}

      {loading && !corpus ? (
        <p className="mt-10 text-center text-sm text-[var(--ink-secondary)]">正在加载学习计划…</p>
      ) : entries.length === 0 ? (
        <div className="mt-10 rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] px-6 py-12 text-center">
          <h2 className="text-sm font-semibold text-[var(--ink-primary)]">还没有学习计划</h2>
          <p className="mt-1 text-xs text-[var(--ink-secondary)]">
            在知识库的 <code>spaces/study-plans/</code> 下新建计划 Markdown，并用显式{' '}
            <code>## 学习阶段</code> 声明阶段与核心文档顺序。
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            可从公开模板 <code>doc-templates/11-study-plan.template.md</code> 复制起步。
          </p>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section className="space-y-3 lg:col-span-5">
            {filtered.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] px-4 py-8 text-center text-xs text-[var(--ink-secondary)]">
                当前筛选下没有学习计划。
              </div>
            ) : (
              filtered.map((entry) => (
                <PlanCard
                  key={entry.plan.id}
                  entry={entry}
                  selected={entry.plan.id === selectedId}
                  busy={busy}
                  onSelect={() => setSelectedId(entry.plan.id)}
                  onTogglePin={(pinned) => togglePinFor(entry.plan.id, pinned)}
                />
              ))
            )}
          </section>
          <section className="lg:col-span-7">
            <PlanDetailPanel
              entry={selected}
              docsById={docsById}
              busy={busy}
              onToggleCheckpoint={toggleCheckpoint}
              onTogglePin={togglePin}
            />
          </section>
        </div>
      )}
    </div>
  );
}