'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { formatClientError, OPEN_MODE_META } from '@/lib/kb/ui-meta';
import { setReadingRouteKbRoot } from '@/lib/kb/reading-route';
import { getRouteProgressStore } from '@/lib/kb/route-progress-store';
import type { KbSettingsPayload, KbSettingsRequest, KbSettingsResponse } from '@/lib/kb/kb-settings-types';
import type {
  RevisionCreateInput,
  RevisionItemView,
  RevisionQueueResponse,
  RevisionTransitionInput,
} from '@/lib/kb/revision-queue/types';
import {
  canSendToOrca,
  ORCA_HANDOFF_BOT_STORAGE_KEY,
  resolveSelectedOrcaBot,
  type OrcaBot,
  type OrcaHandoffKind,
} from '@/lib/kb/revision-queue/orca-handoff';
import type {
  AiRuntimeOverride,
  AiStatusPayload,
  DocReviewRecord,
  DocStatus,
  FsrsRatingKey,
  KbCorpusResponse,
  LearningDocUpdateInput,
  LearningStateFile,
  LocalOpenMode,
  PlanProgressUpdateInput,
  WeakSpotMarkInput,
  WeakSpotResolvedBy,
} from '@/lib/kb/types';

const AI_CONFIG_STORAGE_KEY = 'second-brain-ai-config-v1';
const OPEN_MODE_STORAGE_KEY = 'second-brain-open-mode-v1';
const VALID_OPEN_MODES = new Set<LocalOpenMode>(['file', 'cursor', 'orca', 'vscode']);

interface KbContextValue {
  corpus: KbCorpusResponse | null;
  loading: boolean;
  error: string;
  sseConnected: boolean;
  syncNotice: string;
  aiStatus: AiStatusPayload | null;
  aiStatusError: string;
  refreshAiStatus: () => Promise<void>;
  aiOverride: AiRuntimeOverride;
  setAiOverride: (next: AiRuntimeOverride) => void;
  openMode: LocalOpenMode;
  setOpenMode: (mode: LocalOpenMode) => void;
  paletteOpen: boolean;
  setPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  settingsOpen: boolean;
  setSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  refreshCorpus: (notice?: string) => Promise<void>;
  learningState: LearningStateFile | null;
  refreshLearning: () => Promise<void>;
  updateDocLearning: (input: LearningDocUpdateInput) => Promise<{ enrolled: boolean }>;
  updatePlanProgress: (input: PlanProgressUpdateInput) => Promise<void>;
  kbSettings: KbSettingsPayload | null;
  kbSettingsError: string;
  refreshKbSettings: () => Promise<void>;
  setKbRoot: (input: KbSettingsRequest) => Promise<KbSettingsPayload>;
  rateDoc: (docId: string, rating: FsrsRatingKey, note?: string) => Promise<void>;
  setDocStatus: (docId: string, status: DocStatus) => Promise<void>;
  markWeakSpot: (
    docId: string,
    input: WeakSpotMarkInput
  ) => Promise<DocReviewRecord | null>;
  resolveWeakSpot: (
    docId: string,
    key: string,
    resolvedBy: WeakSpotResolvedBy
  ) => Promise<DocReviewRecord | null>;
  touchWeakSpots: (
    docId: string,
    keys: string[]
  ) => Promise<DocReviewRecord | null>;
  cleanupWeakSpots: (
    docId: string,
    keys: string[]
  ) => Promise<DocReviewRecord | null>;
  openLocalFile: (
    relPath: string,
    options?: { reveal?: boolean; mode?: LocalOpenMode } | boolean
  ) => Promise<void>;
  revisionQueue: RevisionQueueResponse | null;
  revisionQueueLoading: boolean;
  revisionQueueError: string;
  refreshRevisionQueue: () => Promise<void>;
  createRevisionItem: (
    input: RevisionCreateInput
  ) => Promise<{ item: RevisionItemView; deduped: boolean }>;
  transitionRevision: (
    id: string,
    transition: RevisionTransitionInput
  ) => Promise<RevisionItemView>;
  clearClosedRevisions: () => Promise<number>;
  copyHandoffPrompt: (ids?: string[], status?: 'open' | 'active') => Promise<string>;
  copyStudyContext: (ids?: string[]) => Promise<string>;
  orcaHandoffAvailable: boolean;
  orcaHandoffBots: OrcaBot[];
  orcaHandoffError: string;
  orcaSelectedBot: string | null;
  setOrcaSelectedBot: (name: string) => void;
  refreshOrcaHandoff: () => Promise<void>;
  sendToOrca: (input: {
    kind: OrcaHandoffKind;
    ids: string[];
  }) => Promise<{ title: string; count: number }>;
  queueDrawerOpen: boolean;
  queueDrawerFilter: {
    relPath?: string;
    itemId?: string;
    kindFilter?: 'all' | 'study' | 'revision';
  } | null;
  openQueueDrawer: (filter?: {
    relPath?: string;
    itemId?: string;
    kindFilter?: 'all' | 'study' | 'revision';
  }) => void;
  closeQueueDrawer: () => void;
}

