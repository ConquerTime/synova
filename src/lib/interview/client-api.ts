import { formatClientError } from '@/lib/kb/ui-meta';
import type { AiRuntimeOverride } from '@/lib/kb/types';
import type {
  InterviewCorpusPayload,
  InterviewReviewState,
  MasteryStatus,
  MockSession,
  ProjectOverview,
} from './types';
import type { AiFollowUpTurn } from './ai-prompts';

export async function fetchInterviewCorpus(): Promise<InterviewCorpusPayload> {
  const res = await fetch('/api/interview/corpus', { cache: 'no-store' });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `加载面试语料失败 (${res.status})`));
  }
  return res.json() as Promise<InterviewCorpusPayload>;
}

export async function updateInterviewCardProgress(payload: {
  cardId: string;
  status: MasteryStatus;
  notes?: string;
  durationSeconds?: number;
}): Promise<InterviewReviewState> {
  const res = await fetch('/api/interview/progress/card', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `保存卡片进度失败 (${res.status})`));
  }
  const data = (await res.json()) as { state: InterviewReviewState };
  return data.state;
}

export async function recordInterviewRehearsal(payload: {
  scriptId: string;
  durationSeconds?: number;
  targetSeconds?: number;
  mode?: 'read' | 'skeleton' | 'cloze';
  checkedHooks?: string[];
  hardSegmentIds?: string[];
  logRun?: boolean;
}): Promise<InterviewReviewState> {
  const res = await fetch('/api/interview/progress/rehearsal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `记录排练数据失败 (${res.status})`));
  }
  const data = (await res.json()) as { state: InterviewReviewState };
  return data.state;
}

export async function fetchInterviewSessions(): Promise<MockSession[]> {
  const res = await fetch('/api/interview/sessions', { cache: 'no-store' });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `读取历史模拟记录失败 (${res.status})`));
  }
  const data = (await res.json()) as { sessions: MockSession[] };
  return data.sessions;
}

export async function saveInterviewSession(session: MockSession): Promise<MockSession> {
  const res = await fetch('/api/interview/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(session),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `保存模拟场记录失败 (${res.status})`));
  }
  const data = (await res.json()) as { session: MockSession };
  return data.session;
}

async function streamInterviewAiEndpoint(
  endpoint: string,
  payload: unknown,
  onDelta: (delta: string) => void
): Promise<void> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `AI 服务请求失败 (${res.status})`));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const msg = JSON.parse(line.slice(5).trim()) as {
        delta?: string;
        done?: boolean;
        error?: string;
      };
      if (msg.error) throw new Error(msg.error);
      if (msg.delta) onDelta(msg.delta);
    }
  }
}

export interface StreamInterviewReviewInput {
  question: string;
  referenceAnswer: string;
  userAnswer: string;
  projectOverview?: ProjectOverview;
  followUpHistory?: AiFollowUpTurn[];
  followUpUserReply?: string;
  providerConfig?: AiRuntimeOverride;
}

export interface StreamInterviewCoachInput {
  question: string;
  referenceAnswer: string;
  userAnswer: string;
  projectOverview?: ProjectOverview;
  aiReviewMarkdown?: string;
  followUpHistory?: AiFollowUpTurn[];
  providerConfig?: AiRuntimeOverride;
}

export async function streamInterviewAiReview(
  payload: StreamInterviewReviewInput,
  onDelta: (delta: string) => void
): Promise<void> {
  return streamInterviewAiEndpoint('/api/interview/ai/review', payload, onDelta);
}

export async function streamInterviewAiCoach(
  payload: StreamInterviewCoachInput,
  onDelta: (delta: string) => void
): Promise<void> {
  return streamInterviewAiEndpoint('/api/interview/ai/coach', payload, onDelta);
}
