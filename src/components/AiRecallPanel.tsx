'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Square,
  Target,
} from 'lucide-react';
import { useKb } from './KbProvider';
import { AiHistoryBar, type AiHistoryItemView } from './ai/AiHistoryBar';
import { ChatMarkdown } from './ai/ChatMarkdown';
import { ReadingLightboxProvider } from './doc/ReadingLightbox';
import { formatClientError } from '@/lib/kb/ui-meta';
import type { RevisionAiSnapshot } from '@/lib/kb/revision-queue/types';
import { parseAssistantMessage, type SynovaVerdict } from '@/lib/kb/ai-verdict';
import {
  buildQuizGenerateLabel,
  collectQuizDedupMemory,
  compareSessionsDesc,
  consumeActiveStreamMeta,
  countChatTurns,
  formatSessionTimestamp,
  QUIZ_DEDUP_LIMIT,
  resolveActiveSessionAfterDelete,
  resolveStreamFinishContext,
  shouldPersistChatTurn,
  type ActiveStreamMeta,
  type ActiveStreamMetaMap,
  type AiChatMessageRecord,
  type AiChatMode,
  type AiChatSessionRecord,
  type AiDocSessionsMap,
  type AiDocSessionsPayload,
  type AiQuizQuestionRecord,
  type AiQuizSessionRecord,
  type AiRecallMode,
} from '@/lib/kb/ai-session-state';
import {
  reconcileWeakSpots,
  resolveStoredWeakSpotKeys,
  type MatchedWeakSpot,
} from '@/lib/kb/weak-spots';
import type { KbDocDetail } from '@/lib/kb/types';

type AiTab = AiRecallMode;
type QuizQuestion = AiQuizQuestionRecord;

const QUIZ_TYPE_LABEL: Record<QuizQuestion['type'], string> = {
  concept: '概念辨析',
  tradeoff: '取舍与边界',
  scenario: '场景追问',
};

const EMPTY_DOC_SESSIONS: AiDocSessionsMap = {
  feynman: [],
  quiz: [],
  interviewer: [],
};

function messageText(message: UIMessage): string {
  return message.parts
    .filter(
      (part): part is { type: 'text'; text: string } =>
        part.type === 'text' && typeof part.text === 'string' && part.text.length > 0
    )
    .map((part) => part.text)
    .join('')
    .trim();
}

function previousUserText(messages: readonly UIMessage[], index: number): string {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') return messageText(messages[i]);
  }
  return '';
}

function shorten(text: string, max = 24): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function toUiMessages(records: readonly AiChatMessageRecord[]): UIMessage[] {
  return records.map((record) => ({
    id: record.id,
    role: record.role,
    parts: [{ type: 'text' as const, text: record.text }],
  }));
}

function toChatRecords(
  uiMessages: readonly UIMessage[],
  partialIds: ReadonlySet<string>,
  markLastAssistantPartial = false
): AiChatMessageRecord[] {
  const out: AiChatMessageRecord[] = [];
  for (const msg of uiMessages) {
    if (msg.role !== 'user' && msg.role !== 'assistant') continue;
    const text = msg.parts
      .filter(
        (part): part is { type: 'text'; text: string } =>
          part.type === 'text' && typeof part.text === 'string'
      )
      .map((part) => part.text)
      .join('');
    if (!text.trim()) continue;
    const record: AiChatMessageRecord = {
      id: msg.id,
      role: msg.role,
      text,
    };
    if (partialIds.has(msg.id)) {
      record.partial = true;
    }
    out.push(record);
  }
  if (markLastAssistantPartial && out.length > 0) {
    const last = out[out.length - 1];
    if (last.role === 'assistant') {
      last.partial = true;
    }
  }
  return out;
}

function upsertSessionRecord<
  T extends { id: string; createdAt: string; updatedAt: string },
