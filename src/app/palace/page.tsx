'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Landmark,
  Layers,
  RefreshCw,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import {
  buildPalaceHall,
  buildPalaceTargetStates,
  type PalaceHallFilter,
} from '@/lib/kb/palace-domain';

const HALL_FILTERS: ReadonlyArray<{ key: PalaceHallFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'fuzzy', label: '有模糊房间' },
  { key: 'due', label: '待复习' },
];

export default function PalaceHallPage() {
  const { corpus, learningState, loading, error } = useKb();
  const [filter, setFilter] = useState<PalaceHallFilter>('all');

  const states = useMemo(
    () =>
      buildPalaceTargetStates({
        docs: corpus?.docs,
        entries: corpus?.palaces,
        dueIds: corpus?.dueIds,
        learningState: learningState ?? corpus?.learningState,
        reviewState: corpus?.reviewState,
      }),
    [corpus, learningState]
  );

  const hall = useMemo(
    () =>
      buildPalaceHall({
        entries: corpus?.palaces,
        states,
        reviewDocs: corpus?.reviewState?.docs,
        filter,
      }),
    [corpus, states, filter]
  );

  if (loading && !corpus) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-6 text-sm text-[var(--ink-secondary)]">
        正在加载记忆宫殿…
      </div>
    );
  }

  if (error && !corpus) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-6 text-sm text-rose-700">
        加载知识库失败：{error}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-[var(--ink-primary)]">
            记忆宫殿
          </h1>
          <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
            领域总宫殿看覆盖与留存，单篇精读宫殿直接进入遮挡盲讲。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-secondary)]">
          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-1">
            <Landmark className="h-3.5 w-3.5" />
            领域总宫殿 {hall.counts.domains}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-1">
            <BookOpen className="h-3.5 w-3.5" />
            单篇宫殿 {hall.counts.allSingles}
          </span>
        </div>
      </header>

      {hall.empty ? (
        <div className="mt-6 rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] px-6 py-10 text-center">
          <Landmark className="mx-auto h-6 w-6 text-[var(--ink-secondary)]" />
          <h2 className="mt-2 text-sm font-semibold text-[var(--ink-primary)]">
            还没有可进入的记忆宫殿
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-[var(--ink-secondary)]">
            宫殿写在笔记的 <code className="rounded bg-[var(--bg-canvas)] px-1 py-0.5 font-mono">```palace</code>{' '}
            围栏里：单篇宫殿记录自己的房间，领域总宫殿给房间加{' '}
            <code className="rounded bg-[var(--bg-canvas)] px-1 py-0.5 font-mono">docRef</code>{' '}
            链接子笔记。先在笔记里声明一座合法宫殿，再回到这里。
          </p>
        </div>
      ) : (
        <div className="mt-5 space-y-7">
          <section>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  领域总宫殿
                </h2>
                <p className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                  只统计解析成功的子笔记；断链房间留在图上，但不进已学分母。
                </p>
              </div>
            </div>

            {hall.domains.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] px-4 py-5 text-xs text-[var(--ink-secondary)]">
                还没有房间带 <code className="font-mono">docRef</code> 的领域总宫殿。
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {hall.domains.map((card) => (
                  <Link
                    key={card.docId}
                    href={card.href}
                    className="group rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 transition hover:border-indigo-300 hover:shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                          {card.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--ink-secondary)]">
                          <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5">
                            {card.domain}
                          </span>
                          <span>{card.roomCount} 个房间</span>
                          <span className="truncate">{card.palaceTitle}</span>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-[var(--ink-secondary)] transition group-hover:text-indigo-700" />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                        已学 {card.totals.learned}/{card.totals.resolved}
                      </span>
                      <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                        到期 {card.totals.due}
                      </span>
                      <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">
                        卡壳 {card.totals.weakCount}
                      </span>
                      {card.totals.skipped > 0 && (
                        <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[var(--ink-secondary)]">
                          跳过 {card.totals.skipped}
                        </span>
                      )}
                      {card.totals.broken > 0 && (
                        <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-1.5 py-0.5 font-semibold text-rose-700">
                          <AlertTriangle className="h-3 w-3" />
                          断链 {card.totals.broken}
                        </span>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-2.5 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  单篇精读宫殿
                </h2>
                <p className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                  一篇笔记只出现一次；点卡片直接进入遮挡盲讲。
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-xs font-medium">
                {HALL_FILTERS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={filter === option.key}
                    onClick={() => setFilter(option.key)}
                    className={`rounded-md px-2.5 py-1 transition ${
                      filter === option.key
                        ? 'bg-white text-[var(--ink-primary)] shadow-2xs'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {option.label}
                    {option.key === 'fuzzy' && hall.counts.fuzzySingles > 0
                      ? ` ${hall.counts.fuzzySingles}`
                      : ''}
                    {option.key === 'due' && hall.counts.dueSingles > 0
                      ? ` ${hall.counts.dueSingles}`
                      : ''}
                  </button>
                ))}
              </div>
            </div>

            {hall.singleGroups.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] px-4 py-5 text-xs text-[var(--ink-secondary)]">
                {hall.counts.allSingles === 0
                  ? '还没有带合法宫殿的单篇笔记。'
                  : '当前筛选下没有单篇宫殿。'}
              </p>
            ) : (
              <div className="space-y-4">
                {hall.singleGroups.map((group) => (
                  <div key={group.domain}>
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                      <Layers className="h-3.5 w-3.5" />
                      {group.domain}
                      <span className="font-normal">
                        {group.notes.length} 篇
                      </span>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {group.notes.map((note) => (
                        <Link
                          key={note.docId}
                          href={note.href}
                          className="group rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 transition hover:border-indigo-300 hover:shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                                {note.title}
                              </div>
                              <div className="mt-1 truncate text-[11px] text-[var(--ink-secondary)]">
                                {note.palaceTitle} · {note.roomCount} 个房间
                              </div>
                            </div>
                            <RefreshCw className="h-4 w-4 shrink-0 text-[var(--ink-secondary)] transition group-hover:text-indigo-700" />
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                            <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-800">
                              遮挡盲讲
                            </span>
                            {note.fuzzyRoomCount > 0 && (
                              <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">
                                模糊房间 {note.fuzzyRoomCount}
                              </span>
                            )}
                            {note.due && (
                              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                                到期
                              </span>
                            )}
                            {note.activeWeakCount > 0 && (
                              <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[var(--ink-secondary)]">
                                卡壳 {note.activeWeakCount}
                              </span>
                            )}
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}