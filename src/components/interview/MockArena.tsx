'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Flag,
  History,
  ListChecks,
  Loader2,
  Play,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { buildInterviewCardBridgeAction } from '@/lib/kb/interview-bridge';
import {
  fetchInterviewSessions,
  saveInterviewSession,
  streamInterviewAiCoach,
  streamInterviewAiReview,
} from '@/lib/interview/client-api';
import type {
  InterviewReviewState,
  MasteryStatus,
  MockSession,
  MockSessionTurn,
  ProjectOverview,
  ProjectSlug,
  ReviewCard,
} from '@/lib/interview/types';
import { InterviewMarkdown } from './InterviewMarkdown';
import { formatMmSs } from './PacingTimerBar';

function sampleCards<T>(arr: T[], count: number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export function MockArena({
  cards,
  projectOverviews,
  companyTags = [],
  state,
  onRateCard,
}: {
  cards: ReviewCard[];
  projectOverviews: ProjectOverview[];
  companyTags?: string[];
  state: InterviewReviewState;
  onRateCard: (
    cardId: string,
    status: MasteryStatus,
    notes?: string,
    duration?: number
  ) => Promise<void>;
}) {
  const {
    aiStatus,
    aiOverride,
    setSettingsOpen,
    corpus,
    revisionQueue,
    createRevisionItem,
    rateDoc,
    updateDocLearning,
  } = useKb();

  const [sessions, setSessions] = useState<MockSession[]>([]);
  const [bridgeBusyKey, setBridgeBusyKey] = useState<string | null>(null);
  const [bridgeNotice, setBridgeNotice] = useState<Record<string, string>>({});

  const docsById = useMemo(
    () => new Map((corpus?.docs ?? []).map((doc) => [doc.id, doc])),
    [corpus]
  );
  const cardsById = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const activeQueueItems = revisionQueue?.items ?? [];

  // Preset selection options
  const [stressProject, setStressProject] = useState<ProjectSlug>('');

  useEffect(() => {
    if (!stressProject && projectOverviews[0]) {
      setStressProject(projectOverviews[0].slug);
    }
  }, [projectOverviews, stressProject]);
  const [companyTag, setCompanyTag] = useState<string>('全部');

  // Active drill state
  const [activePreset, setActivePreset] = useState<MockSession['preset'] | null>(null);
  const [drillTitle, setDrillTitle] = useState('');
  const [queue, setQueue] = useState<ReviewCard[]>([]);
  const [turnIndex, setTurnIndex] = useState(0);
  const [sessionStartMs, setSessionStartMs] = useState(0);
  const [turnElapsed, setTurnElapsed] = useState(0);
  const [answerDraft, setAnswerDraft] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [completedTurns, setCompletedTurns] = useState<MockSessionTurn[]>([]);
  const [finishedSession, setFinishedSession] = useState<MockSession | null>(null);

  // AI reviewer & answer coach per-turn state
  const [aiStreaming, setAiStreaming] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiReviewText, setAiReviewText] = useState('');
  const [followUpHistory, setFollowUpHistory] = useState<
    Array<{ prompt: string; userReply: string; aiReply: string }>
  >([]);
  const [followUpInput, setFollowUpInput] = useState('');
  const [aiCoachStreaming, setAiCoachStreaming] = useState(false);
  const [aiCoachError, setAiCoachError] = useState('');
  const [aiCoachText, setAiCoachText] = useState('');
  const [coachCopied, setCoachCopied] = useState(false);

  useEffect(() => {
    void fetchInterviewSessions().then(setSessions).catch(() => {});
  }, []);

  useEffect(() => {
    if (!activePreset || finishedSession) return;
    const id = window.setInterval(() => setTurnElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [activePreset, finishedSession, turnIndex]);

  const activeProvider =
    aiOverride.provider ?? aiStatus?.activeProvider ?? 'openai-compatible';
  const effectiveAiReady =
    Boolean(aiOverride.apiKey) ||
    Boolean(aiStatus?.providers[activeProvider]?.configured);
  const activeModelLabel =
    aiOverride.model || aiStatus?.providers[activeProvider]?.model || '未配置';
  const providerDisplay =
    activeProvider === 'anthropic' ? 'Anthropic' : 'OpenAI 兼容';

  const dueAndWeakCards = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const ranked = [...cards].filter((c) => {
      const st = state.cards[c.id]?.status ?? c.seedStatus ?? 'untested';
      if (st === 'gap') return true;
      const due = state.cards[c.id]?.dueDate ?? c.seedNextReview;
      return Boolean(due && due <= today && st !== 'strong');
    });
    ranked.sort((a, b) => {
      const sa = state.cards[a.id]?.status ?? a.seedStatus ?? 'untested';
      const sb = state.cards[b.id]?.status ?? b.seedStatus ?? 'untested';
      if (sa === 'gap' && sb !== 'gap') return -1;
      if (sb === 'gap' && sa !== 'gap') return 1;
      return 0;
    });
    return ranked;
  }, [cards, state]);

  const startDrill = (preset: MockSession['preset']) => {
    let picked: ReviewCard[] = [];
    let title = '';

    if (preset === 'due-weak') {
      title = '今日到期与薄弱项复测';
      picked = dueAndWeakCards.slice(0, 6);
      if (picked.length < 4) {
        const extra = sampleCards(
          cards.filter((c) => c.category === 'question-bank' || c.category === 'project-followup'),
          5 - picked.length
        );
        picked = [...picked, ...extra];
      }
    } else if (preset === 'project-stress') {
      const proj = projectOverviews.find((p) => p.slug === stressProject) ?? projectOverviews[0];
      if (!proj) return;
      title = `单项目全套压力深挖 · ${proj.title}`;
      const pitchCard: ReviewCard = {
        id: `DRILL:pitch:${proj.slug}`,
        category: 'project-followup',
        projectSlug: proj.slug,
        topic: `${proj.title} · 2 分钟项目介绍`,
        tags: [proj.slug, '项目开场'],
        question: `请用 2 分钟介绍你的「${proj.cvName}」项目：业务目标、你的核心职责、关键取舍与可验证结果。（注意：${proj.roleVerbs}）`,
        answerMarkdown: `**60 秒压缩内核：**\n\n> ${proj.sixtySecondPitch}\n\n**一句话收尾：** ${proj.oneLineClosing}`,
        mermaidBlocks: [],
        sourceFile: proj.sourceFiles[0] ?? 'self/projects/index.md',
      };
      const followUps = sampleCards(
        cards.filter((c) => c.category === 'project-followup' && c.projectSlug === proj.slug),
        3
      );
      const boundaryCard: ReviewCard = {
        id: `DRILL:boundary:${proj.slug}`,
        category: 'project-followup',
        projectSlug: proj.slug,
        topic: `${proj.title} · 诚实边界与重做反思`,
        tags: [proj.slug, '诚实边界'],
        question: `如果让你重做「${proj.title}」，目前这套系统最大的技术缺口或已知局限是什么？你会怎么改？`,
        answerMarkdown: proj.honestBoundaries
          .map((b) => `- **${b.gap}**：${b.howToSay}${b.improvement ? ` → **改进**：${b.improvement}` : ''}`)
          .join('\n'),
        mermaidBlocks: [],
        sourceFile: proj.sourceFiles[1] ?? 'self/projects/index.md',
      };
      picked = [pitchCard, ...followUps, boundaryCard];
    } else if (preset === 'interview') {
      title = `AI 前端高频真题专场（${companyTag}）`;
      const pool = cards.filter(
        (c) =>
          c.category === 'interview' &&
          (companyTag === '全部' || c.tags.includes(companyTag))
      );
      picked = sampleCards(pool, 6);
    } else {
      title = '45 分钟全真混合套卷（7 题）';
      const pCards = sampleCards(cards.filter((c) => c.category === 'project-followup'), 2);
      const fCards = sampleCards(
        cards.filter((c) => c.category === 'fullstack' || c.category === 'interview'),
        3
      );
      const aCards = sampleCards(
        cards.filter((c) => c.category === 'baguwen' || c.category === 'hello-agents'),
        2
      );
      picked = [...pCards, ...fCards, ...aCards];
    }

    if (picked.length === 0) return;
    setActivePreset(preset);
    setDrillTitle(title);
    setQueue(picked);
    setTurnIndex(0);
    setSessionStartMs(Date.now());
    setTurnElapsed(0);
    setAnswerDraft('');
    setRevealed(false);
    setCompletedTurns([]);
    setFinishedSession(null);
    setAiReviewText('');
    setAiError('');
    setFollowUpHistory([]);
    setFollowUpInput('');
    setAiCoachText('');
    setAiCoachError('');
    setCoachCopied(false);
  };

  const currentCard = queue[turnIndex];
  const currentProjectOverview = useMemo(
    () => projectOverviews.find((p) => p.slug === currentCard?.projectSlug),
    [projectOverviews, currentCard?.projectSlug]
  );

  const runAiReview = async (followUpReply?: string) => {
    if (!currentCard || !answerDraft.trim()) return;
    setAiStreaming(true);
    setAiError('');
    let acc = '';
    if (!followUpReply) {
      setAiReviewText('');
    }
    try {
      await streamInterviewAiReview(
        {
          question: currentCard.question,
          referenceAnswer: currentCard.answerMarkdown,
          userAnswer: answerDraft,
          projectOverview: currentProjectOverview,
          followUpHistory,
          followUpUserReply: followUpReply,
          providerConfig: aiOverride,
        },
        (delta) => {
          acc += delta;
          if (!followUpReply) {
            setAiReviewText(acc);
          }
        }
      );
      if (followUpReply) {
        setFollowUpHistory((prev) => [
          ...prev,
          {
            prompt: '二层追问',
            userReply: followUpReply,
            aiReply: acc,
          },
        ]);
        setFollowUpInput('');
      }
      setRevealed(true);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiStreaming(false);
    }
  };

  const runAiCoach = async () => {
    if (!currentCard || !answerDraft.trim()) return;
    setAiCoachStreaming(true);
    setAiCoachError('');
    setAiCoachText('');
    setCoachCopied(false);
    let acc = '';
    try {
      await streamInterviewAiCoach(
        {
          question: currentCard.question,
          referenceAnswer: currentCard.answerMarkdown,
          userAnswer: answerDraft,
          projectOverview: currentProjectOverview,
          aiReviewMarkdown: aiReviewText || undefined,
          followUpHistory: followUpHistory.length > 0 ? followUpHistory : undefined,
          providerConfig: aiOverride,
        },
        (delta) => {
          acc += delta;
          setAiCoachText(acc);
        }
      );
      setRevealed(true);
    } catch (err) {
      setAiCoachError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiCoachStreaming(false);
    }
  };

  const copyCoachText = async () => {
    if (!aiCoachText) return;
    try {
      await navigator.clipboard.writeText(aiCoachText);
      setCoachCopied(true);
      window.setTimeout(() => setCoachCopied(false), 2000);
    } catch {
      // ignore clipboard errors on non-HTTPS LAN origins
    }
  };

  const submitTurnAndNext = async (rating: MasteryStatus) => {
    if (!currentCard) return;
    if (!currentCard.id.startsWith('DRILL:')) {
      await onRateCard(
        currentCard.id,
        rating,
        answerDraft ? `模拟作答摘要：${answerDraft.slice(0, 120)}` : undefined,
        turnElapsed
      );
    }

    const turn: MockSessionTurn = {
      cardId: currentCard.id,
      topic: currentCard.topic,
      question: currentCard.question,
      userAnswer: answerDraft,
      durationSeconds: turnElapsed,
      selfRating: rating,
      aiReviewMarkdown: aiReviewText || undefined,
      aiCoachMarkdown: aiCoachText || undefined,
      aiFollowUps: followUpHistory.length > 0 ? followUpHistory : undefined,
    };
    const nextTurns = [...completedTurns, turn];
    setCompletedTurns(nextTurns);

    if (turnIndex + 1 >= queue.length) {
      const totalSeconds = Math.max(1, Math.round((Date.now() - sessionStartMs) / 1000));
      const session: MockSession = {
        id: `session-${Date.now()}`,
        preset: activePreset ?? 'due-weak',
        title: drillTitle,
        startedAt: new Date(sessionStartMs).toISOString(),
        completedAt: new Date().toISOString(),
        totalSeconds,
        turns: nextTurns,
      };
      const saved = await saveInterviewSession(session);
      setFinishedSession(saved);
      setSessions((prev) => [saved, ...prev]);
      return;
    }

    setTurnIndex((i) => i + 1);
    setTurnElapsed(0);
    setAnswerDraft('');
    setRevealed(false);
    setAiReviewText('');
    setAiError('');
    setFollowUpHistory([]);
    setFollowUpInput('');
    setAiCoachText('');
    setAiCoachError('');
    setCoachCopied(false);
  };

  const bridgeForCard = (cardId: string) => {
    const card = cardsById.get(cardId);
    if (!card) return null;
    return buildInterviewCardBridgeAction(card, docsById, corpus?.reviewState);
  };

  const noticeKey = (cardId: string, action: 'weak' | 'queue') => `${cardId}:${action}`;

  const setBridgeFeedback = (cardId: string, action: 'weak' | 'queue', message: string) => {
    setBridgeNotice((prev) => ({ ...prev, [noticeKey(cardId, action)]: message }));
  };

  const runBridgeWeak = async (cardId: string) => {
    const bridge = bridgeForCard(cardId);
    if (!bridge) return;
    const busyKey = noticeKey(cardId, 'weak');
    setBridgeBusyKey(busyKey);
    try {
      if (bridge.needsEnroll) {
        await updateDocLearning({
          docId: bridge.docId,
          status: 'learned',
          reviewEnabled: true,
          enrollReview: true,
        });
      }
      await rateDoc(bridge.docId, 'again');
      setBridgeFeedback(cardId, 'weak', '已标为复习弱点，今日进入到期复习');
    } catch (err) {
      setBridgeFeedback(
        cardId,
        'weak',
        err instanceof Error ? err.message : '标为复习弱点失败'
      );
    } finally {
      setBridgeBusyKey(null);
    }
  };

  const runBridgeQueue = async (cardId: string) => {
    const bridge = bridgeForCard(cardId);
    if (!bridge) return;
    const busyKey = noticeKey(cardId, 'queue');
    setBridgeBusyKey(busyKey);
    try {
      const created = await createRevisionItem(bridge.queueInput);
      setBridgeFeedback(
        cardId,
        'queue',
        created.deduped ? '该题已在伴学待补队列中' : '已送入伴学待补队列（面试复盘）'
      );
    } catch (err) {
      setBridgeFeedback(
        cardId,
        'queue',
        err instanceof Error ? err.message : '送入伴学队列失败'
      );
    } finally {
      setBridgeBusyKey(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Bar: Unified AI Mode Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <div>
          <h2 className="text-base font-bold text-[var(--ink-primary)]">
            模拟面试场（本地闭卷 + AI 追问与回答改善）
          </h2>
          <p className="text-xs text-[var(--ink-secondary)]">
            先闭卷限时作答，再揭晓参考要点与历史踩坑对照；复用全局模型设置，支持口径红线核查、二层追问与回答质量定向打磨
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              effectiveAiReady
                ? 'border-[#B7E4C7] bg-[#E7F6EC] text-[#136C3E]'
                : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            {effectiveAiReady
              ? `AI 面试官已就绪 (${providerDisplay} · ${activeModelLabel})`
              : '纯本地模式（未配 API Key）'}
          </span>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>模型设置</span>
          </button>
        </div>
      </div>

      {/* Finished Summary */}
      {finishedSession ? (
        <div className="space-y-4 rounded-xl border border-[#B7E4C7] bg-[var(--bg-surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1 rounded bg-[#E7F6EC] px-2 py-0.5 text-xs font-semibold text-[#136C3E]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                模拟面试已完成并落盘
              </span>
              <h3 className="mt-2 text-lg font-bold text-[var(--ink-primary)]">
                {finishedSession.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setActivePreset(null);
                setFinishedSession(null);
              }}
              className="rounded-md bg-[var(--ink-primary)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
            >
              返回组卷大厅
            </button>
          </div>

          <div className="flex flex-wrap gap-4 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
            <span>总耗时：{formatMmSs(finishedSession.totalSeconds)}</span>
            <span>题数：{finishedSession.turns.length} 题</span>
            <span>
              ✅ 强：{finishedSession.turns.filter((t) => t.selfRating === 'strong').length}
            </span>
            <span>
              🟡 基本：{finishedSession.turns.filter((t) => t.selfRating === 'partial').length}
            </span>
            <span>
              🔴 缺口：{finishedSession.turns.filter((t) => t.selfRating === 'gap').length}
            </span>
          </div>

          <div className="divide-y divide-[var(--line-hairline)] rounded-lg border border-[var(--line-hairline)]">
            {finishedSession.turns.map((t, i) => {
              const bridge = bridgeForCard(t.cardId);
              const isWeak = t.selfRating === 'gap' || t.selfRating === 'partial';
              const alreadyQueued = bridge
                ? activeQueueItems.some(
                    (item) =>
                      item.dedupeKey === bridge.queueInput.dedupeKey &&
                      (item.status === 'open' ||
                        item.status === 'needs-info' ||
                        item.status === 'applied')
                  )
                : false;
              const weakNotice = bridgeNotice[noticeKey(t.cardId, 'weak')];
              const queueNotice = bridgeNotice[noticeKey(t.cardId, 'queue')];
              return (
              <div key={i} className="space-y-1.5 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ink-primary)]">
                    {i + 1}. {t.topic}
                  </span>
                  <span className="font-mono text-[var(--ink-secondary)]">
                    {formatMmSs(t.durationSeconds)} ·{' '}
                    {t.selfRating === 'strong' ? '✅' : t.selfRating === 'partial' ? '🟡' : '🔴'}
                  </span>
                </div>
                <p className="text-[var(--ink-secondary)]">{t.question}</p>
                {t.userAnswer && (
                  <p className="rounded bg-[var(--bg-canvas)] p-2 text-[var(--ink-primary)]">
                    我的作答：{t.userAnswer}
                  </p>
                )}
                {t.aiReviewMarkdown && (
                  <details className="rounded border border-[#C7D7FE] bg-[#F8FAFF] p-2.5">
                    <summary className="cursor-pointer font-semibold text-[var(--accent-primary)]">
                      查看本轮 AI 点评与追问
                    </summary>
                    <div className="mt-2">
                      <InterviewMarkdown content={t.aiReviewMarkdown} />
                    </div>
                  </details>
                )}
                {t.aiCoachMarkdown && (
                  <details className="rounded border border-[#B7E4C7] bg-[#F4FBF6] p-2.5">
                    <summary className="cursor-pointer font-semibold text-[#136C3E]">
                      查看本轮 AI 辅助改善建议与示范稿
                    </summary>
                    <div className="mt-2">
                      <InterviewMarkdown content={t.aiCoachMarkdown} />
                    </div>
                  </details>
                )}
                {isWeak && bridge ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50/70 p-2">
                    <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold text-violet-900">
                      <Flag className="h-3.5 w-3.5" />
                      回流到学习 / 复习
                    </span>
                    <button
                      type="button"
                      disabled={bridgeBusyKey === noticeKey(t.cardId, 'weak')}
                      onClick={() => void runBridgeWeak(t.cardId)}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      {bridgeBusyKey === noticeKey(t.cardId, 'weak') ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Flag className="h-3 w-3" />
                      )}
                      标为复习弱点
                    </button>
                    <button
                      type="button"
                      disabled={bridgeBusyKey === noticeKey(t.cardId, 'queue')}
                      onClick={() => void runBridgeQueue(t.cardId)}
                      className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-white px-2 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-50 disabled:opacity-50"
                    >
                      {bridgeBusyKey === noticeKey(t.cardId, 'queue') ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ListChecks className="h-3 w-3" />
                      )}
                      送入伴学待补队列
                    </button>
                    {alreadyQueued && !queueNotice ? (
                      <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-medium text-violet-800">
                        已在伴学待补队列
                      </span>
                    ) : null}
                    {weakNotice ? (
                      <span className="text-[10px] text-red-700">{weakNotice}</span>
                    ) : null}
                    {queueNotice ? (
                      <span className="text-[10px] text-violet-800">{queueNotice}</span>
                    ) : null}
                  </div>
                ) : null}
              </div>
              );
            })}
          </div>
        </div>
      ) : activePreset && currentCard ? (
        /* Active Drill Runner */
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--accent-primary)]">
                  第 {turnIndex + 1} / {queue.length} 题
                </span>
                <span className="text-xs font-semibold text-[var(--ink-primary)]">{drillTitle}</span>
              </div>

              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-tint)] px-2 py-1 font-mono text-xs tabular-nums text-[var(--ink-primary)]">
                  <Clock className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  本题 {formatMmSs(turnElapsed)}
                </span>
                <button
                  type="button"
                  onClick={() => setActivePreset(null)}
                  className="text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  退出本场
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded bg-[var(--bg-tint)] px-2 py-0.5 font-medium text-[var(--ink-primary)]">
                    {currentCard.topic}
                  </span>
                  {currentCard.tags.map((tg) => (
                    <span
                      key={tg}
                      className="rounded border border-[var(--line-hairline)] px-1.5 py-0.5 text-[11px] text-[var(--ink-secondary)]"
                    >
                      {tg}
                    </span>
                  ))}
                </div>
                <div className="text-base font-semibold leading-relaxed text-[var(--ink-primary)]">
                  <InterviewMarkdown
                    content={currentCard.question}
                    projectSlug={currentCard.projectSlug ?? 'global'}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                  闭卷口述要点草稿 / 完整回答（本地仅做对照与 AI 点评，不自动改写你的题库原文）
                </label>
                <textarea
                  rows={5}
                  value={answerDraft}
                  onChange={(e) => setAnswerDraft(e.target.value)}
                  placeholder="先开口讲一遍，把关键链路、数字口径（注明来源层）与取舍敲在这里..."
                  className="w-full rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRevealed((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                >
                  <Eye className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>{revealed ? '收起参考对照' : '揭晓答案内核与历史踩坑'}</span>
                </button>

                <button
                  type="button"
                  disabled={!answerDraft.trim() || aiStreaming || aiCoachStreaming}
                  onClick={() => {
                    if (!effectiveAiReady) {
                      setSettingsOpen(true);
                      return;
                    }
                    void runAiReview();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {aiStreaming
                      ? 'AI 面试官正在核查口径与出追问...'
                      : effectiveAiReady
                        ? '请 AI 面试官点评并追问'
                        : '配置 API Key 启用 AI 追问'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!answerDraft.trim() || aiStreaming || aiCoachStreaming}
                  onClick={() => {
                    if (!effectiveAiReady) {
                      setSettingsOpen(true);
                      return;
                    }
                    void runAiCoach();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#B7E4C7] bg-[#E7F6EC] px-3.5 py-2 text-xs font-semibold text-[#136C3E] hover:bg-[#d5efde] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>
                    {aiCoachStreaming
                      ? 'AI 正在生成改善建议与升级稿...'
                      : effectiveAiReady
                        ? 'AI 辅助改善回答'
                        : '配置 API Key 启用回答改善'}
                  </span>
                </button>
              </div>

              {aiError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 p-3 text-xs text-[#B91C1C]">
                  {aiError}
                </div>
              )}

              {aiCoachError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 p-3 text-xs text-[#B91C1C]">
                  {aiCoachError}
                </div>
              )}

              {/* AI Streaming Review */}
              {aiReviewText && (
                <div className="space-y-3 rounded-xl border border-[#C7D7FE] bg-[#F8FAFF] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent-primary)]">
                      <Bot className="h-4 w-4" />
                      <span>AI 面试官点评与二层追问</span>
                    </div>
                    {!aiStreaming && !aiCoachStreaming && !aiCoachText && (
                      <button
                        type="button"
                        onClick={() => void runAiCoach()}
                        className="inline-flex items-center gap-1 rounded-md border border-[#B7E4C7] bg-[#E7F6EC] px-2.5 py-1 text-[11px] font-semibold text-[#136C3E] hover:bg-[#d5efde]"
                      >
                        <Wand2 className="h-3 w-3" />
                        <span>结合本次点评生成改善版回答</span>
                      </button>
                    )}
                  </div>
                  <InterviewMarkdown
                    content={aiReviewText}
                    projectSlug={currentCard.projectSlug ?? 'global'}
                  />

                  {followUpHistory.map((fh, fi) => (
                    <div
                      key={fi}
                      className="space-y-2 border-t border-[var(--line-hairline)] pt-2.5"
                    >
                      <div className="rounded bg-[var(--bg-surface)] p-2 text-xs text-[var(--ink-primary)]">
                        <strong>我的追问回复：</strong> {fh.userReply}
                      </div>
                      <InterviewMarkdown
                        content={fh.aiReply}
                        projectSlug={currentCard.projectSlug ?? 'global'}
                      />
                    </div>
                  ))}

                  {followUpHistory.length < 2 && !aiStreaming && (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={followUpInput}
                        onChange={(e) => setFollowUpInput(e.target.value)}
                        placeholder="针对上面的追问补充回答..."
                        className="flex-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!followUpInput.trim() || aiCoachStreaming}
                        onClick={() => void runAiReview(followUpInput)}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--ink-primary)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                      >
                        <Send className="h-3 w-3" />
                        <span>回复追问</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* AI Answer Coach Panel */}
              {(aiCoachText || aiCoachStreaming) && (
                <div className="space-y-3 rounded-xl border border-[#B7E4C7] bg-[#F4FBF6] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#136C3E]">
                      <Wand2 className="h-4 w-4" />
                      <span>AI 面试官辅助改善回答</span>
                      {aiReviewText && (
                        <span className="rounded-full border border-[#B7E4C7] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[#136C3E]">
                          已结合点评与追问缺口
                        </span>
                      )}
                    </div>
                    {!aiCoachStreaming && aiCoachText && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void copyCoachText()}
                          className="inline-flex items-center gap-1 rounded-md border border-[#B7E4C7] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[#136C3E] hover:bg-[#E7F6EC]"
                        >
                          {coachCopied ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>已复制</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>复制改善稿</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={aiStreaming}
                          onClick={() => void runAiCoach()}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-40"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>重新生成</span>
                        </button>
                      </div>
                    )}
                  </div>
                  {aiCoachText ? (
                    <InterviewMarkdown
                      content={aiCoachText}
                      projectSlug={currentCard.projectSlug ?? 'global'}
                    />
                  ) : (
                    <p className="text-xs text-[#136C3E]">
                      正在分析你的回答结构、技术机制与口径边界，生成可直接复述的升级示范稿...
                    </p>
                  )}
                </div>
              )}

              {/* Local Reference Answer & Historical Weakness Diff */}
              {revealed && (
                <div className="space-y-3 border-t border-[var(--line-hairline)] pt-4">
                  {currentCard.historicalEvidence && (
                    <div className="rounded-lg border border-[#FDE68A] bg-[#FEF3C7]/55 p-3.5 text-xs">
                      <div className="mb-1 flex items-center gap-1.5 font-bold text-[#92400E]">
                        <AlertTriangle className="h-4 w-4" />
                        <span>
                          历史实战踩坑对照（spaces/interview-sprints/question-bank.md · 最近测评{' '}
                          {currentCard.historicalEvidence.lastTested ?? '已有记录'}）
                        </span>
                      </div>
                      <p className="leading-relaxed text-[#78350F]">
                        {currentCard.historicalEvidence.weaknessSummary}
                      </p>
                    </div>
                  )}

                  <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4">
                    <div className="mb-2 text-xs font-bold text-[var(--ink-primary)]">参考答案内核</div>
                    <InterviewMarkdown
                      content={currentCard.answerMarkdown}
                      projectSlug={currentCard.projectSlug ?? 'global'}
                    />
                  </div>
                </div>
              )}

              {/* Turn Completion Rating */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line-hairline)] pt-4">
                <span className="text-xs text-[var(--ink-secondary)]">
                  本题结束打分（自动安排间隔复测并进入下一题）：
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void submitTurnAndNext('gap')}
                    className="rounded-md border border-[#FECACA] bg-[#FEE2E2] px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#fad2d2]"
                  >
                    🔴 有缺口 (+1天)
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitTurnAndNext('partial')}
                    className="rounded-md border border-[#FDE68A] bg-[#FEF3C7] px-3 py-1.5 text-xs font-semibold text-[#92400E] hover:bg-[#fbe8a5]"
                  >
                    🟡 基本掌握 (+3天)
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitTurnAndNext('strong')}
                    className="rounded-md border border-[#B7E4C7] bg-[#E7F6EC] px-3 py-1.5 text-xs font-semibold text-[#136C3E] hover:bg-[#d5efde]"
                  >
                    ✅ 表现强 (+7天)
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Preset Lobby + Past Sessions */
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Preset 1: Due & Weak */}
            <div className="flex flex-col justify-between rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded bg-[#FEE2E2] px-2 py-0.5 text-xs font-semibold text-[#B91C1C]">
                    到期 / 薄弱优先
                  </span>
                  <span className="font-mono text-xs text-[var(--ink-secondary)]">
                    当前待补 {dueAndWeakCards.length} 题
                  </span>
                </div>
                <h3 className="mt-2.5 text-base font-bold text-[var(--ink-primary)]">
                  今日到期与薄弱项专场
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  优先抽取基线题库中暴露过缺口的题目及今日到期卡片。
                </p>
              </div>
              <button
                type="button"
                onClick={() => startDrill('due-weak')}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5" />
                <span>开始复测 (最多 6 题)</span>
              </button>
            </div>

            {/* Preset 2: Project Stress */}
            <div className="flex flex-col justify-between rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
              <div>
                <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-primary)]">
                  项目深挖 5 连击
                </span>
                <h3 className="mt-2.5 text-base font-bold text-[var(--ink-primary)]">
                  单项目全套压力深挖
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {projectOverviews.length > 0
                    ? '1 题两分钟项目介绍 + 3 题随机模块追问 + 1 题诚实边界反思，专治深挖卡壳。'
                    : '尚未配置项目 overview。请先在 self/projects/_interview-profile.json 中配置项目与 overviewFile。'}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {projectOverviews.map((p) => (
                    <button
                      key={p.slug}
                      type="button"
                      onClick={() => setStressProject(p.slug)}
                      className={`rounded-md border px-2.5 py-1 text-xs ${
                        stressProject === p.slug
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]'
                          : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {p.title}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => startDrill('project-stress')}
                disabled={projectOverviews.length === 0}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                <span>开启项目压力面 (5 题)</span>
              </button>
            </div>

            {/* Preset 3: Interview */}
            <div className="flex flex-col justify-between rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
              <div>
                <span className="rounded bg-[#E7F6EC] px-2 py-0.5 text-xs font-semibold text-[#136C3E]">
                  2026 秋招真题池
                </span>
                <h3 className="mt-2.5 text-base font-bold text-[var(--ink-primary)]">
                  AI 前端高频真题专场
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  从面经题库中按公司或考点随机抽 6 题（SSE 半包、AI 代码审查、幻觉兜底、TS 泛型）。
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {['全部', ...companyTags].map((comp) => (
                    <button
                      key={comp}
                      type="button"
                      onClick={() => setCompanyTag(comp)}
                      className={`rounded-md border px-2 py-0.5 text-xs ${
                        companyTag === comp
                          ? 'border-[#136C3E] bg-[#E7F6EC] font-semibold text-[#136C3E]'
                          : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {comp}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => startDrill('interview')}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              >
                <Play className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>抽取 6 道高频面经</span>
              </button>
            </div>

            {/* Preset 4: Full 45min */}
            <div className="flex flex-col justify-between rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
              <div>
                <span className="rounded bg-[#FEF3C7] px-2 py-0.5 text-xs font-semibold text-[#92400E]">
                  全真综合套卷
                </span>
                <h3 className="mt-2.5 text-base font-bold text-[var(--ink-primary)]">
                  45 分钟全真混合模拟
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  自动配比 2 题项目深挖 + 3 题前端/流式竞态 + 2 题 Agent/RAG/Eval 核心八股，模拟完整一面节奏。
                </p>
              </div>
              <button
                type="button"
                onClick={() => startDrill('full-45min')}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              >
                <Play className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>生成 7 题综合套卷</span>
              </button>
            </div>
          </div>

          {/* Past Sessions */}
          <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
              <History className="h-4 w-4 text-[var(--ink-secondary)]" />
              <span>近期模拟场存档 ({sessions.length})</span>
            </div>
            {sessions.length === 0 ? (
              <p className="text-xs text-[var(--ink-secondary)]">
                完成任意一场模拟后，记录会自动保存在 <code className="font-mono">.kb/interview-sessions/</code> 目录下。
              </p>
            ) : (
              <div className="divide-y divide-[var(--line-hairline)]">
                {sessions.slice(0, 10).map((s) => (
                  <details key={s.id} className="group py-2.5 text-xs">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 list-none">
                      <div>
                        <span className="font-semibold text-[var(--ink-primary)]">{s.title}</span>
                        <span className="ml-2 font-mono text-[var(--ink-secondary)]">
                          {s.completedAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[var(--ink-secondary)]">
                        <span>{s.turns.length} 题</span>
                        <span>耗时 {formatMmSs(s.totalSeconds)}</span>
                        <span className="text-[#136C3E]">
                          ✅ {s.turns.filter((t) => t.selfRating === 'strong').length}
                        </span>
                      </div>
                    </summary>
                    <div className="mt-3 space-y-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3">
                      {s.turns.map((turn, idx) => (
                        <div key={idx} className="space-y-1 border-b border-[var(--line-hairline)] pb-2 last:border-b-0 last:pb-0">
                          <div className="flex items-center justify-between font-medium text-[var(--ink-primary)]">
                            <span>
                              {idx + 1}. {turn.topic}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                              {formatMmSs(turn.durationSeconds)} ·{' '}
                              {turn.selfRating === 'strong' ? '✅' : turn.selfRating === 'partial' ? '🟡' : '🔴'}
                            </span>
                          </div>
                          {turn.userAnswer && (
                            <p className="text-[var(--ink-secondary)]">作答：{turn.userAnswer}</p>
                          )}
                          {turn.aiReviewMarkdown && (
                            <div className="rounded border border-[#C7D7FE] bg-[#F8FAFF] p-2">
                              <InterviewMarkdown content={turn.aiReviewMarkdown} />
                            </div>
                          )}
                          {turn.aiCoachMarkdown && (
                            <div className="rounded border border-[#B7E4C7] bg-[#F4FBF6] p-2">
                              <InterviewMarkdown content={turn.aiCoachMarkdown} />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
