import { formatClientError } from '@/lib/kb/ui-meta';
import type { AiRuntimeOverride } from '@/lib/kb/types';
import type {
  AckStudioAssetDriftInput,
  AddStudioFlywheelItemInput,
  DeleteStudioFlywheelItemInput,
  PublishGateReport,
  RecordStudioRehearsalInput,
  StudioAuditResponse,
  StudioCorpusPayload,
  StudioHandoffResponse,
  StudioL3AuditRecord,
  StudioL3AuditSseEvent,
  StudioOpenWorkspaceResponse,
  StudioPackRequest,
  StudioPackResponse,
  StudioStateFile,
  StudioStateMutationInput,
  StudioStateMutationResponse,
  UpdateStudioFlywheelItemInput,
  UpdateStudioPublishChannelInput,
  WorkspaceOpenApp,
  WorkspaceTarget,
} from './types';

export type {
  AckStudioAssetDriftInput,
  AddStudioFlywheelItemInput,
  DeleteStudioFlywheelItemInput,
  RecordStudioRehearsalInput,
  StudioStateMutationInput,
  StudioStateMutationResponse,
  UpdateStudioFlywheelItemInput,
  UpdateStudioPublishChannelInput,
};

export class StudioPackApiError extends Error {
  readonly status: number;
  readonly data?: Partial<StudioPackResponse> & { error?: string; code?: string };

  constructor(
    message: string,
    status: number,
    data?: Partial<StudioPackResponse> & { error?: string; code?: string }
  ) {
    super(message);
    this.name = 'StudioPackApiError';
    this.status = status;
    this.data = data;
  }
}

export async function fetchStudioCorpus(): Promise<StudioCorpusPayload> {
  const res = await fetch('/api/studio/corpus', { cache: 'no-store' });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `加载创作中台语料失败 (${res.status})`));
  }
  return res.json() as Promise<StudioCorpusPayload>;
}

export async function postStudioState(
  input: StudioStateMutationInput
): Promise<StudioStateMutationResponse> {
  const res = await fetch('/api/studio/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store',
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `更新 Studio 状态失败 (${res.status})`));
  }
  return res.json() as Promise<StudioStateMutationResponse>;
}

export async function runStudioAudit(
  slug: string,
  mode: 'l1_l2' = 'l1_l2'
): Promise<StudioAuditResponse> {
  const res = await fetch('/api/studio/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ slug, mode }),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `执行安检门扫描失败 (${res.status})`));
  }
  return res.json() as Promise<StudioAuditResponse>;
}

export interface StreamStudioL3AuditInput {
  slug: string;
  providerConfig?: AiRuntimeOverride;
  onDelta?: (delta: string) => void;
}

export interface StreamStudioL3AuditResult {
  record: StudioL3AuditRecord;
  l3Audit: StudioL3AuditRecord;
  state?: StudioStateFile;
  gate?: PublishGateReport;
}

function parseStudioL3SseLine(rawLine: string): StudioL3AuditSseEvent | null {
  const line = rawLine.trim();
  if (!line.startsWith('data:')) return null;
  return JSON.parse(line.slice(5).trim()) as StudioL3AuditSseEvent;
}

export async function streamStudioL3Audit(
  input: StreamStudioL3AuditInput
): Promise<StreamStudioL3AuditResult> {
  const res = await fetch('/api/studio/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({
      slug: input.slug,
      mode: 'l3',
      providerConfig: input.providerConfig,
    }),
  });
  if (!res.ok || !res.body) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `执行 Gate 3 AI 语义审计失败 (${res.status})`));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let finalEvent: StudioL3AuditSseEvent | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const msg = parseStudioL3SseLine(line);
      if (!msg) continue;
      if (msg.error) throw new Error(msg.error);
      if (msg.delta) input.onDelta?.(msg.delta);
      if (msg.done) finalEvent = msg;
    }
  }

  if (buf.trim()) {
    const msg = parseStudioL3SseLine(buf);
    if (msg) {
      if (msg.error) throw new Error(msg.error);
      if (msg.delta) input.onDelta?.(msg.delta);
      if (msg.done) finalEvent = msg;
    }
  }

  const record = finalEvent?.l3Audit ?? finalEvent?.record;
  if (!record) {
    throw new Error('Gate 3 AI 语义审计流式响应未返回最终归档结论');
  }

  return {
    record,
    l3Audit: record,
    state: finalEvent?.state,
    gate: finalEvent?.gate,
  };
}

export interface StudioL3SessionArchivePayload {
  relPath: string;
  rawMarkdown: string;
  id: string | null;
  slug: string | null;
  timestamp: string | null;
}

export async function fetchStudioL3SessionArchive(
  relPath: string
): Promise<StudioL3SessionArchivePayload> {
  const res = await fetch(`/api/studio/session?relPath=${encodeURIComponent(relPath)}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `读取归档会话报告失败 (${res.status})`));
  }
  return res.json() as Promise<StudioL3SessionArchivePayload>;
}

export async function syncStudioHandoff(
  slug: string,
  action: 'init_and_sync' | 'refresh' = 'init_and_sync'
): Promise<StudioHandoffResponse> {
  const res = await fetch('/api/studio/handoff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ slug, action }),
  });

  if (res.ok || res.status === 404 || res.status === 409) {
    const raw = await res.text().catch(() => '');
    try {
      const parsed = JSON.parse(raw) as StudioHandoffResponse;
      if (parsed.ok || parsed.unmounted || parsed.blocked) {
        return parsed;
      }
    } catch {
      // fall through to throw formatted error
    }
    throw new Error(formatClientError(raw || `工作区交接同步失败 (${res.status})`));
  }

  const raw = await res.text().catch(() => '');
  throw new Error(formatClientError(raw || `工作区交接同步失败 (${res.status})`));
}

export async function openStudioWorkspace(params: {
  slug: string;
  target: WorkspaceTarget;
  app: WorkspaceOpenApp;
}): Promise<StudioOpenWorkspaceResponse> {
  const res = await fetch('/api/studio/open-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({
      slug: params.slug,
      target: params.target,
      app: params.app,
    }),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new Error(formatClientError(raw || `唤起外部工作区失败 (${res.status})`));
  }
  return res.json() as Promise<StudioOpenWorkspaceResponse>;
}

export function buildStudioMediaUrl(slug: string, relPath: string): string {
  const encodedSegments = relPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg));
  return `/api/studio/media/${encodeURIComponent(slug)}/${encodedSegments.join('/')}`;
}

export async function packStudioContext(
  payload: StudioPackRequest
): Promise<StudioPackResponse> {
  const res = await fetch('/api/studio/pack', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let parsed: (Partial<StudioPackResponse> & { error?: string; code?: string }) | undefined;
    try {
      parsed = JSON.parse(raw) as Partial<StudioPackResponse> & {
        error?: string;
        code?: string;
      };
    } catch {
      parsed = undefined;
    }
    const msg = formatClientError(
      parsed?.error || raw || `执行 Gate 0 预脱敏组包失败 (${res.status})`
    );
    throw new StudioPackApiError(msg, res.status, parsed);
  }
  return res.json() as Promise<StudioPackResponse>;
}