>(list: readonly T[], session: T): T[] {
  const next = list.filter((item) => item.id !== session.id);
  next.push(session);
  next.sort(compareSessionsDesc);
  return next;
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
  const [draftByMode, setDraftByMode] = useState<Record<AiChatMode, string>>({
    feynman: '',
    interviewer: '',
  });
  const [captureBusy, setCaptureBusy] = useState(false);
  const captureLockRef = useRef(false);

  // Persisted sessions state
  const [docSessions, setDocSessions] = useState<AiDocSessionsMap>(EMPTY_DOC_SESSIONS);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState('');
  const [activeChatSessionId, setActiveChatSessionId] = useState<
    Record<AiChatMode, string | null>
  >({
    feynman: null,
    interviewer: null,
  });
  const [partialMessageIds, setPartialMessageIds] = useState<Set<string>>(() => new Set());
  const [activeQuizSessionId, setActiveQuizSessionId] = useState<string | null>(null);

  // Quick Quiz state
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState('');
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
  const loadSeqRef = useRef(0);
  const focusSignature = (focusWeakSpotKeys ?? []).join('|');

  const activeChatSessionIdRef = useRef(activeChatSessionId);
  activeChatSessionIdRef.current = activeChatSessionId;

  const partialMessageIdsRef = useRef(partialMessageIds);
  partialMessageIdsRef.current = partialMessageIds;

  const docIdRef = useRef(doc.id);
  docIdRef.current = doc.id;

  const persistedTurnFingerprintRef = useRef<Record<AiChatMode, string>>({
    feynman: '',
    interviewer: '',
  });
  const activeStreamMetaRef = useRef<ActiveStreamMetaMap>({
    feynman: null,
    interviewer: null,
  });

  const existingDocIds = useMemo(
    () => new Set((corpus?.docs ?? []).map((item) => item.id)),
    [corpus?.docs]
  );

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

  // 切换文档或定向聚焦项时重置聚焦/判定 UI 状态（切换弱点聚焦不清空当前显示的 3 题）
  useEffect(() => {
    quizSeqRef.current += 1;
    setFocusOverride(null);
    setSelectedFocusKeys(null);
    setConfirmedVerdictKeys(new Set());
    setConfirmError('');
    setQuizLoading(false);
    setQuizError('');
    setRevealedQuizIds(new Set());
    setRevealedHints(new Set());
  }, [doc.id, focusSignature]);

  const activeProvider =
    aiOverride.provider ?? aiStatus?.activeProvider ?? 'openai-compatible';
  const activeConfigured =
    Boolean(aiOverride.apiKey) ||
    Boolean(aiStatus?.providers[activeProvider]?.configured);

  const chatMode: AiChatMode =
    tab === 'interviewer' ? 'interviewer' : 'feynman';

  const transport = useMemo(
    () => new DefaultChatTransport({ api: '/api/ai/chat' }),
    []
  );

  const persistChatTurn = useCallback(
    async (
      mode: AiChatMode,
      uiMessages: readonly UIMessage[],
      meta: ActiveStreamMeta,
      options: { isAbort: boolean }
    ) => {
      const {
        docId: targetDocId,
        sessionId: targetSessionId,
        focusWeakSpotKeys: targetFocusKeys,
      } = meta;
      const records = toChatRecords(
        uiMessages,
        partialMessageIdsRef.current,
        options.isAbort
      );
      if (!shouldPersistChatTurn(records)) return;

      const last = records[records.length - 1];
      const fingerprint = `${targetDocId}::${mode}::${targetSessionId ?? 'new'}::${records.length}::${last.id}::${last.text}`;
      if (persistedTurnFingerprintRef.current[mode] === fingerprint) {
        return;
      }
      persistedTurnFingerprintRef.current[mode] = fingerprint;

      if (
        options.isAbort &&
        last.role === 'assistant' &&
        docIdRef.current === targetDocId
      ) {
        setPartialMessageIds((prev) => {
          const next = new Set(prev);
          next.add(last.id);
          return next;
        });
      }

      try {
        const res = await fetch('/api/ai/sessions', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            docId: targetDocId,
            mode,
            ...(targetSessionId ? { sessionId: targetSessionId } : {}),
            ...(targetFocusKeys && targetFocusKeys.length > 0
              ? { focusWeakSpotKeys: targetFocusKeys }
              : {}),
            messages: records,
          }),
        });
        if (!res.ok) {
          if (docIdRef.current === targetDocId) {
            persistedTurnFingerprintRef.current[mode] = '';
          }
          return;
        }
        const payload = (await res.json()) as {
          ok?: boolean;
          session?: AiChatSessionRecord;
        };
        if (!payload.ok || !payload.session) {
          if (docIdRef.current === targetDocId) {
            persistedTurnFingerprintRef.current[mode] = '';
          }
          return;
        }
        if (docIdRef.current !== targetDocId) return;
        const saved = payload.session;
        setDocSessions((prev) => ({
          ...prev,
          [mode]: upsertSessionRecord(prev[mode], saved),
        }));
        setActiveChatSessionId((prev) => ({
          ...prev,
          [mode]: saved.id,
        }));
        setSessionsError('');
      } catch {
        if (docIdRef.current === targetDocId) {
          persistedTurnFingerprintRef.current[mode] = '';
        }
      }
    },
    []
  );

  const onChatFinishRef = useRef<
    (
      mode: AiChatMode,
      boundDocId: string,
      event: {
        messages: UIMessage[];
        isAbort: boolean;
        isError: boolean;
      }
    ) => void
  >(() => {});

  onChatFinishRef.current = (mode, boundDocId, event) => {
    const meta = resolveStreamFinishContext(
      activeStreamMetaRef.current,
      mode,
      boundDocId,
      event.isError
    );
    if (!meta) return;
    void persistChatTurn(mode, event.messages, meta, {
      isAbort: event.isAbort,
    });
  };

  const boundDocId = doc.id;

  const feynmanChat = useChat({
    id: `${boundDocId}-feynman`,
    transport,
    onFinish: (event) => onChatFinishRef.current('feynman', boundDocId, event),
    onError: () => {
      consumeActiveStreamMeta(activeStreamMetaRef.current, 'feynman', boundDocId);
    },
  });

  const interviewerChat = useChat({
    id: `${boundDocId}-interviewer`,
    transport,
    onFinish: (event) =>
      onChatFinishRef.current('interviewer', boundDocId, event),
    onError: () => {
      consumeActiveStreamMeta(
        activeStreamMetaRef.current,
        'interviewer',
        boundDocId
      );
    },
  });

  const feynmanMessagesRef = useRef(feynmanChat.messages);
  feynmanMessagesRef.current = feynmanChat.messages;
  const interviewerMessagesRef = useRef(interviewerChat.messages);
  interviewerMessagesRef.current = interviewerChat.messages;

  const feynmanSetMessagesRef = useRef(feynmanChat.setMessages);
  feynmanSetMessagesRef.current = feynmanChat.setMessages;
  const interviewerSetMessagesRef = useRef(interviewerChat.setMessages);
  interviewerSetMessagesRef.current = interviewerChat.setMessages;

  // Hydrate persisted sessions whenever doc.id changes
  useEffect(() => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    persistedTurnFingerprintRef.current = { feynman: '', interviewer: '' };
    activeStreamMetaRef.current = { feynman: null, interviewer: null };
    setSessionsLoading(true);
    setSessionsError('');
    setDocSessions(EMPTY_DOC_SESSIONS);
    setActiveChatSessionId({ feynman: null, interviewer: null });
    setActiveQuizSessionId(null);
    setPartialMessageIds(new Set());
    setDraftByMode({ feynman: '', interviewer: '' });
    setRevealedHints(new Set());
    setRevealedQuizIds(new Set());
    feynmanSetMessagesRef.current([]);
    interviewerSetMessagesRef.current([]);

    const controller = new AbortController();

    fetch(`/api/ai/sessions?docId=${encodeURIComponent(doc.id)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`加载历史会话失败 (${res.status})`);
        }
        return (await res.json()) as AiDocSessionsPayload;
      })
      .then((data) => {
        if (seq !== loadSeqRef.current) return;
        const sessions = data.sessions ?? EMPTY_DOC_SESSIONS;
        const latestFeynman = sessions.feynman[0] ?? null;
        const latestInterviewer = sessions.interviewer[0] ?? null;
        const latestQuiz = sessions.quiz[0] ?? null;

        const restoredPartials = new Set<string>();
        for (const msg of latestFeynman?.messages ?? []) {
          if (msg.partial) restoredPartials.add(msg.id);
        }
        for (const msg of latestInterviewer?.messages ?? []) {
          if (msg.partial) restoredPartials.add(msg.id);
        }

        setDocSessions(sessions);
        setActiveChatSessionId({
          feynman: latestFeynman?.id ?? null,
          interviewer: latestInterviewer?.id ?? null,
        });
        setActiveQuizSessionId(latestQuiz?.id ?? null);
        setRevealedHints(new Set());
        setRevealedQuizIds(new Set());
        setPartialMessageIds(restoredPartials);
        feynmanSetMessagesRef.current(
          latestFeynman ? toUiMessages(latestFeynman.messages) : []
        );
        interviewerSetMessagesRef.current(
          latestInterviewer ? toUiMessages(latestInterviewer.messages) : []
        );
        setTab(data.defaultMode ?? 'feynman');
      })
      .catch((err) => {
        if (controller.signal.aborted || seq !== loadSeqRef.current) return;
        setSessionsError(formatClientError(err));
        setTab('feynman');
      })
      .finally(() => {
        if (seq === loadSeqRef.current) {
          setSessionsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [doc.id]);

  const activeChat = chatMode === 'interviewer' ? interviewerChat : feynmanChat;
  const { messages, sendMessage, status, stop, error } = activeChat;

  const isFeynmanStreaming =
    feynmanChat.status === 'submitted' || feynmanChat.status === 'streaming';
  const isInterviewerStreaming =
    interviewerChat.status === 'submitted' || interviewerChat.status === 'streaming';
  const isAnyStreaming = isFeynmanStreaming || isInterviewerStreaming;
  const isStreaming = status === 'submitted' || status === 'streaming';
  const isModeSwitchLocked = isAnyStreaming || quizLoading;

  const draft = draftByMode[chatMode];
  const setDraft = (value: string) => {
    setDraftByMode((prev) => ({ ...prev, [chatMode]: value }));
  };

  const captureRevision = async (snapshot: RevisionAiSnapshot, note: string) => {
    if (!onCaptureRevision || captureLockRef.current) return;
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
    if (!text || isAnyStreaming || sessionsLoading) return;
    if (!customText) setDraft('');
    const requestFocusKeys =
      focusMode && effectiveFocusKeys.length > 0
        ? [...effectiveFocusKeys]
        : undefined;
    persistedTurnFingerprintRef.current[chatMode] = '';
    activeStreamMetaRef.current[chatMode] = {
      docId: doc.id,
      sessionId: activeChatSessionIdRef.current[chatMode],
      focusWeakSpotKeys: requestFocusKeys,
    };
    await sendMessage(
      { text },
      {
        body: {
          docId: doc.id,
          mode: chatMode,
          providerConfig: aiOverride,
          ...(requestFocusKeys ? { focusWeakSpotKeys: requestFocusKeys } : {}),
        },
      }
    );
    if (requestFocusKeys) {
      void touchWeakSpots(doc.id, storedFocusKeys);
    }
  };

  const handleStopChat = async () => {
    const mode = chatMode;
    const targetDocId = doc.id;
    await stop();
    // onFinish({ isAbort: true }) is the single authoritative persistence path;
    // only fall back here if stop() settled without triggering onFinish.
    const unconsumedMeta = consumeActiveStreamMeta(
      activeStreamMetaRef.current,
      mode,
      targetDocId
    );
    if (!unconsumedMeta) return;
    const latestMessages =
      mode === 'interviewer'
        ? interviewerMessagesRef.current
        : feynmanMessagesRef.current;
    await persistChatTurn(mode, latestMessages, unconsumedMeta, {
      isAbort: true,
    });
  };

  const handleSelectChatSession = (mode: AiChatMode, sessionId: string) => {
    if (isAnyStreaming || sessionsLoading) return;
    const found = docSessions[mode].find((s) => s.id === sessionId);
    if (!found) return;
    setActiveChatSessionId((prev) => ({ ...prev, [mode]: found.id }));
    setPartialMessageIds((prev) => {
      const next = new Set(prev);
      for (const msg of found.messages) {
        if (msg.partial) next.add(msg.id);
      }
      return next;
    });
    const chat = mode === 'interviewer' ? interviewerChat : feynmanChat;
    chat.clearError();
    chat.setMessages(toUiMessages(found.messages));
    persistedTurnFingerprintRef.current[mode] = '';
  };

  const handleNewChat = (mode: AiChatMode) => {
    if (isAnyStreaming || sessionsLoading) return;
    setActiveChatSessionId((prev) => ({ ...prev, [mode]: null }));
    const chat = mode === 'interviewer' ? interviewerChat : feynmanChat;
    chat.clearError();
    chat.setMessages([]);
    persistedTurnFingerprintRef.current[mode] = '';
  };

  const handleDeleteChatSession = async (
    mode: AiChatMode,
    sessionId: string
  ): Promise<boolean> => {
    if (isAnyStreaming || sessionsLoading) return false;
    try {
      const res = await fetch(
        `/api/ai/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: 'DELETE',
        }
      );
      if (!res.ok) {
        setSessionsError(`删除历史记录失败 (${res.status})`);
        return false;
      }

      const currentList = docSessions[mode];
      const nextList = currentList.filter((s) => s.id !== sessionId);
      const prevActive = activeChatSessionId[mode];
      const nextActiveId = resolveActiveSessionAfterDelete(
        currentList,
        prevActive,
        sessionId
      );

      setDocSessions((prev) => ({
        ...prev,
        [mode]: nextList,
      }));
      setActiveChatSessionId((prev) => ({
        ...prev,
        [mode]: nextActiveId,
      }));

      if (prevActive === sessionId) {
        const chat = mode === 'interviewer' ? interviewerChat : feynmanChat;
        chat.clearError();
        const nextSession = nextList.find((s) => s.id === nextActiveId) ?? null;
        chat.setMessages(nextSession ? toUiMessages(nextSession.messages) : []);
        persistedTurnFingerprintRef.current[mode] = '';
      }
      setSessionsError('');
      return true;
    } catch (err) {
      setSessionsError(formatClientError(err));
      return false;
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
        session?: AiQuizSessionRecord;
        error?: string;
      };
      if (!res.ok || !data.questions || !data.session) {
        throw new Error(data.error || '生成题目失败');
      }
      if (seq !== quizSeqRef.current) return;
      const savedSession = data.session;
      setDocSessions((prev) => ({
        ...prev,
        quiz: upsertSessionRecord(prev.quiz, savedSession),
      }));
      setActiveQuizSessionId(savedSession.id);
      setRevealedQuizIds(new Set());
      setRevealedHints(new Set());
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

  const handleSelectQuizSession = (sessionId: string) => {
    if (quizLoading || sessionsLoading) return;
    setActiveQuizSessionId(sessionId);
    setRevealedHints(new Set());
    setRevealedQuizIds(new Set());
    setQuizError('');
  };

  const handleDeleteQuizSession = async (sessionId: string): Promise<boolean> => {
    if (quizLoading || sessionsLoading) return false;
    try {
      const res = await fetch(
        `/api/ai/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: 'DELETE',
        }
      );
      if (!res.ok) {
        setSessionsError(`删除快测历史失败 (${res.status})`);
        return false;
      }

      const currentList = docSessions.quiz;
      const nextList = currentList.filter((s) => s.id !== sessionId);
      const nextActiveId = resolveActiveSessionAfterDelete(
        currentList,
        activeQuizSessionId,
        sessionId
      );
      setDocSessions((prev) => ({
        ...prev,
        quiz: nextList,
      }));
      setActiveQuizSessionId(nextActiveId);
      if (activeQuizSessionId === sessionId) {
        setRevealedHints(new Set());
        setRevealedQuizIds(new Set());
      }
      setSessionsError('');
      return true;
    } catch (err) {
      setSessionsError(formatClientError(err));
      return false;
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

  const modeChatSessions = docSessions[chatMode];
  const currentChatActiveId = activeChatSessionId[chatMode];
  const currentChatActiveIndex = modeChatSessions.findIndex(
    (s) => s.id === currentChatActiveId
  );
  const currentChatSession =
    currentChatActiveIndex >= 0 ? modeChatSessions[currentChatActiveIndex] : null;

  const chatHistoryItems: AiHistoryItemView[] = useMemo(
    () =>
      modeChatSessions.map((session, idx) => ({
        id: session.id,
        title: session.title,
        updatedLabel: formatSessionTimestamp(session.updatedAt),
        metaLabel: `${countChatTurns(session.messages)} 轮`,
        isLatest: idx === 0,
        isFocused: Boolean(session.focusWeakSpotKeys?.length),
      })),
    [modeChatSessions]
  );

  const chatContextStrip = sessionsLoading ? (
    <div className="truncate text-[11px] text-[var(--ink-secondary)]">
      正在从知识库加载历史会话…
    </div>
  ) : currentChatSession && currentChatActiveIndex === 0 ? (
    <div className="truncate text-[11px] text-[var(--ink-secondary)]">
      最近一次 · {formatSessionTimestamp(currentChatSession.updatedAt)} ·{' '}
      {countChatTurns(currentChatSession.messages)} 轮
    </div>
  ) : currentChatSession && currentChatActiveIndex > 0 ? (
    <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--bg-tint)] px-2 py-1 text-[11px] text-[var(--ink-primary)]">
      <span className="min-w-0 truncate">
        回看旧对话 · {formatSessionTimestamp(currentChatSession.updatedAt)}
        （续聊将更新为最近一次）
      </span>
      <button
        type="button"
        disabled={isAnyStreaming}
        onClick={() => {
          const latest = modeChatSessions[0];
          if (latest) handleSelectChatSession(chatMode, latest.id);
        }}
        className="shrink-0 font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-50"
      >
        回到最近
      </button>
    </div>
  ) : modeChatSessions.length > 0 ? (
    <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--ink-secondary)]">
      <span className="min-w-0 truncate">新对话草稿 · 首轮完成后自动保存</span>
      <button
        type="button"
        disabled={isAnyStreaming}
        onClick={() => {
          const latest = modeChatSessions[0];
          if (latest) handleSelectChatSession(chatMode, latest.id);
        }}
        className="shrink-0 font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-50"
      >
        回到最近
      </button>
    </div>
  ) : (
    <div className="truncate text-[11px] text-[var(--ink-secondary)]">
      {chatMode === 'feynman'
        ? '试着用自己的话讲一遍，AI 帮你挑漏洞'
        : '结合 1 跳关联项目做真实面试追问'}
    </div>
  );

  const quizSessions = docSessions.quiz;
  const activeQuizIndex = quizSessions.findIndex(
    (s) => s.id === activeQuizSessionId
  );
  const activeQuizSession =
    activeQuizIndex >= 0 ? quizSessions[activeQuizIndex] : null;
  const displayedQuestions = activeQuizSession?.questions ?? [];
  const totalQuizQuestionCount = useMemo(
    () => quizSessions.reduce((sum, s) => sum + s.questions.length, 0),
    [quizSessions]
  );
  const quizDedupCount = useMemo(
    () => collectQuizDedupMemory(quizSessions, QUIZ_DEDUP_LIMIT).length,
    [quizSessions]
  );

  const quizHistoryItems: AiHistoryItemView[] = useMemo(
    () =>
      quizSessions.map((session, idx) => ({
        id: session.id,
        title: session.title,
        updatedLabel: formatSessionTimestamp(session.updatedAt),
        metaLabel: `${session.questions.length} 题`,
        isLatest: idx === 0,
        isFocused: Boolean(session.focusWeakSpotKeys?.length),
      })),
    [quizSessions]
  );

  const quizDedupBadge = (
    <span
      title="服务端自动带本篇文档现存历史题干与题型避重（最多 30 题，已删除记录不计入）"
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
        totalQuizQuestionCount === 0
          ? 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
          : 'border-blue-200 bg-[var(--accent-soft)] text-blue-800'
      }`}
    >
      {totalQuizQuestionCount === 0 ? (
        <span>首次出题</span>
      ) : (
        <>
          <Brain className="h-3 w-3 shrink-0" />
          <span>
            {totalQuizQuestionCount >= QUIZ_DEDUP_LIMIT
              ? `避重上限 ${QUIZ_DEDUP_LIMIT} 题`
              : `避重记忆 ${quizDedupCount} 题`}
          </span>
        </>
      )}
    </span>
  );

  const quizContextStrip = sessionsLoading ? (
    <div className="truncate text-[11px] text-[var(--ink-secondary)]">
      正在从知识库加载快测历史…
    </div>
  ) : activeQuizSession && activeQuizIndex === 0 ? (
    <div className="truncate text-[11px] text-[var(--ink-secondary)]">
      最近一套 · {formatSessionTimestamp(activeQuizSession.updatedAt)} ·{' '}
      {activeQuizSession.questions.length} 题
      {activeQuizSession.focusWeakSpotKeys?.length ? ' · 弱点聚焦' : ''}
    </div>
  ) : activeQuizSession && activeQuizIndex > 0 ? (
    <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--bg-tint)] px-2 py-1 text-[11px] text-[var(--ink-primary)]">
      <span className="min-w-0 truncate">
        回看旧题 · {formatSessionTimestamp(activeQuizSession.updatedAt)} ·{' '}
        {activeQuizSession.questions.length} 题
        {activeQuizSession.focusWeakSpotKeys?.length ? ' · 弱点聚焦' : ''}
      </span>
      <button
        type="button"
        disabled={quizLoading}
        onClick={() => {
          const latest = quizSessions[0];
          if (latest) handleSelectQuizSession(latest.id);
        }}
        className="shrink-0 font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-50"
      >
        回到最近
      </button>
    </div>
  ) : (
    <div className="truncate text-[11px] text-[var(--ink-secondary)]">
      基于文档与 1 跳关联节点生成 3 道主动回忆自测题
    </div>
  );

  const quizHasFocus = focusMode && effectiveFocusKeys.length > 0;
  const quizGenerateLabel = buildQuizGenerateLabel({
    loading: quizLoading,
    focusMode: quizHasFocus,
    dedupCount: quizDedupCount,
  });

  const focusBar = focusMode ? (
    <div className="mb-3 shrink-0 rounded-lg border border-amber-200 bg-amber-50/80 p-2.5 text-xs text-amber-900">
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
        className="mb-3 flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
      >
        <Target className="h-3.5 w-3.5" />
        <span>进入弱点聚焦（{activeMatches.length}）</span>
      </button>
    )
  );

  return (
    <ReadingLightboxProvider
      currentRelPath={doc.relPath}
      existingDocIds={existingDocIds}
    >
    <div className="flex h-full min-w-0 flex-col overflow-x-hidden">
      {/* Mode Selector */}
      <div className="mb-3 grid shrink-0 grid-cols-3 gap-1 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-xs font-medium">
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
            disabled={isModeSwitchLocked && tab !== item.id}
            title={
              isModeSwitchLocked && tab !== item.id
                ? '正在生成中，请稍候或先停止后再切换模式'
                : undefined
            }
            onClick={() => {
              if (isModeSwitchLocked) return;
              setTab(item.id);
            }}
            className={`rounded-md py-1.5 transition disabled:cursor-not-allowed disabled:opacity-50 ${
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
        <div className="mb-3 min-w-0 shrink-0 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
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
          <div className="mb-3 shrink-0 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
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

      {sessionsError && (
        <div className="mb-2 shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          {sessionsError}
        </div>
      )}

      {focusBar}

      {tab === 'quiz' ? (
        <div className="flex min-h-[380px] min-w-0 flex-1 flex-col">
          <AiHistoryBar
            items={quizHistoryItems}
            activeId={activeQuizSessionId}
            loading={sessionsLoading}
            disabled={quizLoading}
            disabledReason="出题期间暂不可切换历史套题"
            emptyPopoverText="当前文档暂无快测历史记录"
            deleteConfirmPrompt="删除后不再计入避重记忆，确认？"
            popoverAriaLabel="3 题快测历史套题列表"
            onSelect={handleSelectQuizSession}
            onDelete={handleDeleteQuizSession}
            rightSlot={quizDedupBadge}
            contextStrip={quizContextStrip}
          />

          <button
            type="button"
            disabled={quizLoading || sessionsLoading}
            onClick={() => void handleGenerateQuiz()}
            className="mb-2.5 flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {quizLoading ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <Brain className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">{quizGenerateLabel}</span>
          </button>

          {quizError && (
            <div className="mb-2.5 max-h-36 shrink-0 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 break-words [overflow-wrap:anywhere]">
              {quizError}
            </div>
          )}

          <div className="min-h-0 min-w-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto pr-0.5">
            {sessionsLoading ? (
              <div className="space-y-2.5 py-1" aria-label="正在加载快测历史">
                <div className="h-24 animate-pulse rounded-lg bg-[var(--bg-tint)]" />
                <div className="h-24 animate-pulse rounded-lg bg-[var(--bg-tint)]" />
                <div className="h-24 animate-pulse rounded-lg bg-[var(--bg-tint)]" />
              </div>
            ) : displayedQuestions.length === 0 ? (
              <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-8 text-center text-xs text-[var(--ink-secondary)]">
                当前文档暂无快测记录。点击上方按钮立即生成 3 题，生成后自动保存至知识库历史。
              </div>
            ) : (
              displayedQuestions.map((q, idx) => {
                const showAnswer = revealedQuizIds.has(q.id);
                const showHint = revealedHints.has(q.id);
                return (
                  <div
                    key={`${activeQuizSession?.id ?? 'quiz'}-${q.id}-${idx}`}
                    className="min-w-0 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-xs break-words [overflow-wrap:anywhere]"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800">
                        Q{idx + 1} · {QUIZ_TYPE_LABEL[q.type]}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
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
                            {captureBusy ? '沉淀中…' : '沉淀为备注'}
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

                    <div className="min-w-0 font-medium text-[var(--ink-primary)]">
                      <ChatMarkdown
                        content={q.question}
                        currentRelPath={doc.relPath}
                        existingDocIds={existingDocIds}
                      />
                    </div>

                    {showHint && (
                      <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
                        <ChatMarkdown
                          content={`**提示：** ${q.hint}`}
                          currentRelPath={doc.relPath}
                          existingDocIds={existingDocIds}
                          variant="inline"
                        />
                      </div>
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
                          <li key={i} className="flex min-w-0 items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                            <div className="min-w-0 flex-1">
                              <ChatMarkdown
                                content={kp}
                                currentRelPath={doc.relPath}
                                existingDocIds={existingDocIds}
                                variant="inline"
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-[380px] min-w-0 flex-1 flex-col">
          <AiHistoryBar
            items={chatHistoryItems}
            activeId={currentChatActiveId}
            loading={sessionsLoading}
            disabled={isAnyStreaming}
            disabledReason="流式输出期间暂不可切换会话"
            emptyPopoverText="当前文档在此模式下暂无历史记录"
            deleteConfirmPrompt="确认永久删除这条记录？"
            popoverAriaLabel="本模式历史对话列表"
            onSelect={(id) => handleSelectChatSession(chatMode, id)}
            onDelete={(id) => handleDeleteChatSession(chatMode, id)}
            rightSlot={
              <button
                type="button"
                disabled={
                  isAnyStreaming ||
                  sessionsLoading ||
                  (currentChatActiveId === null && messages.length === 0)
                }
                onClick={() => handleNewChat(chatMode)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--accent-primary)] transition hover:border-blue-200 hover:bg-[var(--accent-soft)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Plus className="h-3 w-3" />
                <span>新对话</span>
              </button>
            }
            contextStrip={chatContextStrip}
          />

          <div className="min-h-0 min-w-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
            {sessionsLoading ? (
              <div className="space-y-2.5 py-1" aria-label="正在加载历史会话">
                <div className="ml-8 h-12 animate-pulse rounded-lg bg-[var(--bg-tint)]" />
                <div className="mr-4 h-24 animate-pulse rounded-lg bg-[var(--bg-tint)]" />
                <div className="mr-8 h-14 animate-pulse rounded-lg bg-[var(--bg-tint)]" />
              </div>
            ) : messages.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-[var(--ink-secondary)]">
                  {focusMode && effectiveFocusKeys.length > 0
                    ? `已自动注入《${doc.title}》与 ${effectiveFocusKeys.length} 个聚焦卡壳点上下文。`
                    : `已自动注入《${doc.title}》及 1 跳关联节点上下文。`}
                </p>
                <button
                  type="button"
                  disabled={isAnyStreaming}
                  onClick={() =>
                    void handleGenerateStarter(chatMode, handleSend)
                  }
                  className="mt-3 rounded-lg border border-blue-200 bg-white px-3 py-1.5 font-medium text-blue-800 hover:bg-[var(--accent-soft)] disabled:opacity-50"
                >
                  {chatMode === 'feynman'
                    ? '开始费曼抽测（请先听我讲）'
                    : '让面试官先出第 1 题'}
                </button>
              </div>
            ) : (
              messages.map((m, messageIndex) => {
                if (m.role === 'user') {
                  const userText = m.parts
                    .map((part) => (part.type === 'text' ? part.text : ''))
                    .join('');
                  return (
                    <div
                      key={m.id}
                      data-bubble-role="user"
                      className="ml-4 min-w-0 rounded-lg border border-blue-200 bg-[var(--accent-soft)] px-3 py-2 text-[var(--ink-primary)] break-words [overflow-wrap:anywhere]"
                    >
                      <div className="mb-1 text-[10px] font-semibold text-blue-800/85">
                        我
                      </div>
                      <ChatMarkdown
                        content={userText}
                        currentRelPath={doc.relPath}
                        existingDocIds={existingDocIds}
                        variant="user"
                      />
                    </div>
                  );
                }

                const raw = m.parts
                  .map((part) => (part.type === 'text' ? part.text : ''))
                  .join('');
                const parsed = parseAssistantMessage(raw);
                const isPartialMsg = partialMessageIds.has(m.id);
                const isStreamingThisMsg =
                  isStreaming && messageIndex === messages.length - 1;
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
                  (effectiveFocusKeys.includes(verdictMatch!.currentKey) ||
                    effectiveFocusKeys.includes(parsed.verdict.weakSpotKey)) &&
                  !confirmedVerdictKeys.has(parsed.verdict.weakSpotKey) &&
                  !isStreaming;
                const showMissing =
                  parsed.verdict &&
                  parsed.verdict.verdict !== 'pass' &&
                  !isStreaming;

                return (
                  <div
                    key={m.id}
                    data-bubble-role="assistant"
                    className="mr-2 min-w-0 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--ink-primary)] break-words [overflow-wrap:anywhere]"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold text-[var(--ink-secondary)]">
                      <span>{chatMode === 'feynman' ? '费曼听众' : 'AI 面试官'}</span>
                      {isStreamingThisMsg ? (
                        <span className="font-medium text-[var(--accent-primary)]">
                          流式生成中…
                        </span>
                      ) : isPartialMsg ? (
                        <span className="rounded border border-amber-200 bg-amber-50 px-1 text-[10px] font-medium text-amber-800">
                          已中断并保留
                        </span>
                      ) : null}
                    </div>
                    <ChatMarkdown
                      content={parsed.text}
                      currentRelPath={doc.relPath}
                      existingDocIds={existingDocIds}
                      streaming={isStreamingThisMsg}
                    />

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

                    {onCaptureRevision && !isStreamingThisMsg ? (
                      <button
                        type="button"
                        onClick={() => {
                          const answer = parsed.text;
                          const question = previousUserText(
                            messages,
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
                        {captureBusy ? '沉淀中…' : '沉淀为备注'}
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          {confirmError && (
            <div className="mt-2 shrink-0 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              {confirmError}
            </div>
          )}

          {error && (
            <div className="mt-2 flex max-h-36 min-w-0 shrink-0 items-start gap-1.5 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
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
            className="mt-2.5 flex shrink-0 gap-1.5"
          >
            <textarea
              rows={2}
              value={draft}
              disabled={isStreaming || sessionsLoading}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                focusMode
                  ? '先口述当前卡壳项的核心机制与边界（支持 Markdown，Enter 发送，Shift+Enter 换行）…'
                  : '输入你的复述或回答（支持 Markdown，Enter 发送，Shift+Enter 换行）…'
              }
              className="min-w-0 flex-1 resize-none rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-60"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={() => void handleStopChat()}
                className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100"
                title="停止生成并保留已输出正文"
              >
                <Square className="h-3.5 w-3.5" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim() || sessionsLoading || isAnyStreaming}
                className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-3 text-white hover:bg-blue-800 disabled:opacity-45"
                title="发送"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </form>
        </div>
      )}
    </div>
    </ReadingLightboxProvider>
  );
}

function handleGenerateStarter(
  mode: AiChatMode,
  send: (text: string) => Promise<void>
) {
  return send(
    mode === 'feynman'
      ? '我想刚学完这篇笔记，请你用费曼模式引导我复述核心原理和关键取舍。'
      : '请结合这篇笔记与我关联的项目背景，向我提出第一个有深度的面试追问。'
  );
}
