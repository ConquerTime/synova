import { parseAssistantMessage } from './ai-verdict';

export type AiRecallMode = 'feynman' | 'quiz' | 'interviewer';
export type AiChatMode = 'feynman' | 'interviewer';
export type AiQuizQuestionType = 'concept' | 'tradeoff' | 'scenario';

export interface AiChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  partial?: boolean;
}

export interface AiQuizQuestionRecord {
  id: string;
  type: AiQuizQuestionType;
  question: string;
  hint: string;
  keyPoints: string[];
  weakSpotKey?: string;
  weakSpotTitle?: string;
}

export interface AiChatSessionRecord {
  version: 1;
  id: string;
  docId: string;
  mode: AiChatMode;
  title: string;
  createdAt: string;
  updatedAt: string;
  focusWeakSpotKeys?: string[];
  messages: AiChatMessageRecord[];
}

export interface AiQuizSessionRecord {
  version: 1;
  id: string;
  docId: string;
  mode: 'quiz';
  title: string;
  createdAt: string;
  updatedAt: string;
  focusWeakSpotKeys?: string[];
  questions: AiQuizQuestionRecord[];
}

export type AiSessionRecord = AiChatSessionRecord | AiQuizSessionRecord;

export interface AiDocSessionsMap {
  feynman: AiChatSessionRecord[];
  quiz: AiQuizSessionRecord[];
  interviewer: AiChatSessionRecord[];
}

export interface AiDocSessionsPayload {
  ok: true;
  docId: string;
  defaultMode: AiRecallMode;
  quizDedupCount: number;
  sessions: AiDocSessionsMap;
}

export interface QuizDedupItem {
  type: AiQuizQuestionType;
  question: string;
}

export interface ActiveStreamMeta {
  docId: string;
  sessionId: string | null;
  focusWeakSpotKeys?: string[];
}

export type ActiveStreamMetaMap = Record<AiChatMode, ActiveStreamMeta | null>;

export const QUIZ_DEDUP_LIMIT = 30;
export const SAFE_AI_SESSION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/;

const VALID_QUIZ_TYPES = new Set<AiQuizQuestionType>(['concept', 'tradeoff', 'scenario']);
const FALLBACK_ISO = new Date(0).toISOString();

export function isSafeAiSessionId(id: unknown): id is string {
  return typeof id === 'string' && SAFE_AI_SESSION_ID_RE.test(id);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeIsoTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function normalizeFocusKeys(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out.length > 0 ? out : undefined;
}

export function stripCompactMarkdown(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateTitle(text: string, maxLen = 48): string {
  const clean = stripCompactMarkdown(text);
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
}

export function deriveChatSessionTitle<T extends { role: string; text: string }>(
  messages: readonly T[],
  mode?: AiChatMode
): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.text.trim().length > 0);
  if (firstUser) {
    const derived = truncateTitle(firstUser.text);
    if (derived) return derived;
  }
  const firstAny = messages.find((m) => m.text.trim().length > 0);
  if (firstAny) {
    const derived = truncateTitle(parseAssistantMessage(firstAny.text).text);
    if (derived) return derived;
  }
  return mode === 'interviewer' ? '面试追问记录' : '费曼抽测记录';
}

export function deriveQuizSessionTitle(
  questions: Array<{ question: string }>
): string {
  const first = questions.find((q) => q.question.trim().length > 0);
  if (first) {
    const derived = truncateTitle(first.question);
    if (derived) return derived;
  }
  return '3 题快测';
}

function extractLegacyMessageText(rawMsg: Record<string, unknown>): string {
  if (typeof rawMsg.text === 'string') return rawMsg.text;
  if (typeof rawMsg.content === 'string') return rawMsg.content;
  if (Array.isArray(rawMsg.parts)) {
    return rawMsg.parts
      .filter(
        (part): part is { type: string; text: string } =>
          isPlainRecord(part) && part.type === 'text' && typeof part.text === 'string'
      )
      .map((part) => part.text)
      .join('');
  }
  return '';
}

function normalizeChatMessages(raw: unknown): AiChatMessageRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: AiChatMessageRecord[] = [];
  raw.forEach((item, idx) => {
    if (!isPlainRecord(item)) return;
    if (item.role !== 'user' && item.role !== 'assistant') return;
    const text = extractLegacyMessageText(item);
    if (!text.trim()) return;
    const id =
      typeof item.id === 'string' && item.id.trim().length > 0
        ? item.id.trim()
        : `msg-${idx + 1}`;
    const record: AiChatMessageRecord = {
      id,
      role: item.role,
      text,
    };
    if (item.partial === true) {
      record.partial = true;
    }
    out.push(record);
  });
  return out;
}

