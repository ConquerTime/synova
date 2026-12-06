'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { BookOpen, ExternalLink, Eye, GitBranch, Layers, List, Search, X } from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { MermaidDiagram } from '@/components/MermaidDiagram';
import type {
  CardCategory,
  ChapterDoc,
  InterviewReviewState,
  MasteryStatus,
  ReviewCard,
} from '@/lib/interview/types';
import { docHref } from '@/lib/kb/ui-meta';
import { InterviewMarkdown } from './InterviewMarkdown';

const STATUS_BADGE: Record<MasteryStatus, { label: string; style: string }> = {
  untested: {
    label: '未测',
    style: 'bg-[var(--bg-tint)] text-[var(--ink-secondary)] border-[var(--line-hairline)]',
  },
  gap: { label: '🔴 有缺口', style: 'bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]' },
  partial: { label: '🟡 基本掌握', style: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]' },
  strong: { label: '✅ 表现强', style: 'bg-[#E7F6EC] text-[#136C3E] border-[#B7E4C7]' },
};

function isCardDue(cardId: string, state: InterviewReviewState): boolean {
  const prog = state.cards[cardId];
  if (!prog || prog.status === 'untested') return false;
  if (prog.status === 'gap') return true;
  const today = new Date().toISOString().slice(0, 10);
  return Boolean(prog.dueDate && prog.dueDate <= today);
}

