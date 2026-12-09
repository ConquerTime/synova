'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  ExternalLink,
  FolderOpen,
  MessageCircleQuestion,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { OrcaBotPicker } from '@/components/revision/OrcaBotPicker';
import { canSendToOrca } from '@/lib/kb/revision-queue/orca-handoff';
import {
  batchPromptIds,
  groupRevisionItems,
  isActiveRevisionStatus,
  latestAgentQuestion,
  QUEUE_GROUP_META,
} from '@/lib/kb/revision-queue/drawer';
import type {
  RevisionItemView,
  RevisionStatus,
  RevisionTransitionInput,
} from '@/lib/kb/revision-queue/types';
import { docHref, formatRelativeTime } from '@/lib/kb/ui-meta';

const STATUS_STYLE: Record<RevisionStatus, string> = {
  open: 'border-amber-200 bg-amber-50 text-amber-800',
  'needs-info': 'border-violet-200 bg-violet-50 text-violet-800',
  applied: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  resolved: 'border-slate-200 bg-slate-50 text-slate-600',
  dismissed: 'border-slate-200 bg-slate-50 text-slate-500',
};

function GuardrailChips({ item }: { item: RevisionItemView }) {
  const chips: string[] = [];
  if (item.guardrails.digestIntoWiki) chips.push('sources · 只读提炼');
  if (item.guardrails.noFabrication) chips.push('self · 防编造');
  if (item.guardrails.htmlDocumentOnly) chips.push('HTML · 仅整篇');
  if (chips.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {chips.map((chip) => (
        <span
          key={chip}
          className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]"
        >
          {chip}
        </span>
      ))}
    </div>
  );
}

