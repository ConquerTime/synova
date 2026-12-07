'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  Eye,
  Loader2,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Square,
  Target,
} from 'lucide-react';
import { useKb } from './KbProvider';
import { formatClientError } from '@/lib/kb/ui-meta';
import type { RevisionAiSnapshot } from '@/lib/kb/revision-queue/types';
import { parseAssistantMessage, type SynovaVerdict } from '@/lib/kb/ai-verdict';
import {
  reconcileWeakSpots,
  resolveStoredWeakSpotKeys,
  type MatchedWeakSpot,
} from '@/lib/kb/weak-spots';
import type { KbDocDetail } from '@/lib/kb/types';

type AiTab = 'feynman' | 'quiz' | 'interviewer';

interface QuizQuestion {
  id: string;
  type: 'concept' | 'tradeoff' | 'scenario';
  question: string;
  hint: string;
  keyPoints: string[];
  weakSpotKey?: string;
  weakSpotTitle?: string;
}

const QUIZ_TYPE_LABEL: Record<QuizQuestion['type'], string> = {
  concept: '概念辨析',
  tradeoff: '取舍与边界',
  scenario: '场景追问',
};

type MessageLike = { role: string; parts: Array<{ type: string; text?: string }> };

function messageText(message: MessageLike): string {
  return message.parts
    .filter((part) => part.type === 'text' && part.text)
    .map((part) => part.text)
    .join('\n')
    .trim();
}

function previousUserText(messages: MessageLike[], index: number): string {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') return messageText(messages[i]);
  }
  return '';
}