function normalizeQuizQuestions(raw: unknown): AiQuizQuestionRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: AiQuizQuestionRecord[] = [];
  raw.forEach((item, idx) => {
    if (!isPlainRecord(item)) return;
    if (typeof item.question !== 'string' || !item.question.trim()) return;
    const id =
      typeof item.id === 'string' && item.id.trim().length > 0
        ? item.id.trim()
        : `q-${idx + 1}`;
    const type: AiQuizQuestionType =
      typeof item.type === 'string' && VALID_QUIZ_TYPES.has(item.type as AiQuizQuestionType)
        ? (item.type as AiQuizQuestionType)
        : 'concept';
    const hint = typeof item.hint === 'string' ? item.hint : '';
    const keyPoints = Array.isArray(item.keyPoints)
      ? item.keyPoints.filter((kp): kp is string => typeof kp === 'string' && kp.trim().length > 0)
      : [];
    const record: AiQuizQuestionRecord = {
      id,
      type,
      question: item.question,
      hint,
      keyPoints,
    };
    if (typeof item.weakSpotKey === 'string' && item.weakSpotKey.trim()) {
      record.weakSpotKey = item.weakSpotKey.trim();
    }
    if (typeof item.weakSpotTitle === 'string' && item.weakSpotTitle.trim()) {
      record.weakSpotTitle = item.weakSpotTitle.trim();
    }
    out.push(record);
  });
  return out;
}

/**
 * Tolerantly normalizes a persisted JSON session record (including legacy/partial shapes).
 * Returns null if required identity/content invariants cannot be satisfied.
 */
export function normalizeAiSessionRecord(
  raw: unknown,
  fallbackId?: string
): AiSessionRecord | null {
  if (!isPlainRecord(raw)) return null;

  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  const id = rawId || (typeof fallbackId === 'string' ? fallbackId.trim() : '');
  if (!isSafeAiSessionId(id)) return null;

  const docId = typeof raw.docId === 'string' ? raw.docId.trim() : '';
  if (!docId) return null;

  const mode = raw.mode;
  if (mode !== 'feynman' && mode !== 'quiz' && mode !== 'interviewer') {
    return null;
  }

  const parsedUpdated = normalizeIsoTimestamp(raw.updatedAt);
  const parsedCreated = normalizeIsoTimestamp(raw.createdAt);
  const createdAt = parsedCreated ?? parsedUpdated ?? FALLBACK_ISO;
  const updatedAt = parsedUpdated ?? parsedCreated ?? FALLBACK_ISO;
  const focusWeakSpotKeys = normalizeFocusKeys(raw.focusWeakSpotKeys);
  const rawTitle = typeof raw.title === 'string' ? raw.title.trim() : '';

  if (mode === 'quiz') {
    const questions = normalizeQuizQuestions(raw.questions);
    if (questions.length === 0) return null;
    const record: AiQuizSessionRecord = {
      version: 1,
      id,
      docId,
      mode: 'quiz',
      title: rawTitle || deriveQuizSessionTitle(questions),
      createdAt,
      updatedAt,
      questions,
    };
    if (focusWeakSpotKeys) record.focusWeakSpotKeys = focusWeakSpotKeys;
    return record;
  }

  const messages = normalizeChatMessages(raw.messages);
  if (messages.length === 0) return null;
  const record: AiChatSessionRecord = {
    version: 1,
    id,
    docId,
    mode,
    title: rawTitle || deriveChatSessionTitle(messages, mode),
    createdAt,
    updatedAt,
    messages,
  };
  if (focusWeakSpotKeys) record.focusWeakSpotKeys = focusWeakSpotKeys;
  return record;
}

function toEpochMs(iso: string): number {
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? 0 : ts;
}

export function compareSessionsDesc(
  a: { updatedAt: string; createdAt: string; id: string },
  b: { updatedAt: string; createdAt: string; id: string }
): number {
  const updDiff = toEpochMs(b.updatedAt) - toEpochMs(a.updatedAt);
  if (updDiff !== 0) return updDiff;
  const createdDiff = toEpochMs(b.createdAt) - toEpochMs(a.createdAt);
  if (createdDiff !== 0) return createdDiff;
  return b.id.localeCompare(a.id);
}

