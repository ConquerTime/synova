'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import type { ProjectOverview, ProjectSlug, ReviewCard } from '@/lib/interview/types';
import { getScriptAvailability } from '@/lib/interview/script-availability';
import { InterviewMarkdown } from './InterviewMarkdown';

export function EmergencyCheatSheet({
  projectOverviews,
  cards,
  scriptIds = [],
  initialFilter = 'all',
  onJumpToScript,
}: {
  projectOverviews: ProjectOverview[];
  cards: ReviewCard[];
  scriptIds?: string[];
  initialFilter?: string;
  onJumpToScript: (scriptId: string) => void;
}) {
  const [filter, setFilter] = useState<string>(initialFilter);
  const [expandedFaqKey, setExpandedFaqKey] = useState<string | null>(null);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  const visibleProjects = useMemo(() => {
    if (filter === 'all') return projectOverviews;
    return projectOverviews.filter((p) => p.slug === filter);
  }, [projectOverviews, filter]);

  const followUpCardsBySlug = useMemo(() => {
    const map = new Map<ProjectSlug, ReviewCard[]>();
    for (const c of cards) {
      if (c.category === 'project-followup' && c.projectSlug) {
        const list = map.get(c.projectSlug) ?? [];
        list.push(c);
        map.set(c.projectSlug, list);
      }
    }
    return map;
  }, [cards]);

  return (
    <div className="space-y-4">
      {/* Top Emergency Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <div>
          <h2 className="text-base font-bold text-[var(--ink-primary)]">考前 5 分钟急救速查台</h2>
          <p className="text-xs text-[var(--ink-secondary)]">
            候场最后 5 分钟只扫这四样：角色动词边界 · D 层旧数字红线 · 60 秒稿 · 一句话取舍与追问内核
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: '全项目同屏战备' },
            ...projectOverviews.map((p) => ({ id: p.slug, label: p.title })),
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filter === opt.id
                  ? 'bg-[var(--ink-primary)] text-white'
                  : 'border border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Global Red Alert Banner */}
      <div className="rounded-xl border border-[#FECACA] bg-[#FEE2E2]/55 p-4 text-xs leading-relaxed text-[#7F1D1D]">
        <div className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-[#991B1B]">
          <AlertOctagon className="h-4 w-4" />
          <span>开口前必核对三条易混口径</span>
        </div>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            以各项目速查卡的 <strong>A/B/C/D</strong> 标注为准：A 可直接引用；C 必须主动说明「设计口径，非线上埋点」；D 禁止说「简历里写了」。
          </li>
          <li>
            没有 profile 时，本页不会显示任何项目数据；请先在 KB 的
            <code className="mx-1 font-mono">self/projects/_interview-profile.json</code>
            配置项目与口径。
          </li>
        </ul>
      </div>

      {/* Project War Cards */}
      <div className="space-y-4">
        {visibleProjects.map((proj) => {
          const pCards = followUpCardsBySlug.get(proj.slug) ?? [];
          return (
            <section
              key={proj.slug}
              className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[var(--ink-primary)]">{proj.cvName}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded bg-[#E7F6EC] px-2 py-0.5 font-medium text-[#136C3E]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      角色动词：{proj.roleVerbs}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {getScriptAvailability(proj.slug, scriptIds).has60 ? (
                    <button
                      type="button"
                      onClick={() => onJumpToScript(`${proj.slug}-60s`)}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                    >
                      <Timer className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      <span>练 60s 稿</span>
                    </button>
                  ) : (
                    <span className="rounded-md border border-dashed border-[var(--line-hairline)] px-2.5 py-1 text-xs text-[var(--ink-secondary)]">
                      60s 稿未配置
                    </span>
                  )}
                  {getScriptAvailability(proj.slug, scriptIds).has2min ? (
                    <button
                      type="button"
                      onClick={() => onJumpToScript(`${proj.slug}-2min`)}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-800"
                    >
                      <span>练 2min 主稿</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span className="rounded-md border border-dashed border-[var(--line-hairline)] px-2.5 py-1 text-xs text-[var(--ink-secondary)]">
                      2min 稿未配置
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Left Column: 60s Pitch + Closing */}
                <div className="space-y-3">
                  <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3.5">
                    <div className="mb-1.5 text-xs font-bold text-[var(--accent-primary)]">
                      60 秒可直接背版本
                    </div>
                    <div className="text-sm leading-relaxed text-[var(--ink-primary)]">
                      <InterviewMarkdown content={proj.sixtySecondPitch} projectSlug={proj.slug} />
                    </div>
                  </div>

                  {proj.oneLineClosing && (
                    <div className="rounded-lg border border-[#C7D7FE] bg-[var(--accent-soft)]/60 p-3 text-xs leading-relaxed text-[#0B193D]">
                      <span className="font-bold">一句话收尾：</span>
                      {proj.oneLineClosing}
                    </div>
                  )}

                  {proj.dTierWarnings.length > 0 && (
                    <div className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/45 p-3 text-xs leading-relaxed text-[#991B1B]">
                      <div className="mb-1 font-bold">D 层历史/已删数字避坑：</div>
                      {proj.dTierWarnings.map((w, wi) => (
                        <div key={wi}>
                          <InterviewMarkdown
                            content={w}
                            projectSlug={proj.slug}
                            highlightProvenance={false}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right Column: Tradeoffs & Cross-FAQ Capsules */}
                <div className="space-y-3">
                  {proj.cheatSheet.metrics.length > 0 && (
                    <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-3">
                      <div className="mb-1.5 text-xs font-bold text-[var(--ink-primary)]">数字速查</div>
                      <ul className="space-y-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                        {proj.cheatSheet.metrics.map((m, mi) => (
                          <li key={mi}>
                            <InterviewMarkdown content={m} projectSlug={proj.slug} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {proj.cheatSheet.tradeoffs.length > 0 && (
                    <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-3">
                      <div className="mb-1.5 text-xs font-bold text-[var(--ink-primary)]">核心取舍口诀</div>
                      <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-[var(--ink-primary)]">
                        {proj.cheatSheet.tradeoffs.map((t, ti) => (
                          <li key={ti}>{t}</li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* Quick-Jump FAQ Capsules */}
                  <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-3">
                    <div className="mb-2 text-xs font-bold text-[var(--ink-primary)]">高频追问快跳胶囊</div>
                    <div className="flex flex-wrap gap-1.5">
                      {proj.crossFaqRoutes.map((faq, fi) => {
                        const key = `${proj.slug}-${fi}`;
                        const active = expandedFaqKey === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setExpandedFaqKey(active ? null : key)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                              active
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                                : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-primary)]/50'
                            }`}
                          >
                            {active ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                            <span>{faq.question}</span>
                          </button>
                        );
                      })}
                    </div>

                    {proj.crossFaqRoutes.map((faq, fi) => {
                      const key = `${proj.slug}-${fi}`;
                      if (expandedFaqKey !== key) return null;
                      const kw = faq.question.slice(0, 6);
                      const matchedHook = proj.hooks.find(
                        (h) => h.hook.includes(kw) || h.leadsTo.includes(kw) || h.coreAnswer.includes(kw)
                      );
                      const matchedCard = pCards.find(
                        (c) => c.question.includes(kw) || c.answerMarkdown.includes(kw)
                      );
                      return (
                        <div
                          key={`${key}-ans`}
                          className="mt-2.5 rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)]/50 p-3 text-xs leading-relaxed text-[var(--ink-primary)]"
                        >
                          <div className="mb-1 font-semibold text-[var(--accent-primary)]">
                            {faq.question}（定位：{faq.location}）
                          </div>
                          {matchedCard ? (
                            <InterviewMarkdown content={matchedCard.answerMarkdown} projectSlug={proj.slug} />
                          ) : matchedHook ? (
                            <p>{matchedHook.coreAnswer}</p>
                          ) : (
                            <p className="text-[var(--ink-secondary)]">请查看主稿对应章节：{faq.location}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