export function KnowledgeDeck({
  cards,
  chapters,
  state,
  initialCardId,
  initialChapterId,
  hotkeyDisabled = false,
  onClearInitial,
  onRateCard,
}: {
  cards: ReviewCard[];
  chapters: ChapterDoc[];
  state: InterviewReviewState;
  initialCardId?: string | null;
  initialChapterId?: string | null;
  hotkeyDisabled?: boolean;
  onClearInitial?: () => void;
  onRateCard: (cardId: string, status: MasteryStatus, notes?: string) => Promise<void>;
}) {
  const { openLocalFile } = useKb();

  const [catFilter, setCatFilter] = useState<'all' | CardCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | MasteryStatus>('all');
  const [onlyMermaid, setOnlyMermaid] = useState(false);
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'flashcard' | 'list'>('flashcard');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [openChapterId, setOpenChapterId] = useState<string | null>(initialChapterId ?? null);

  useEffect(() => {
    if (initialChapterId) {
      setOpenChapterId(initialChapterId);
      onClearInitial?.();
    }
  }, [initialChapterId, onClearInitial]);

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards.filter((c) => {
      if (catFilter !== 'all' && c.category !== catFilter) return false;
      if (onlyMermaid && c.mermaidBlocks.length === 0) return false;
      const st = state.cards[c.id]?.status ?? c.seedStatus ?? 'untested';
      if (statusFilter === 'due') {
        if (!isCardDue(c.id, state)) return false;
      } else if (statusFilter !== 'all' && st !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${c.id} ${c.topic} ${c.question} ${c.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [cards, catFilter, onlyMermaid, statusFilter, query, state]);

  useEffect(() => {
    if (initialCardId) {
      setCatFilter('all');
      setStatusFilter('all');
      setOnlyMermaid(false);
      setQuery('');
      const idx = cards.findIndex((c) => c.id === initialCardId);
      if (idx >= 0) {
        setViewMode('flashcard');
        setCurrentIndex(idx);
        setFlipped(true);
      }
      onClearInitial?.();
    }
  }, [initialCardId, cards, onClearInitial]);

  useEffect(() => {
    if (currentIndex >= filteredCards.length) {
      setCurrentIndex(0);
    }
  }, [filteredCards.length, currentIndex]);

  const activeCard = filteredCards[currentIndex];
  const activeProg = activeCard ? state.cards[activeCard.id] : undefined;
  const activeStatus: MasteryStatus = activeProg?.status ?? activeCard?.seedStatus ?? 'untested';

  useEffect(() => {
    setFlipped(false);
    setNoteDraft(activeProg?.notes ?? '');
  }, [activeCard?.id]);

  useEffect(() => {
    if (hotkeyDisabled || viewMode !== 'flashcard' || !activeCard || openChapterId) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (e.key === '1') {
        void onRateCard(activeCard.id, 'gap', noteDraft).then(() =>
          setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1))
        );
      } else if (e.key === '2') {
        void onRateCard(activeCard.id, 'partial', noteDraft).then(() =>
          setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1))
        );
      } else if (e.key === '3') {
        void onRateCard(activeCard.id, 'strong', noteDraft).then(() =>
          setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1))
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    hotkeyDisabled,
    viewMode,
    activeCard,
    filteredCards.length,
    noteDraft,
    onRateCard,
    openChapterId,
  ]);

  const activeChapter = useMemo(
    () => chapters.find((ch) => ch.id === openChapterId) ?? null,
    [chapters, openChapterId]
  );

  const countsByCat = useMemo(() => {
    const map: Record<string, number> = { all: cards.length };
    for (const c of cards) {
      map[c.category] = (map[c.category] ?? 0) + 1;
    }
    return map;
  }, [cards]);

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: '全量知识池' },
                { id: 'project-followup', label: '项目追问/深挖' },
                { id: 'baguwen', label: 'AI Agent 八股' },
                { id: 'fullstack', label: '前端与全栈链路' },
                { id: 'interview', label: '面经题库' },
                { id: 'question-bank', label: '基线题库' },
                { id: 'hello-agents', label: 'Hello-Agents' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setCatFilter(tab.id);
                  setCurrentIndex(0);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  catFilter === tab.id
                    ? 'bg-[var(--ink-primary)] text-white'
                    : 'border border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {tab.label} ({countsByCat[tab.id] ?? 0})
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1">
            <button
              type="button"
              onClick={() => setViewMode('flashcard')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium ${
                viewMode === 'flashcard'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>闪卡抽背</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium ${
                viewMode === 'list'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>目录速览</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: '全部状态' },
                { id: 'due', label: '到期/薄弱优先' },
                { id: 'gap', label: '🔴 有缺口' },
                { id: 'partial', label: '🟡 基本掌握' },
                { id: 'untested', label: '未测' },
                { id: 'strong', label: '✅ 表现强' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setStatusFilter(st.id);
                  setCurrentIndex(0);
                }}
                className={`rounded px-2 py-0.5 text-xs ${
                  statusFilter === st.id
                    ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]'
                    : 'bg-[var(--bg-tint)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {st.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setOnlyMermaid((v) => !v);
                setCurrentIndex(0);
              }}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs ${
                onlyMermaid
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]'
                  : 'border-[var(--line-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <GitBranch className="h-3 w-3" />
              <span>只看含 Mermaid 链路图</span>
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--ink-secondary)]" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCurrentIndex(0);
              }}
              placeholder="筛选关键词/公司标签..."
              className="w-full rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredCards.length === 0 ? (
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--ink-secondary)]">
          当前筛选条件下没有匹配的知识卡片，试着重置状态筛选或切换分类。
        </div>
      ) : viewMode === 'list' ? (
        <div className="divide-y divide-[var(--line-hairline)] rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
          {filteredCards.map((c, idx) => {
            const st: MasteryStatus = state.cards[c.id]?.status ?? c.seedStatus ?? 'untested';
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCurrentIndex(idx);
                  setViewMode('flashcard');
                }}
                className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--bg-canvas)]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-[var(--ink-secondary)]">{c.id}</span>
                    <span className="font-semibold text-[var(--accent-primary)]">{c.topic}</span>
                    {c.mermaidBlocks.length > 0 && (
                      <span className="rounded bg-[#E8F0FE] px-1.5 py-0.5 text-[11px] text-[#1D4ED8]">
                        Mermaid 链路图
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-[var(--ink-primary)]">{c.question}</p>
                </div>
                <span
                  className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE[st].style}`}
                >
                  {STATUS_BADGE[st].label}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        activeCard && (
          <div className="mx-auto max-w-4xl space-y-4">
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
              {/* Card Header Meta */}
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-[var(--ink-secondary)]">
                    {currentIndex + 1} / {filteredCards.length}
                  </span>
                  <span className="rounded bg-[var(--bg-tint)] px-2 py-0.5 text-xs font-medium text-[var(--ink-primary)]">
                    {activeCard.topic}
                  </span>
                  {activeCard.subTopic && (
                    <span className="text-xs text-[var(--ink-secondary)]">{activeCard.subTopic}</span>
                  )}
                  <span
                    className={`rounded border px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[activeStatus].style}`}
                  >
                    {STATUS_BADGE[activeStatus].label}
                  </span>
                  {activeProg?.dueDate && (
                    <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                      下次复测 {activeProg.dueDate}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeCard.chapterId && (
                    <button
                      type="button"
                      onClick={() => setOpenChapterId(activeCard.chapterId!)}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      <span>阅读所在章节原文</span>
                    </button>
                  )}
                  {activeCard.docId && (
                    <Link
                      href={docHref(activeCard.docId)}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
                    >
                      <span>在知识库中打开</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => void openLocalFile(activeCard.sourceFile)}
                    title={`打开 ${activeCard.sourceFile}`}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={currentIndex === 0}
                      onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                      className="rounded border border-[var(--line-hairline)] px-2 py-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-40"
                    >
                      上一题
                    </button>
                    <button
                      type="button"
                      disabled={currentIndex >= filteredCards.length - 1}
                      onClick={() => setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1))}
                      className="rounded border border-[var(--line-hairline)] px-2 py-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-40"
                    >
                      下一题
                    </button>
                  </div>
                </div>
              </div>

              {/* Front Question */}
              <div className="space-y-3">
                {activeCard.mermaidBlocks.length > 0 && !flipped && (
                  <div className="rounded-lg border border-[#BFDBFE] bg-[#E8F0FE]/60 px-3 py-2 text-xs text-[#1D4ED8]">
                    本题包含 {activeCard.mermaidBlocks.length} 张机制/时序链路图：请先闭卷口述或纸上画出节点顺序，再按 Space 翻看标准图与误区。
                  </div>
                )}

                <div className="text-base font-semibold leading-relaxed text-[var(--ink-primary)]">
                  <InterviewMarkdown
                    content={activeCard.question}
                    projectSlug={activeCard.projectSlug ?? 'global'}
                  />
                </div>

                {activeCard.followUpPrompt && (
                  <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--ink-secondary)]">
                    <span className="font-semibold text-[var(--ink-primary)]">可选二层追问：</span>
                    {activeCard.followUpPrompt}
                  </div>
                )}
              </div>

              {/* Flip Button */}
              {!flipped ? (
                <div className="mt-6 flex justify-center border-t border-[var(--line-hairline)] pt-5">
                  <button
                    type="button"
                    onClick={() => setFlipped(true)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800"
                  >
                    <Eye className="h-4 w-4" />
                    <span>翻看参考答案与链路图 (Space)</span>
                  </button>
                </div>
              ) : (
                <div className="mt-6 space-y-4 border-t border-[var(--line-hairline)] pt-5">
                  {activeCard.mermaidBlocks.length > 0 &&
                    !activeCard.answerMarkdown.includes('```mermaid') && (
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-[var(--ink-secondary)]">
                          机制 / 时序链路图
                        </div>
                        {activeCard.mermaidBlocks.map((code, mi) => (
                          <MermaidDiagram key={mi} code={code} />
                        ))}
                      </div>
                    )}

                  <InterviewMarkdown
                    content={activeCard.answerMarkdown}
                    projectSlug={activeCard.projectSlug ?? 'global'}
                  />

                  {activeCard.historicalEvidence && (
                    <div className="rounded-lg border border-[#FDE68A] bg-[#FEF3C7]/45 p-3 text-xs leading-relaxed text-[#78350F]">
                      <div className="font-bold">历史测评薄弱点记录：</div>
                      <p className="mt-1">{activeCard.historicalEvidence.weaknessSummary}</p>
                    </div>
                  )}

                  {/* Rating + Notes */}
                  <div className="space-y-3 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3.5">
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="记录本次卡壳点或补充口诀（随打分一同落盘）..."
                      className="w-full rounded-md border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[var(--ink-secondary)]">
                        按数字键 1 / 2 / 3 快速打分并切下一题
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void onRateCard(activeCard.id, 'gap', noteDraft).then(() =>
                              setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1))
                            )
                          }
                          className="rounded-md border border-[#FECACA] bg-[#FEE2E2] px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#fbd0d0]"
                        >
                          1 · 🔴 有缺口 (+1天)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onRateCard(activeCard.id, 'partial', noteDraft).then(() =>
                              setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1))
                            )
                          }
                          className="rounded-md border border-[#FDE68A] bg-[#FEF3C7] px-3 py-1.5 text-xs font-semibold text-[#92400E] hover:bg-[#fce9a6]"
                        >
                          2 · 🟡 基本掌握 (+3天)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onRateCard(activeCard.id, 'strong', noteDraft).then(() =>
                              setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1))
                            )
                          }
                          className="rounded-md border border-[#B7E4C7] bg-[#E7F6EC] px-3 py-1.5 text-xs font-semibold text-[#136C3E] hover:bg-[#d5efde]"
                        >
                          3 · ✅ 表现强 (+7天)
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* Chapter Drawer */}
      {activeChapter && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]"
          onClick={() => setOpenChapterId(null)}
        >
          <div
            className="flex h-full w-full max-w-3xl flex-col bg-[var(--bg-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--line-hairline)] px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-[var(--ink-primary)]">
                  {activeChapter.title}
                </h3>
                <p className="truncate font-mono text-xs text-[var(--ink-secondary)]">
                  {activeChapter.sourceFile}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {activeChapter.docId && (
                  <Link
                    href={docHref(activeChapter.docId)}
                    className="rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                  >
                    站内打开
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void openLocalFile(activeChapter.sourceFile)}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>编辑器打开</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpenChapterId(null)}
                  className="rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">
              <InterviewMarkdown content={activeChapter.markdown} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