function RevisionCard({
  item,
  docTitle,
  planTitle,
  missingDoc,
  fileExists,
  selected,
  busy,
  showOrcaSend,
  orcaSendEnabled,
  onToggleSelect,
  onJump,
  onCopy,
  onCopyStudy,
  onSend,
  onTransition,
  onOpenFile,
  onOpenDoc,
}: {
  item: RevisionItemView;
  docTitle: string;
  planTitle: string | null;
  missingDoc: boolean;
  fileExists: (relPath: string) => boolean;
  selected: boolean;
  busy: boolean;
  showOrcaSend: boolean;
  orcaSendEnabled: boolean;
  onToggleSelect: (id: string) => void;
  onJump: (item: RevisionItemView) => void;
  onCopy: (ids: string[]) => void;
  onCopyStudy: (ids: string[]) => void;
  onSend: (kind: 'revision' | 'study', ids: string[]) => void;
  onTransition: (id: string, transition: RevisionTransitionInput) => Promise<boolean>;
  onOpenFile: (relPath: string) => void;
  onOpenDoc: (docId: string) => void;
}) {
  const [reply, setReply] = useState('');
  const [rejectComment, setRejectComment] = useState('');
  const [showReject, setShowReject] = useState(false);
  const active = isActiveRevisionStatus(item.status);
  const agentQuestion = latestAgentQuestion(item);

  return (
    <article className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-3">
      <div className="flex items-start gap-2">
        {active ? (
          <input
            type="checkbox"
            aria-label={`选择修订项 ${item.id}`}
            checked={selected}
            onChange={() => onToggleSelect(item.id)}
            className="mt-0.5 h-3.5 w-3.5 shrink-0"
          />
        ) : (
          <span className="mt-1 h-3.5 w-3.5 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_STYLE[item.status]}`}>
              {item.statusLabel}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] ${
                (item.kind ?? 'revision') === 'revision'
                  ? 'border-slate-200 bg-slate-50 text-slate-700'
                  : item.kind === 'note'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-blue-200 bg-blue-50 text-blue-800'
              }`}
            >
              {item.kindLabel}
            </span>
            <span className="rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]">
              {item.layer}
            </span>
            {planTitle ? (
              <span
                className="max-w-[12rem] truncate rounded border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] text-violet-800"
                title={item.planId ?? planTitle}
              >
                计划 · {planTitle}
              </span>
            ) : null}
            {item.channelLabel ? (
              <span className="text-[10px] text-[var(--ink-secondary)]">{item.channelLabel}</span>
            ) : null}
            <span className="ml-auto text-[10px] text-slate-400">
              {formatRelativeTime(item.updatedAt)}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {missingDoc ? (
              <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] text-red-700">
                原文档已不存在
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onJump(item)}
                title="打开文档并定位锚点"
                className="truncate text-left text-xs font-medium text-blue-700 hover:underline"
              >
                {docTitle}
              </button>
            )}
            <span className="truncate font-mono text-[10px] text-[var(--ink-secondary)]">{item.relPath}</span>
          </div>

          <button
            type="button"
            disabled={missingDoc}
            onClick={() => onJump(item)}
            className="mt-1 block max-w-full truncate text-left text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:cursor-not-allowed disabled:hover:text-[var(--ink-secondary)]"
            title={item.anchorLabel}
          >
            锚点：{item.anchorLabel}
          </button>

          <p className="mt-1.5 break-words text-xs leading-relaxed text-[var(--ink-primary)]">{item.note}</p>

          <div className="mt-1 flex flex-wrap items-center gap-1">
            {item.intentLabel ? (
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] text-blue-800">
                {item.intentLabel}
              </span>
            ) : null}
            {item.targetPath ? (
              <span className="max-w-full truncate rounded border border-[var(--line-hairline)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                目标 {item.targetPath}
              </span>
            ) : null}
          </div>
          <GuardrailChips item={item} />

          {item.aiSnapshot ? (
            <details className="mt-1.5 rounded bg-violet-50 px-2 py-1 text-[11px] text-violet-900">
              <summary className="cursor-pointer font-medium">AI 抽测快照</summary>
              {item.aiSnapshot.question ? <div className="mt-1">问：{item.aiSnapshot.question}</div> : null}
              {item.aiSnapshot.answer ? <div className="mt-1">答：{item.aiSnapshot.answer}</div> : null}
              {item.aiSnapshot.critique ? <div className="mt-1">点评：{item.aiSnapshot.critique}</div> : null}
            </details>
          ) : null}

          {item.status === 'applied' ? (
            <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-2">
              <div className="text-[11px] font-medium text-emerald-900">Agent 变更摘要</div>
              <p className="mt-0.5 break-words text-[11px] text-emerald-900">{item.changeSummary}</p>
              {item.changedFiles.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {item.changedFiles.map((file) => (
                    <span
                      key={file}
                      className="inline-flex items-center overflow-hidden rounded border border-emerald-200 bg-white text-[10px]"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenDoc(file.replace(/\.md$/i, ''))}
                        disabled={!fileExists(file)}
                        className="max-w-[180px] truncate px-1.5 py-0.5 font-mono text-emerald-800 disabled:text-slate-400"
                        title={fileExists(file) ? '查看渲染成稿' : '文档尚未进入索引'}
                      >
                        {file}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFile(file)}
                        title="在 IDE 打开原文件"
                        className="border-l border-emerald-200 px-1 py-0.5 text-emerald-700 hover:bg-emerald-100"
                      >
                        <FolderOpen className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onTransition(item.id, { action: 'accept' })}
                  className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  验收关闭
                </button>
                <button
                  type="button"
                  onClick={() => setShowReject((prev) => !prev)}
                  className="rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                >
                  附追评打回
                </button>
              </div>
              {showReject ? (
                <div className="mt-1.5 flex gap-1.5">
                  <input
                    value={rejectComment}
                    onChange={(event) => setRejectComment(event.target.value)}
                    placeholder="写一句没改到位的地方"
                    className="min-w-0 flex-1 rounded border border-amber-200 bg-white px-2 py-1 text-[11px] focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || !rejectComment.trim()}
                    onClick={async () => {
                      const ok = await onTransition(item.id, {
                        action: 'reject',
                        comment: rejectComment,
                      });
                      if (ok) {
                        setRejectComment('');
                        setShowReject(false);
                      }
                    }}
                    className="rounded bg-amber-600 px-2 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                  >
                    打回
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {item.status === 'needs-info' ? (
            <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50/60 p-2">
              <div className="flex items-start gap-1.5 text-[11px] text-violet-900">
                <MessageCircleQuestion className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="break-words">{agentQuestion ?? 'Agent 需要补充事实后继续。'}</span>
              </div>
              <div className="mt-1.5 flex gap-1.5">
                <input
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                  placeholder="回复一句真实事实"
                  className="min-w-0 flex-1 rounded border border-violet-200 bg-white px-2 py-1 text-[11px] focus:border-violet-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy || !reply.trim()}
                  onClick={async () => {
                    const ok = await onTransition(item.id, { action: 'reply', reply });
                    if (ok) setReply('');
                  }}
                  className="rounded bg-violet-700 px-2 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                >
                  回复并回队列
                </button>
              </div>
            </div>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {active ? (
              <>
                {(item.kind ?? 'revision') === 'revision' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onCopy([item.id])}
                      className="inline-flex items-center gap-1 rounded border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                    >
                      <ClipboardCopy className="h-3 w-3" />
                      复制交接 Prompt
                    </button>
                    {showOrcaSend ? (
                      <button
                        type="button"
                        disabled={!orcaSendEnabled}
                        onClick={() => onSend('revision', [item.id])}
                        className="inline-flex items-center gap-1 rounded border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" />
                        发送到 Orca
                      </button>
                    ) : null}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onCopyStudy([item.id])}
                      className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] text-blue-800 hover:bg-blue-100"
                    >
                      <ClipboardCopy className="h-3 w-3" />
                      复制伴学上下文
                    </button>
                    {showOrcaSend ? (
                      <button
                        type="button"
                        disabled={!orcaSendEnabled}
                        onClick={() => onSend('study', [item.id])}
                        className="inline-flex items-center gap-1 rounded border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" />
                        发送到 Orca
                      </button>
                    ) : null}
                  </>
                )}
                {item.status === 'open' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onTransition(item.id, { action: 'manual-close' })}
                    className="rounded border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] disabled:opacity-50"
                    title="无 CLI 场景下手动关闭"
                  >
                    标记已手动关闭
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onTransition(item.id, { action: 'dismiss' })}
                  className="inline-flex items-center gap-1 rounded border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] disabled:opacity-50"
                >
                  <X className="h-3 w-3" />
                  忽略
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onTransition(item.id, { action: 'restore' })}
                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2 py-1 text-[11px] text-blue-700 hover:bg-blue-50 disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                撤销恢复
              </button>
            )}
            {!missingDoc ? (
              <button
                type="button"
                onClick={() => onOpenFile(item.relPath)}
                className="inline-flex items-center gap-1 rounded border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
              >
                <ExternalLink className="h-3 w-3" />
                在 IDE 打开
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}

export function RevisionQueueDrawer() {
  const {
    corpus,
    revisionQueue,
    revisionQueueLoading,
    revisionQueueError,
    queueDrawerOpen,
    queueDrawerFilter,
    openQueueDrawer,
    closeQueueDrawer,
    transitionRevision,
    clearClosedRevisions,
    copyHandoffPrompt,
    copyStudyContext,
    orcaHandoffAvailable,
    orcaHandoffBots,
    orcaSelectedBot,
    refreshOrcaHandoff,
    sendToOrca,
    openLocalFile,
  } = useKb();
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [kindFilter, setKindFilter] = useState<'all' | 'study' | 'revision'>('all');
  const [closedOpen, setClosedOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sendBusy, setSendBusy] = useState(false);
  const [sendError, setSendError] = useState('');

  // 入口可预置「伴学疑问与笔记」等过滤；不传 kindFilter 时保持既有持久行为。
  useEffect(() => {
    const initial = queueDrawerFilter?.kindFilter;
    if (initial) setKindFilter(initial);
  }, [queueDrawerFilter]);

  // 每次打开都重新探测命令与 bot 列表，暂停中的 bot 不会留在选择器里。
  useEffect(() => {
    if (queueDrawerOpen) void refreshOrcaHandoff();
  }, [queueDrawerOpen, refreshOrcaHandoff]);

  const items = revisionQueue?.items ?? [];
  const relPathFilter = queueDrawerFilter?.relPath ?? null;
  const scoped = useMemo(
    () => (relPathFilter ? items.filter((item) => item.relPath === relPathFilter) : items),
    [items, relPathFilter]
  );
  const visible = useMemo(() => {
    if (kindFilter === 'all') return scoped;
    if (kindFilter === 'study') {
      return scoped.filter((item) => item.kind === 'question' || item.kind === 'note');
    }
    return scoped.filter((item) => (item.kind ?? 'revision') === 'revision');
  }, [scoped, kindFilter]);
  const groups = useMemo(() => groupRevisionItems(visible), [visible]);

  const plansById = useMemo(
    () => new Map((corpus?.plans ?? []).map((plan) => [plan.id, plan])),
    [corpus]
  );

  const docsById = useMemo(
    () => new Map((corpus?.docs ?? []).map((doc) => [doc.id, doc])),
    [corpus]
  );

  if (!queueDrawerOpen) return null;

  const activeCount = visible.filter((item) => isActiveRevisionStatus(item.status)).length;
  const closedCount = groups.closed.length;
  const globalClosedCount = items.filter(
    (item) => item.status === 'resolved' || item.status === 'dismissed'
  ).length;

  // 发送按钮与对应复制按钮覆盖同一批修订项。
  const selectedHandoffIds = batchPromptIds(visible, selected);
  const allActiveIds = visible
    .filter((item) => isActiveRevisionStatus(item.status))
    .map((item) => item.id);
  const sendEnabled = (count: number) =>
    canSendToOrca({
      available: orcaHandoffAvailable,
      selected: orcaSelectedBot,
      count,
      busy: sendBusy,
      bots: orcaHandoffBots,
    });

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runTransition = async (id: string, transition: RevisionTransitionInput) => {
    setBusy(true);
    setError('');
    try {
      await transitionRevision(id, transition);
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新修订项失败');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const copy = async (ids: string[]) => {
    if (ids.length === 0) {
      setError('没有可交接的活跃修订项');
      return;
    }
    setError('');
    try {
      await copyHandoffPrompt(ids);
    } catch (err) {
      setError(err instanceof Error ? err.message : '复制交接 Prompt 失败');
    }
  };

  const copySelected = () => void copy(selectedHandoffIds);
  const copyAllActive = () => void copy(allActiveIds);
  const studyVisibleActiveIds = visible
    .filter((item) => (item.kind ?? 'revision') !== 'revision' && isActiveRevisionStatus(item.status))
    .map((item) => item.id);
  const copyStudy = async (ids: string[]) => {
    const unique = Array.from(new Set(ids));
    if (unique.length === 0) {
      setError('没有可交接的伴学条目');
      return;
    }
    setError('');
    try {
      await copyStudyContext(unique);
    } catch (err) {
      setError(err instanceof Error ? err.message : '复制伴学上下文失败');
    }
  };

  const send = async (kind: 'revision' | 'study', ids: string[]) => {
    const unique = Array.from(new Set(ids));
    if (unique.length === 0) {
      setSendError(kind === 'study' ? '没有可发送的伴学条目' : '没有可发送的活跃修订项');
      return;
    }
    setSendBusy(true);
    setSendError('');
    try {
      await sendToOrca({ kind, ids: unique });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : '发送到 Orca 失败');
    } finally {
      setSendBusy(false);
    }
  };

  const clearClosed = async () => {
    if (globalClosedCount === 0) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `确定清空全部 ${globalClosedCount} 条已关闭修订项？该操作作用于全库，不受本篇过滤限制。`
      )
    ) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      await clearClosedRevisions();
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : '清空失败');
    } finally {
      setBusy(false);
    }
  };

  const jumpTo = (item: RevisionItemView) => {
    closeQueueDrawer();
    router.push(`${docHref(item.docId)}?revision=${encodeURIComponent(item.id)}`);
  };

  const openDoc = (docId: string) => {
    closeQueueDrawer();
    router.push(docHref(docId));
  };

  const fileExists = (relPath: string) =>
    docsById.has(relPath.replace(/\.md$/i, ''));

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="关闭修订队列"
        onClick={closeQueueDrawer}
        className="absolute inset-0 bg-slate-900/20"
      />
      <aside className="relative flex h-full w-full max-w-md flex-col border-l border-[var(--line-hairline)] bg-[var(--bg-canvas)] shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-[var(--line-hairline)] bg-[var(--bg-surface)] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">修订队列</h2>
            <p className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
              未关闭 {activeCount} 条 · 已关闭 {closedCount} 条
            </p>
            {relPathFilter ? (
              <button
                type="button"
                onClick={() => openQueueDrawer()}
                className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] text-blue-800"
                title="清除本篇过滤，查看全部修订项"
              >
                <span className="truncate">本篇：{relPathFilter}</span>
                <X className="h-3 w-3 shrink-0" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={closeQueueDrawer}
            aria-label="关闭"
            className="rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-1 border-b border-[var(--line-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-[11px]">
          {(
            [
              { key: 'all', label: '全部' },
              { key: 'study', label: '伴学疑问与笔记' },
              { key: 'revision', label: '文档修订' },
            ] as const
          ).map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => {
                setKindFilter(option.key);
                setSelected(new Set());
              }}
              className={`rounded-full border px-2.5 py-1 transition ${
                kindFilter === option.key
                  ? 'border-blue-300 bg-blue-50 font-medium text-blue-800'
                  : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--line-hairline)] bg-[var(--bg-surface)] px-4 py-2">
          <OrcaBotPicker className="w-full" />
          <button
            type="button"
            onClick={copySelected}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-blue-800"
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
            复制所选交接 Prompt
          </button>
          {orcaHandoffAvailable ? (
            <button
              type="button"
              disabled={!sendEnabled(selectedHandoffIds.length)}
              onClick={() => void send('revision', selectedHandoffIds)}
              className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              发送所选到 Orca
            </button>
          ) : null}
          <button
            type="button"
            onClick={copyAllActive}
            disabled={activeCount === 0}
            className="rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-tint)] disabled:opacity-50"
          >
            复制全部活跃项
          </button>
          {orcaHandoffAvailable ? (
            <button
              type="button"
              disabled={!sendEnabled(allActiveIds.length)}
              onClick={() => void send('revision', allActiveIds)}
              className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              发送全部活跃项到 Orca
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void copyStudy(studyVisibleActiveIds)}
            disabled={studyVisibleActiveIds.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50"
            title="按当前筛选批量复制伴学上下文"
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
            复制伴学上下文（{studyVisibleActiveIds.length}）
          </button>
          {orcaHandoffAvailable ? (
            <button
              type="button"
              disabled={!sendEnabled(studyVisibleActiveIds.length)}
              onClick={() => void send('study', studyVisibleActiveIds)}
              className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"
              title="按当前筛选批量发送伴学上下文"
            >
              <Send className="h-3.5 w-3.5" />
              发送伴学上下文到 Orca（{studyVisibleActiveIds.length}）
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setSelected(new Set(visible.filter((item) => isActiveRevisionStatus(item.status)).map((item) => item.id)))}
            className="rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
          >
            全选活跃
          </button>
          {selected.size > 0 ? (
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              清空选择（{selected.size}）
            </button>
          ) : null}
        </div>

        {error || revisionQueueError ? (
          <div className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
            {error || revisionQueueError}
          </div>
        ) : null}

        {sendError ? (
          <div className="mx-4 mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
            {sendError}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {revisionQueueLoading && !revisionQueue ? (
            <p className="py-8 text-center text-xs text-[var(--ink-secondary)]">正在加载修订队列…</p>
          ) : visible.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--ink-secondary)]">
              <p>这里还没有修订项。</p>
              <p className="mt-1 text-[11px] text-slate-400">
                在阅读页、AI 抽测或健康台账里记录第一条修订项。
              </p>
            </div>
          ) : (
            QUEUE_GROUP_META.map((meta) => {
              const groupItems = groups[meta.key];
              const isClosedGroup = meta.key === 'closed';
              if (groupItems.length === 0 && !(isClosedGroup && globalClosedCount > 0)) {
                return null;
              }
              const expanded = !isClosedGroup || closedOpen;
              return (
                <section key={meta.key} className="mb-4">
                  <div className="mb-1.5 flex items-center gap-1.5">
                    {isClosedGroup ? (
                      <button
                        type="button"
                        onClick={() => setClosedOpen((prev) => !prev)}
                        className="flex items-center gap-1 text-xs font-semibold text-[var(--ink-primary)]"
                        aria-expanded={expanded}
                      >
                        {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        {meta.label}
                        <span className="font-normal text-[var(--ink-secondary)]">
                          {relPathFilter
                            ? `${groupItems.length} 篇内 / 全库 ${globalClosedCount}`
                            : groupItems.length}
                        </span>
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-[var(--ink-primary)]">
                        {meta.label}
                        <span className="ml-1 font-normal text-[var(--ink-secondary)]">
                          {groupItems.length}
                        </span>
                      </span>
                    )}
                    <span className="truncate text-[10px] text-[var(--ink-secondary)]">{meta.hint}</span>
                    {isClosedGroup && expanded && globalClosedCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => void clearClosed()}
                        className="ml-auto inline-flex items-center gap-1 text-[10px] text-red-600 hover:underline"
                      >
                        <Trash2 className="h-3 w-3" />
                        清空全部 {globalClosedCount} 条已关闭
                      </button>
                    ) : null}
                  </div>
                  {expanded ? (
                    groupItems.length === 0 ? (
                      <p className="rounded border border-dashed border-[var(--line-hairline)] px-3 py-2 text-[11px] text-[var(--ink-secondary)]">
                        本篇暂无已关闭项；清空操作作用于全库，不受本篇过滤限制。
                      </p>
                    ) : (
                    <div className="space-y-2">
                      {groupItems.map((item) => {
                        const doc = docsById.get(item.docId);
                        const planTitle = item.planId
                          ? plansById.get(item.planId)?.title ?? item.planId
                          : null;
                        return (
                          <RevisionCard
                            key={`${item.id}:${item.status}`}
                            item={item}
                            docTitle={doc?.title ?? item.relPath}
                            planTitle={planTitle}
                            missingDoc={!doc}
                            fileExists={fileExists}
                            selected={selected.has(item.id)}
                            busy={busy}
                            showOrcaSend={orcaHandoffAvailable}
                            orcaSendEnabled={sendEnabled(1)}
                            onToggleSelect={toggleSelect}
                            onJump={jumpTo}
                            onCopy={(ids) => void copy(ids)}
                            onCopyStudy={(ids) => void copyStudy(ids)}
                            onSend={(kind, ids) => void send(kind, ids)}
                            onTransition={runTransition}
                            onOpenFile={(relPath) => void openLocalFile(relPath)}
                            onOpenDoc={openDoc}
                          />
                        );
                      })}
                    </div>
                    )
                  ) : null}
                </section>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}