const KbContext = createContext<KbContextValue | null>(null);

export function KbProvider({ children }: { children: React.ReactNode }) {
  const [corpus, setCorpus] = useState<KbCorpusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sseConnected, setSseConnected] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [aiStatus, setAiStatus] = useState<AiStatusPayload | null>(null);
  const [aiStatusError, setAiStatusError] = useState('');
  const [aiOverride, setAiOverrideState] = useState<AiRuntimeOverride>({});
  const [openMode, setOpenModeState] = useState<LocalOpenMode>('file');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [kbSettings, setKbSettings] = useState<KbSettingsPayload | null>(null);
  const [kbSettingsError, setKbSettingsError] = useState('');
  const [learningState, setLearningState] = useState<LearningStateFile | null>(null);
  const [revisionQueue, setRevisionQueue] = useState<RevisionQueueResponse | null>(null);
  const [revisionQueueLoading, setRevisionQueueLoading] = useState(true);
  const [revisionQueueError, setRevisionQueueError] = useState('');
  const [orcaHandoffAvailable, setOrcaHandoffAvailable] = useState(false);
  const [orcaHandoffBots, setOrcaHandoffBots] = useState<OrcaBot[]>([]);
  const [orcaHandoffError, setOrcaHandoffError] = useState('');
  const [orcaBotsLoaded, setOrcaBotsLoaded] = useState(false);
  const [orcaSelectedBot, setOrcaSelectedBotState] = useState<string | null>(null);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [queueDrawerFilter, setQueueDrawerFilter] = useState<{
    relPath?: string;
    itemId?: string;
    kindFilter?: 'all' | 'study' | 'revision';
  } | null>(null);

  const flashNotice = useCallback((msg: string) => {
    setSyncNotice(msg);
    window.setTimeout(() => {
      setSyncNotice((curr) => (curr === msg ? '' : curr));
    }, 3500);
  }, []);

  const refreshCorpus = useCallback(
    async (notice?: string) => {
      try {
        const res = await fetch('/api/kb', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as KbCorpusResponse;
        setCorpus(data);
        setLearningState(data.learningState ?? null);
        // 存储键按 kbRoot 命名空间隔离：切换后必须让 route store 从新键
        // 重载，不能让上一个 KB 的路线进度残留在快照里。
        if (setReadingRouteKbRoot(data.kbRoot)) {
          getRouteProgressStore().refresh();
        }
        setError('');
        if (notice) flashNotice(notice);
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载知识库失败');
      } finally {
        setLoading(false);
      }
    },
    [flashNotice]
  );

  const refreshLearning = useCallback(async () => {
    try {
      const res = await fetch('/api/learning', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { learningState?: LearningStateFile };
      if (data.learningState) setLearningState(data.learningState);
    } catch {
      // 学习态增量刷新失败不阻塞其余工作台；下一次 SSE 或手动刷新会重试。
    }
  }, []);

  const updateDocLearning = useCallback(
    async (input: LearningDocUpdateInput) => {
      const res = await fetch('/api/learning/doc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = (await res.json().catch(() => ({}))) as {
        learningState?: LearningStateFile;
        enrolled?: boolean;
        message?: string;
      };
      if (!res.ok || !data.learningState) {
        throw new Error(data.message || `更新学习进度失败（HTTP ${res.status}）`);
      }
      setLearningState(data.learningState);
      return { enrolled: Boolean(data.enrolled) };
    },
    []
  );

  const updatePlanProgress = useCallback(async (input: PlanProgressUpdateInput) => {
    const res = await fetch('/api/learning/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as {
      learningState?: LearningStateFile;
      message?: string;
    };
    if (!res.ok || !data.learningState) {
      throw new Error(data.message || `更新学习计划失败（HTTP ${res.status}）`);
    }
    setLearningState(data.learningState);
  }, []);

  const refreshRevisionQueue = useCallback(async () => {
    try {
      const res = await fetch('/api/revision-queue?includeClosed=1', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        const raw = await res.text().catch(() => '');
        throw new Error(raw || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as RevisionQueueResponse;
      setRevisionQueue(data);
      setRevisionQueueError('');
    } catch (err) {
      setRevisionQueueError(formatClientError(err));
    } finally {
      setRevisionQueueLoading(false);
    }
  }, []);

  const openQueueDrawer = useCallback((filter?: {
    relPath?: string;
    itemId?: string;
    kindFilter?: 'all' | 'study' | 'revision';
  }) => {
    setQueueDrawerFilter(filter ?? null);
    setQueueDrawerOpen(true);
  }, []);

  const closeQueueDrawer = useCallback(() => {
    setQueueDrawerOpen(false);
  }, []);

  const createRevisionItem = useCallback(
    async (input: RevisionCreateInput) => {
      const res = await fetch('/api/revision-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = (await res.json().catch(() => ({}))) as {
        item?: RevisionItemView;
        deduped?: boolean;
        message?: string;
      };
      if (!res.ok || !data.item) {
        throw new Error(data.message || `创建修订项失败（HTTP ${res.status}）`);
      }
      await refreshRevisionQueue();
      return { item: data.item, deduped: Boolean(data.deduped) };
    },
    [refreshRevisionQueue]
  );

  const transitionRevision = useCallback(
    async (id: string, transition: RevisionTransitionInput) => {
      const res = await fetch(`/api/revision-queue/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(transition),
      });
      const data = (await res.json().catch(() => ({}))) as {
        item?: RevisionItemView;
        message?: string;
      };
      if (!res.ok || !data.item) {
        throw new Error(data.message || `更新修订项失败（HTTP ${res.status}）`);
      }
      await refreshRevisionQueue();
      return data.item;
    },
    [refreshRevisionQueue]
  );

  const clearClosedRevisions = useCallback(async () => {
    const res = await fetch('/api/revision-queue/clear-closed', { method: 'POST' });
    const data = (await res.json().catch(() => ({}))) as { removed?: number; message?: string };
    if (!res.ok) {
      throw new Error(data.message || `清空已关闭修订项失败（HTTP ${res.status}）`);
    }
    await refreshRevisionQueue();
    return data.removed ?? 0;
  }, [refreshRevisionQueue]);

  const copyHandoffPrompt = useCallback(
    async (ids?: string[], status: 'open' | 'active' = 'open') => {
      const res = await fetch('/api/revision-queue/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ids && ids.length > 0 ? { ids } : { status }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        prompt?: string;
        message?: string;
        count?: number;
      };
      if (!res.ok || typeof data.prompt !== 'string') {
        throw new Error(data.message || `生成交接 Prompt 失败（HTTP ${res.status}）`);
      }
      try {
        await navigator.clipboard.writeText(data.prompt);
        flashNotice(`已复制 ${data.count ?? 0} 条修订项的交接 Prompt`);
      } catch {
        flashNotice('交接 Prompt 已生成，但剪贴板不可用');
      }
      return data.prompt;
    },
    [flashNotice]
  );

  const copyStudyContext = useCallback(
    async (ids?: string[]) => {
      const res = await fetch('/api/revision-queue/study-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ids && ids.length > 0 ? { ids } : {}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        prompt?: string;
        message?: string;
        count?: number;
      };
      if (!res.ok || typeof data.prompt !== 'string') {
        throw new Error(data.message || `生成伴学上下文失败（HTTP ${res.status}）`);
      }
      try {
        await navigator.clipboard.writeText(data.prompt);
        flashNotice(`已复制 ${data.count ?? 0} 条伴学上下文`);
      } catch {
        flashNotice('伴学上下文已生成，但剪贴板不可用');
      }
      return data.prompt;
    },
    [flashNotice]
  );

  const refreshOrcaHandoff = useCallback(async () => {
    try {
      const statusRes = await fetch('/api/revision-queue/orca/status', { cache: 'no-store' });
      const status = (await statusRes.json().catch(() => ({}))) as { available?: boolean };
      if (!statusRes.ok) {
        setOrcaHandoffAvailable(false);
        setOrcaHandoffBots([]);
        setOrcaBotsLoaded(false);
        setOrcaHandoffError(`探测 Orca 命令失败（HTTP ${statusRes.status}）`);
        return;
      }
      if (!status.available) {
        setOrcaHandoffAvailable(false);
        setOrcaHandoffBots([]);
        setOrcaBotsLoaded(false);
        setOrcaHandoffError('');
        return;
      }
      setOrcaHandoffAvailable(true);
      const botsRes = await fetch('/api/revision-queue/orca/bots', { cache: 'no-store' });
      const data = (await botsRes.json().catch(() => ({}))) as {
        bots?: OrcaBot[];
        message?: string;
      };
      if (!botsRes.ok) {
        setOrcaHandoffBots([]);
        setOrcaBotsLoaded(false);
        setOrcaHandoffError(data.message || `读取 Orca bot 列表失败（HTTP ${botsRes.status}）`);
        return;
      }
      setOrcaHandoffBots(Array.isArray(data.bots) ? data.bots : []);
      setOrcaBotsLoaded(true);
      setOrcaHandoffError('');
    } catch (err) {
      setOrcaHandoffError(err instanceof Error ? err.message : '探测 Orca 失败');
    }
  }, []);

  const setOrcaSelectedBot = useCallback((name: string) => {
    const next = name.trim() ? name : null;
    setOrcaSelectedBotState(next);
    try {
      if (next) window.localStorage.setItem(ORCA_HANDOFF_BOT_STORAGE_KEY, next);
      else window.localStorage.removeItem(ORCA_HANDOFF_BOT_STORAGE_KEY);
    } catch {
      // Private mode: the selection still works for this session.
    }
  }, []);

  const sendToOrca = useCallback(
    async (input: { kind: OrcaHandoffKind; ids: string[] }) => {
      const ids = Array.from(new Set(input.ids.filter(Boolean)));
      if (!orcaSelectedBot) throw new Error('请先选择 Orca bot');
      if (
        !canSendToOrca({
          available: orcaHandoffAvailable,
          selected: orcaSelectedBot,
          count: ids.length,
          bots: orcaHandoffBots,
        })
      ) {
        if (ids.length === 0) throw new Error('没有可发送的条目');
        if (!orcaHandoffAvailable) throw new Error('未找到 orca 命令');
        throw new Error('所选 Orca bot 不在当前列表中，请刷新后重新选择');
      }
      const res = await fetch('/api/revision-queue/orca/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bot: orcaSelectedBot, kind: input.kind, ids }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        title?: string;
        count?: number;
        message?: string;
      };
      if (!res.ok) {
        // The list may have changed (bot paused or removed); refresh for the next try.
        void refreshOrcaHandoff();
        throw new Error(data.message || `发送到 Orca 失败（HTTP ${res.status}）`);
      }
      flashNotice(`已发送 ${data.count ?? ids.length} 条到 Orca bot「${orcaSelectedBot}」`);
      return { title: String(data.title ?? ''), count: Number(data.count ?? ids.length) };
    },
    [orcaSelectedBot, orcaHandoffAvailable, orcaHandoffBots, refreshOrcaHandoff, flashNotice]
  );

  useEffect(() => {
    try {
      setOrcaSelectedBotState(window.localStorage.getItem(ORCA_HANDOFF_BOT_STORAGE_KEY));
    } catch {
      // Storage unavailable: start with no bot selected.
    }
    void refreshOrcaHandoff();
  }, [refreshOrcaHandoff]);

  useEffect(() => {
    if (!orcaBotsLoaded) return;
    setOrcaSelectedBotState((prev) => {
      const next = resolveSelectedOrcaBot(prev, orcaHandoffBots);
      if (next !== prev) {
        try {
          if (next) window.localStorage.setItem(ORCA_HANDOFF_BOT_STORAGE_KEY, next);
          else window.localStorage.removeItem(ORCA_HANDOFF_BOT_STORAGE_KEY);
        } catch {
          // Storage unavailable; the in-memory selection stays authoritative.
        }
      }
      return next;
    });
  }, [orcaBotsLoaded, orcaHandoffBots]);

  const refreshKbSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/kb', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as KbSettingsPayload;
      setKbSettings(data);
      if (data.kbRoot && setReadingRouteKbRoot(data.kbRoot)) {
        getRouteProgressStore().refresh();
      }
      setKbSettingsError('');
    } catch (err) {
      setKbSettingsError(err instanceof Error ? err.message : '加载知识库设置失败');
    }
  }, []);

  const setKbRoot = useCallback(async (input: KbSettingsRequest) => {
    const res = await fetch('/api/settings/kb', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as KbSettingsResponse;
    if (!res.ok || 'error' in data) {
      const message = 'error' in data ? data.message : `HTTP ${res.status}`;
      throw new Error(message);
    }
    setKbSettings(data.settings);
    setKbSettingsError('');
    return data.settings;
  }, []);

  const refreshAiStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        const rawText = await res.text().catch(() => '');
        setAiStatus(null);
        setAiStatusError(
          formatClientError(rawText || `AI 状态接口异常 (HTTP ${res.status})`)
        );
        return;
      }
      const data = (await res.json()) as AiStatusPayload;
      setAiStatus(data);
      setAiStatusError('');

      try {
        const storedMode = window.localStorage.getItem(OPEN_MODE_STORAGE_KEY);
        if (!storedMode && data.defaultOpenMode && VALID_OPEN_MODES.has(data.defaultOpenMode)) {
          setOpenModeState(data.defaultOpenMode);
        }
      } catch {
        // ignore storage errors
      }
    } catch (err) {
      setAiStatus(null);
      setAiStatusError(formatClientError(err));
    }
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(AI_CONFIG_STORAGE_KEY);
      if (raw) {
        setAiOverrideState(JSON.parse(raw) as AiRuntimeOverride);
      }
      const storedMode = window.localStorage.getItem(OPEN_MODE_STORAGE_KEY);
      if (storedMode && VALID_OPEN_MODES.has(storedMode as LocalOpenMode)) {
        setOpenModeState(storedMode as LocalOpenMode);
      }
    } catch {
      // ignore invalid stored JSON
    }
    void refreshCorpus();
    void refreshAiStatus();
    void refreshKbSettings();
    void refreshRevisionQueue();
  }, [refreshCorpus, refreshAiStatus, refreshKbSettings, refreshRevisionQueue]);

  const setAiOverride = useCallback((next: AiRuntimeOverride) => {
    setAiOverrideState(next);
    try {
      window.localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const setOpenMode = useCallback((mode: LocalOpenMode) => {
    setOpenModeState(mode);
    try {
      window.localStorage.setItem(OPEN_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  // Live SSE sync on .md edits
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);
    es.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data) as { type: string; file?: string };
        if (msg.type === 'connected') {
          setSseConnected(true);
        } else if (msg.type === 'kb-updated') {
          void refreshCorpus(`已同步更新：${msg.file ?? 'Markdown'}`);
        } else if (msg.type === 'queue-updated') {
          // Queue changes refresh only the local queue state; the Markdown index
          // and corpus must not rebuild for a sidecar file.
          void refreshRevisionQueue();
        } else if (msg.type === 'learning-updated') {
          // 学习态侧车变更只增量刷新学习进度，不重建全库 Markdown 索引。
          void refreshLearning();
        } else if (msg.type === 'kb-switched') {
          window.location.assign('/');
        }
      } catch {
        // ignore heartbeat comments
      }
    };
    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [refreshCorpus, refreshRevisionQueue, refreshLearning]);

  // Global Cmd/Ctrl+K shortcut for instant search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const rateDoc = useCallback(
    async (docId: string, rating: FsrsRatingKey, note?: string) => {
      const res = await fetch('/api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rate', docId, rating, note }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || '更新复习记录失败');
      }
      await refreshCorpus();
    },
    [refreshCorpus]
  );

  const setDocStatus = useCallback(
    async (docId: string, status: DocStatus) => {
      const res = await fetch('/api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status', docId, status }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || '更新文档状态失败');
      }
      await refreshCorpus('已更新消化阶段');
    },
    [refreshCorpus]
  );

  const postWeakSpot = useCallback(
    async (body: Record<string, unknown>): Promise<DocReviewRecord | null> => {
      const res = await fetch('/api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        record?: DocReviewRecord | null;
      };
      if (!res.ok) {
        throw new Error(data.error || '更新卡壳弱点失败');
      }
      await refreshCorpus();
      return data.record ?? null;
    },
    [refreshCorpus]
  );

  const markWeakSpot = useCallback(
    (docId: string, input: WeakSpotMarkInput) =>
      postWeakSpot({ action: 'weak-spot-mark', docId, ...input }),
    [postWeakSpot]
  );

  const resolveWeakSpot = useCallback(
    (docId: string, key: string, resolvedBy: WeakSpotResolvedBy) =>
      postWeakSpot({ action: 'weak-spot-resolve', docId, key, resolvedBy }),
    [postWeakSpot]
  );

  const touchWeakSpots = useCallback(
    (docId: string, keys: string[]) =>
      postWeakSpot({ action: 'weak-spot-touch', docId, keys }),
    [postWeakSpot]
  );

  const cleanupWeakSpots = useCallback(
    (docId: string, keys: string[]) =>
      postWeakSpot({ action: 'weak-spot-cleanup', docId, keys }),
    [postWeakSpot]
  );

  const openLocalFile = useCallback(
    async (
      relPath: string,
      options?: { reveal?: boolean; mode?: LocalOpenMode } | boolean
    ) => {
      const reveal = typeof options === 'boolean' ? options : Boolean(options?.reveal);
      const effectiveMode =
        typeof options === 'object' && options?.mode ? options.mode : openMode;

      const res = await fetch('/api/open-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relPath, reveal, mode: effectiveMode }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        flashNotice(data.error || '本地打开失败');
        return;
      }
      if (reveal) {
        flashNotice('已在文件管理器中定位文件');
      } else {
        flashNotice(`已通过 ${OPEN_MODE_META[effectiveMode].shortLabel} 打开原文件`);
      }
    },
    [flashNotice, openMode]
  );

  return (
    <KbContext.Provider
      value={{
        corpus,
        loading,
        error,
        sseConnected,
        syncNotice,
        aiStatus,
        aiStatusError,
        refreshAiStatus,
        aiOverride,
        setAiOverride,
        openMode,
        setOpenMode,
        paletteOpen,
        setPaletteOpen,
        settingsOpen,
        setSettingsOpen,
        refreshCorpus,
        learningState,
        refreshLearning,
        updateDocLearning,
        updatePlanProgress,
        kbSettings,
        kbSettingsError,
        refreshKbSettings,
        setKbRoot,
        rateDoc,
        setDocStatus,
        markWeakSpot,
        resolveWeakSpot,
        touchWeakSpots,
        cleanupWeakSpots,
        openLocalFile,
        revisionQueue,
        revisionQueueLoading,
        revisionQueueError,
        refreshRevisionQueue,
        createRevisionItem,
        transitionRevision,
        clearClosedRevisions,
        copyHandoffPrompt,
        copyStudyContext,
        orcaHandoffAvailable,
        orcaHandoffBots,
        orcaHandoffError,
        orcaSelectedBot,
        setOrcaSelectedBot,
        refreshOrcaHandoff,
        sendToOrca,
        queueDrawerOpen,
        queueDrawerFilter,
        openQueueDrawer,
        closeQueueDrawer,
      }}
    >
      {children}
    </KbContext.Provider>
  );
}

export function useKb(): KbContextValue {
  const ctx = useContext(KbContext);
  if (!ctx) throw new Error('useKb must be used inside KbProvider');
  return ctx;
}