export function resolveDefaultRecallTab(sessions: AiDocSessionsMap): AiRecallMode {
  const candidates: Array<{ mode: AiRecallMode; ts: number; order: number }> = [];
  const modes: AiRecallMode[] = ['feynman', 'quiz', 'interviewer'];

  modes.forEach((mode, order) => {
    const list = sessions[mode];
    if (!list || list.length === 0) return;
    const newest = list.reduce((best, item) =>
      compareSessionsDesc(item, best) < 0 ? item : best
    );
    candidates.push({ mode, ts: toEpochMs(newest.updatedAt), order });
  });

  if (candidates.length === 0) return 'feynman';
  candidates.sort((a, b) => (b.ts !== a.ts ? b.ts - a.ts : a.order - b.order));
  return candidates[0].mode;
}

export function resolveActiveSessionAfterDelete<T extends { id: string }>(
  sessions: readonly T[],
  activeId: string | null,
  deletedId: string
): string | null {
  const remaining = sessions.filter((s) => s.id !== deletedId);
  if (activeId !== deletedId) {
    return activeId;
  }
  return remaining[0]?.id ?? null;
}

export function shouldPersistChatTurn<T extends { role: string; text: string }>(
  messages: readonly T[]
): boolean {
  if (messages.length < 2) return false;
  const hasUser = messages.some((m) => m.role === 'user' && m.text.trim().length > 0);
  if (!hasUser) return false;
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'assistant') return false;
  return parseAssistantMessage(last.text).text.trim().length > 0;
}

export function collectQuizDedupMemory(
  quizSessions: readonly AiQuizSessionRecord[],
  limit = QUIZ_DEDUP_LIMIT
): QuizDedupItem[] {
  if (limit <= 0 || quizSessions.length === 0) return [];
  const sorted = [...quizSessions].sort(compareSessionsDesc);
  const items: QuizDedupItem[] = [];
  for (const session of sorted) {
    for (const q of session.questions) {
      const cleanQuestion = q.question.trim();
      if (!cleanQuestion) continue;
      items.push({ type: q.type, question: cleanQuestion });
      if (items.length >= limit) return items;
    }
  }
  return items;
}

export function buildQuizGenerateLabel(options: {
  loading: boolean;
  focusMode: boolean;
  dedupCount: number;
}): string {
  const { loading, focusMode, dedupCount } = options;
  if (loading) {
    return dedupCount > 0
      ? `出题中（已带 ${dedupCount} 道历史题干与题型避重）…`
      : focusMode
        ? '围绕卡壳点出题中…'
        : '基于文档与关联项目出题中…';
  }
  if (dedupCount === 0) {
    return focusMode ? '围绕卡壳点生成 3 题' : '围绕当前知识生成 3 题';
  }
  return focusMode
    ? `围绕卡壳点生成新 3 题（避开已有 ${dedupCount} 题）`
    : `生成新 3 题（避开已有 ${dedupCount} 题）`;
}

export function formatSessionTimestamp(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((todayStart - targetStart) / 86_400_000);

  if (dayDiff === 0) return `今天 ${hh}:${mm}`;
  if (dayDiff === 1) return `昨天 ${hh}:${mm}`;

  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${month}-${day} ${hh}:${mm}`;
}

export function countChatTurns(messages: ReadonlyArray<{ role: string }>): number {
  const userTurns = messages.filter((m) => m.role === 'user').length;
  return Math.max(1, userTurns);
}

/**
 * Consumes the immutable stream context captured when a chat request started.
 * Returns null without mutating another document's active stream metadata if
 * no metadata exists or its docId does not match the chat instance's boundDocId.
 */
export function consumeActiveStreamMeta(
  store: ActiveStreamMetaMap,
  mode: AiChatMode,
  boundDocId: string
): ActiveStreamMeta | null {
  const meta = store[mode];
  if (!meta || meta.docId !== boundDocId) {
    return null;
  }
  store[mode] = null;
  return meta;
}

/**
 * Resolves and consumes the stream persistence context inside `onFinish`.
 * Cross-document aborts (meta.docId !== boundDocId) are ignored safely;
 * errored streams release their matching metadata without persisting.
 */
export function resolveStreamFinishContext(
  store: ActiveStreamMetaMap,
  mode: AiChatMode,
  boundDocId: string,
  isError: boolean
): ActiveStreamMeta | null {
  const meta = consumeActiveStreamMeta(store, mode, boundDocId);
  if (!meta || isError) {
    return null;
  }
  return meta;
}