function shorten(text: string, max = 24): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export function AiRecallPanel({
  doc,
  focusWeakSpotKeys,
  onWeakSpotResolved,
  onCaptureRevision,
}: {
  doc: KbDocDetail;
  /** `/review` 抽屉传入的定向聚焦 key；为空时按文档未消红弱点自动进入聚焦。 */
  focusWeakSpotKeys?: string[];
  onWeakSpotResolved?: (storedKey: string) => void;
  onCaptureRevision?: (
    snapshot: RevisionAiSnapshot,
    note: string
  ) => void | Promise<void>;
}) {
  const {
    corpus,
    aiStatus,
    aiStatusError,
    refreshAiStatus,
    aiOverride,
    setSettingsOpen,
    resolveWeakSpot,
    touchWeakSpots,
  } = useKb();
  const [tab, setTab] = useState<AiTab>('feynman');
  const [draft, setDraft] = useState('');
  const [captureBusy, setCaptureBusy] = useState(false);
  const captureLockRef = useRef(false);

  // Quick Quiz state
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState('');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [revealedQuizIds, setRevealedQuizIds] = useState<Set<string>>(() => new Set());
  const [revealedHints, setRevealedHints] = useState<Set<string>>(() => new Set());

  // 弱点聚焦状态
  const [focusOverride, setFocusOverride] = useState<boolean | null>(null);
  const [selectedFocusKeys, setSelectedFocusKeys] = useState<string[] | null>(null);
  const [confirmedVerdictKeys, setConfirmedVerdictKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [confirmPendingKey, setConfirmPendingKey] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState('');
  const quizSeqRef = useRef(0);
  const focusSignature = (focusWeakSpotKeys ?? []).join('|');

  useEffect(() => {
    // 切换文档或定向聚焦项时，废弃在途出题请求并清空上一篇的题目/揭示状态。
    quizSeqRef.current += 1;
    setFocusOverride(null);
    setSelectedFocusKeys(null);
    setConfirmedVerdictKeys(new Set());
    setConfirmError('');
    setQuizLoading(false);
    setQuizError('');
    setQuestions([]);
    setRevealedQuizIds(new Set());
    setRevealedHints(new Set());
  }, [doc.id, focusSignature]);

  const weakSpots = corpus?.reviewState.docs[doc.id]?.weakSpots;
  const activeMatches = useMemo(
    () =>
      reconcileWeakSpots(
        doc.headingGroups,
        doc.mermaidBlocks,
        weakSpots
      ).matched,
    [doc.headingGroups, doc.mermaidBlocks, weakSpots]
  );

  const autoFocusKeys = activeMatches.map((match) => match.currentKey);
  const providedFocusKeys = (focusWeakSpotKeys ?? []).filter(Boolean);
  const validFocusKeys = new Set([
    ...doc.headingGroups.map((group) => group.key),
    ...doc.mermaidBlocks.map((block) => block.weakSpotKey),
  ]);
  const defaultFocusKeys = (
    providedFocusKeys.length > 0 ? providedFocusKeys : autoFocusKeys
  ).filter((key) => validFocusKeys.has(key));
  const effectiveFocusKeys = (selectedFocusKeys ?? defaultFocusKeys).filter(
    (key) => validFocusKeys.has(key)
  );
  const focusMode =
    focusOverride ??
    (providedFocusKeys.length > 0 || activeMatches.length > 0);
  const storedFocusKeys = resolveStoredWeakSpotKeys(
    activeMatches,
    effectiveFocusKeys
  );

  // 用户手动进入/切出弱点聚焦时，也清空旧的全篇快测题，避免模式错配。
  useEffect(() => {
    quizSeqRef.current += 1;
    setQuizLoading(false);
    setQuizError('');
    setQuestions([]);
    setRevealedQuizIds(new Set());
    setRevealedHints(new Set());
  }, [focusMode]);

  const activeProvider =
    aiOverride.provider ?? aiStatus?.activeProvider ?? 'openai-compatible';
  const activeConfigured =
    Boolean(aiOverride.apiKey) ||
    Boolean(aiStatus?.providers[activeProvider]?.configured);

  const chatMode: 'feynman' | 'interviewer' =
    tab === 'interviewer' ? 'interviewer' : 'feynman';

  const transport = useMemo(
    () => new DefaultChatTransport({ api: '/api/ai/chat' }),
    []
  );

  const { messages, sendMessage, status, stop, error, setMessages } = useChat({
    id: `${doc.id}-${chatMode}`,
    transport,
  });

  const isStreaming = status === 'submitted' || status === 'streaming';

  const captureRevision = async (snapshot: RevisionAiSnapshot, note: string) => {
    if (!onCaptureRevision || captureLockRef.current) return;
    // Ref-based synchronous lock: a rapid double click cannot create two items
    // before React commits the busy state.
    captureLockRef.current = true;
    setCaptureBusy(true);
    try {
      await onCaptureRevision(snapshot, note);
    } finally {
      captureLockRef.current = false;
      setCaptureBusy(false);
    }
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? draft).trim();
    if (!text || isStreaming) return;
    if (!customText) setDraft('');
    await sendMessage(
      { text },
      {
        body: {
          docId: doc.id,
          mode: chatMode,
          providerConfig: aiOverride,
          ...(focusMode && effectiveFocusKeys.length > 0
            ? { focusWeakSpotKeys: effectiveFocusKeys }
            : {}),
        },
      }
    );
    if (focusMode && effectiveFocusKeys.length > 0) {
      void touchWeakSpots(doc.id, storedFocusKeys);
    }
  };

  const handleGenerateQuiz = async () => {
    const seq = quizSeqRef.current + 1;
    quizSeqRef.current = seq;
    setQuizLoading(true);
    setQuizError('');
    setRevealedQuizIds(new Set());
    setRevealedHints(new Set());
    try {
      const res = await fetch('/api/ai/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docId: doc.id,
          providerConfig: aiOverride,
          ...(focusMode && effectiveFocusKeys.length > 0
            ? { focusWeakSpotKeys: effectiveFocusKeys }
            : {}),
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const raw = await res.text().catch(() => '');
        throw new Error(raw || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        questions?: QuizQuestion[];
        error?: string;
      };
      if (!res.ok || !data.questions) {
        throw new Error(data.error || '生成题目失败');
      }
      if (seq !== quizSeqRef.current) return;
      setQuestions(data.questions);
      if (focusMode && storedFocusKeys.length > 0) {
        void touchWeakSpots(doc.id, storedFocusKeys);
      }
    } catch (err) {
      if (seq === quizSeqRef.current) {
        setQuizError(formatClientError(err));
      }
    } finally {
      if (seq === quizSeqRef.current) {
        setQuizLoading(false);
      }
    }
  };

  const focusTitleFor = (key: string): string => {
    const match = activeMatches.find(
      (item) => item.currentKey === key || item.key === key
    );
    return match?.title ?? key;
  };

  const handleConfirmVerdict = async (
    verdict: SynovaVerdict,
    match: MatchedWeakSpot
  ) => {
    if (confirmPendingKey) return;
    setConfirmPendingKey(verdict.weakSpotKey);
    setConfirmError('');
    try {
      await resolveWeakSpot(doc.id, match.key, 'ai');
      setConfirmedVerdictKeys((prev) => {
        const next = new Set(prev);
        next.add(verdict.weakSpotKey);
        return next;
      });
      onWeakSpotResolved?.(match.key);
    } catch (err) {
      setConfirmError(
        err instanceof Error ? err.message : '确认消红失败'
      );
    } finally {
      setConfirmPendingKey(null);
    }
  };

  const enterFocus = () => {
    setFocusOverride(true);
    setSelectedFocusKeys(
      activeMatches.length > 0 ? activeMatches.map((item) => item.currentKey) : null
    );
  };

  const exitFocus = () => {
    setFocusOverride(false);
    setSelectedFocusKeys(null);
  };

  const focusBar = focusMode ? (
    <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50/80 p-2.5 text-xs text-amber-900">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 font-medium">
            <Target className="h-3.5 w-3.5" />
            <span>弱点聚焦</span>
            <span className="rounded bg-amber-200/70 px-1 py-px text-[10px]">
              {effectiveFocusKeys.length} 项
            </span>
          </div>
          {effectiveFocusKeys.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {effectiveFocusKeys.slice(0, 6).map((key) => (
                <span
                  key={key}
                  className="max-w-full truncate rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px] text-amber-900"
                  title={key}
                >
                  {focusTitleFor(key)}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-amber-800">
              当前文档已无未消红卡壳点，本次将按全篇抽测。
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={exitFocus}
          className="shrink-0 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
        >
          切回全篇抽测
        </button>
      </div>
    </div>
  ) : (
    activeMatches.length > 0 && (
      <button
        type="button"
        onClick={enterFocus}
        className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
      >
        <Target className="h-3.5 w-3.5" />
        <span>进入弱点聚焦（{activeMatches.length}）</span>
      </button>
    )
  );

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden">
      {/* Mode Selector */}
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-xs font-medium">
        {(
          [
            { id: 'feynman', label: '费曼听众' },
            { id: 'quiz', label: '3 题快测' },
            { id: 'interviewer', label: '面试官' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-md py-1.5 transition ${
              tab === item.id
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {aiStatusError ? (
        <div className="mb-3 min-w-0 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
              {aiStatusError}
            </span>
            <button
              type="button"
              onClick={() => void refreshAiStatus()}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-red-300 bg-white px-2 py-0.5 font-medium text-red-800 hover:bg-red-100"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试</span>
            </button>
          </div>
        </div>
      ) : (
        !activeConfigured && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 flex-1 break-words">
                尚未检测到 {activeProvider === 'anthropic' ? 'Anthropic' : 'OpenAI 兼容'} API Key。
              </span>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 font-medium text-amber-900 hover:bg-amber-100"
              >
                <Settings className="h-3 w-3" />
                <span>配置</span>
              </button>
            </div>
          </div>
        )
      )}

      {focusBar}

      {tab === 'quiz' ? (
        <div className="min-w-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
          <button
            type="button"
            disabled={quizLoading}
            onClick={() => void handleGenerateQuiz()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {quizLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{focusMode ? '围绕卡壳点出题中…' : '基于文档与关联项目出题中…'}</span>
              </>
            ) : (
              <>
                <Brain className="h-3.5 w-3.5" />
                <span>
                  {questions.length > 0
                    ? '重新生成 3 题'
                    : focusMode
                      ? '围绕卡壳点生成 3 题'
                      : '围绕当前知识生成 3 题'}
                </span>
              </>
            )}
          </button>

          {quizError && (
            <div className="max-h-36 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 break-words [overflow-wrap:anywhere]">
              {quizError}
            </div>
          )}

          {questions.map((q, idx) => {
            const showAnswer = revealedQuizIds.has(q.id);
            const showHint = revealedHints.has(q.id);
            return (
              <div
                key={q.id}
                className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-xs"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800">
                    Q{idx + 1} · {QUIZ_TYPE_LABEL[q.type]}
                  </span>
                  <span className="flex items-center gap-2">
                    {onCaptureRevision ? (
                      <button
                        type="button"
                        onClick={() =>
                          void captureRevision(
                            { question: q.question, critique: q.keyPoints.join('\n') },
                            `沉淀快测题「${shorten(q.question)}」的疑点与补充`
                          )
                        }
                        disabled={captureBusy}
                        className="text-[11px] font-medium text-violet-700 hover:underline disabled:opacity-50"
                      >
                        {captureBusy ? '沉淀中…' : '沉淀为修订项'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedHints((prev) => {
                          const n = new Set(prev);
                          if (n.has(q.id)) n.delete(q.id);
                          else n.add(q.id);
                          return n;
                        })
                      }
                      className="text-[11px] text-[var(--ink-secondary)] hover:text-blue-700"
                    >
                      {showHint ? '收起提示' : '查看提示'}
                    </button>
                  </span>
                </div>

                {(q.weakSpotTitle || q.weakSpotKey) && (
                  <div className="mb-1.5 inline-flex max-w-full items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
                    <Target className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      卡壳项 · {q.weakSpotTitle ?? q.weakSpotKey}
                    </span>
                  </div>
                )}

                <p className="font-medium leading-relaxed text-[var(--ink-primary)] break-words">
                  {q.question}
                </p>

                {showHint && (
                  <p className="mt-2 rounded bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900 break-words">
                    提示：{q.hint}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setRevealedQuizIds((prev) => {
                      const n = new Set(prev);
                      if (n.has(q.id)) n.delete(q.id);
                      else n.add(q.id);
                      return n;
                    })
                  }
                  className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                >
                  <Eye className="h-3 w-3" />
                  <span>{showAnswer ? '隐藏得分要点' : '核对参考要点'}</span>
                </button>

                {showAnswer && (
                  <ul className="mt-2 space-y-1 border-t border-[var(--line-hairline)] pt-2 text-[11px] text-slate-700">
                    {q.keyPoints.map((kp, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                        <span className="min-w-0 flex-1 break-words">{kp}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex min-h-[380px] min-w-0 flex-1 flex-col">
          <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--ink-secondary)]">
            <span className="truncate">
              {chatMode === 'feynman'
                ? '试着用自己的话讲一遍，AI 帮你挑漏洞'
                : '结合 1 跳关联项目做真实面试追问'}
            </span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="shrink-0 hover:text-[var(--ink-primary)]"
              >
                清空对话
              </button>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2.5 overflow-y-auto rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
            {messages.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-[var(--ink-secondary)]">
                  {focusMode && effectiveFocusKeys.length > 0
                    ? `已自动注入《${doc.title}》与 ${effectiveFocusKeys.length} 个聚焦卡壳点上下文。`
                    : `已自动注入《${doc.title}》及 1 跳关联节点上下文。`}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void handleGenerateStarter(chatMode, handleSend)
                  }
                  className="mt-3 rounded-lg border border-blue-200 bg-white px-3 py-1.5 font-medium text-blue-800 hover:bg-blue-50"
                >
                  {chatMode === 'feynman'
                    ? '开始费曼抽测（请先听我讲）'
                    : '让面试官先出第 1 题'}
                </button>
              </div>
            ) : (
              messages.map((m, messageIndex) => {
                if (m.role === 'user') {
                  return (
                    <div
                      key={m.id}
                      className="ml-4 min-w-0 rounded-lg bg-blue-600 px-3 py-2 leading-relaxed text-white break-words [overflow-wrap:anywhere]"
                    >
                      <div className="mb-0.5 text-[10px] opacity-70">我</div>
                      <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {m.parts.map((part, idx) =>
                          part.type === 'text' ? (
                            <span key={idx}>{part.text}</span>
                          ) : null
                        )}
                      </div>
                    </div>
                  );
                }

                const raw = m.parts
                  .map((part) => (part.type === 'text' ? part.text : ''))
                  .join('');
                const parsed = parseAssistantMessage(raw);
                const verdictMatch = parsed.verdict
                  ? activeMatches.find(
                      (item) =>
                        item.currentKey === parsed.verdict!.weakSpotKey ||
                        item.key === parsed.verdict!.weakSpotKey
                    )
                  : undefined;
                const canConfirm =
                  parsed.verdict?.verdict === 'pass' &&
                  Boolean(verdictMatch) &&
                  effectiveFocusKeys.includes(parsed.verdict.weakSpotKey) &&
                  !confirmedVerdictKeys.has(parsed.verdict.weakSpotKey) &&
                  !isStreaming;
                const showMissing =
                  parsed.verdict &&
                  parsed.verdict.verdict !== 'pass' &&
                  !isStreaming;

                return (
                  <div
                    key={m.id}
                    className="mr-2 min-w-0 rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 leading-relaxed text-[var(--ink-primary)] break-words [overflow-wrap:anywhere]"
                  >
                    <div className="mb-0.5 text-[10px] opacity-70">
                      {chatMode === 'feynman' ? '费曼听众' : 'AI 面试官'}
                    </div>
                    <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      {parsed.text}
                    </div>

                    {canConfirm && parsed.verdict && verdictMatch && (
                      <button
                        type="button"
                        disabled={confirmPendingKey === parsed.verdict.weakSpotKey}
                        onClick={() =>
                          void handleConfirmVerdict(parsed.verdict!, verdictMatch)
                        }
                        className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                      >
                        {confirmPendingKey === parsed.verdict.weakSpotKey ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        <span>✅ AI 判定已答通 · 确认消红</span>
                      </button>
                    )}

                    {showMissing && parsed.verdict && (
                      <details className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
                        <summary className="cursor-pointer font-medium">
                          AI 判定：{parsed.verdict.verdict === 'partial' ? '部分答通' : '尚未答通'}
                          {parsed.verdict.reason ? ` · ${parsed.verdict.reason}` : ''}
                        </summary>
                        {parsed.verdict.missingPoints.length > 0 && (
                          <ul className="mt-1 list-disc space-y-0.5 pl-4">
                            {parsed.verdict.missingPoints.map((point, idx) => (
                              <li key={idx}>{point}</li>
                            ))}
                          </ul>
                        )}
                      </details>
                    )}

                    {onCaptureRevision ? (
                      <button
                        type="button"
                        onClick={() => {
                          // Use parsed visible text so hidden SYNOVA_VERDICT
                          // protocol markers never enter the revision snapshot.
                          const answer = parsed.text;
                          const question = previousUserText(
                            messages as unknown as MessageLike[],
                            messageIndex
                          );
                          void captureRevision(
                            { question, answer },
                            `沉淀「${shorten(question || answer)}」的盲区与补充`
                          );
                        }}
                        disabled={captureBusy}
                        className="mt-1.5 text-[11px] font-medium text-violet-700 hover:underline disabled:opacity-50"
                      >
                        {captureBusy ? '沉淀中…' : '沉淀为修订项'}
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          {confirmError && (
            <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              {confirmError}
            </div>
          )}

          {error && (
            <div className="mt-2 flex max-h-36 min-w-0 items-start gap-1.5 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                {formatClientError(error)}
              </span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="mt-2.5 flex gap-1.5"
          >
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                focusMode
                  ? '先口述当前卡壳项的核心机制与边界（Enter 发送，Shift+Enter 换行）…'
                  : '输入你的复述或回答（Enter 发送，Shift+Enter 换行）…'
              }
              className="min-w-0 flex-1 resize-none rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-2 text-xs text-[var(--ink-primary)] focus:border-blue-600 focus:outline-none"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={() => void stop()}
                className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 px-3 text-red-700 hover:bg-red-100"
                title="停止生成"
              >
                <Square className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim()}
                className="inline-flex items-center justify-center rounded-lg bg-[var(--accent-primary)] px-3 text-white hover:bg-blue-800 disabled:opacity-45"
                title="发送"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </form>
        </div>
      )}
    </div>
  );
}

function handleGenerateStarter(
  mode: 'feynman' | 'interviewer',
  send: (text: string) => Promise<void>
) {
  return send(
    mode === 'feynman'
      ? '我想刚学完这篇笔记，请你用费曼模式引导我复述核心原理和关键取舍。'
      : '请结合这篇笔记与我关联的项目背景，向我提出第一个有深度的面试追问。'
  );
}