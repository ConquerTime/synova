'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardCopy, Loader2, NotebookPen, Send, Wrench, X } from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { OrcaBotPicker } from '@/components/revision/OrcaBotPicker';
import { canSendToOrca } from '@/lib/kb/revision-queue/orca-handoff';
import { describeAnchor } from '@/lib/kb/revision-queue/anchors';
import {
  initialCaptureIntent,
  initialCaptureMode,
  REVISION_INTENT_OPTIONS,
  sanitizeIntentForMode,
  STUDY_INTENT_OPTIONS,
  type CaptureMode,
} from '@/lib/kb/revision-queue/capture-intents';
import type {
  RevisionAnchor,
  RevisionAiSnapshot,
  RevisionIntent,
  RevisionKind,
} from '@/lib/kb/revision-queue/types';
import type { KbDocDetail } from '@/lib/kb/types';

const KIND_LABELS: Record<RevisionKind, string> = {
  revision: '文档修订',
  question: '伴学疑问',
  note: '伴学笔记',
};

export function RevisionCaptureDialog({
  open,
  doc,
  anchor,
  planId = null,
  defaultNote = '',
  aiSnapshot = null,
  defaultMode,
  title = '记录修订项',
  lockedKind,
  onClose,
}: {
  open: boolean;
  doc: KbDocDetail;
  anchor: RevisionAnchor;
  planId?: string | null;
  defaultNote?: string;
  aiSnapshot?: RevisionAiSnapshot | null;
  /** 孤点快学等入口可强制默认进入「伴学疑问 / 笔记」模式。 */
  defaultMode?: CaptureMode;
  title?: string;
  /** 宫殿房间等入口固定条目类型，不再让用户切换疑问 / 修订。 */
  lockedKind?: RevisionKind;
  onClose: () => void;
}) {
  const {
    createRevisionItem,
    openQueueDrawer,
    copyHandoffPrompt,
    copyStudyContext,
    orcaHandoffAvailable,
    orcaHandoffBots,
    orcaSelectedBot,
    refreshOrcaHandoff,
    sendToOrca,
  } = useKb();
  const [mode, setMode] = useState<CaptureMode>('study');
  const [note, setNote] = useState(defaultNote);
  const [intent, setIntent] = useState<RevisionIntent | null>(null);
  const [targetPath, setTargetPath] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const nextMode = lockedKind
      ? lockedKind === 'revision'
        ? 'revision'
        : 'study'
      : defaultMode ?? initialCaptureMode(planId, Boolean(aiSnapshot));
    setMode(nextMode);
    setNote(defaultNote);
    setIntent(initialCaptureIntent(nextMode, doc.layer));
    setTargetPath('');
    setError('');
    setBusy(false);
    setSavedId(null);
  }, [open, planId, aiSnapshot, defaultMode, defaultNote, doc.layer, anchor.kind, anchor.quote, anchor.heading, lockedKind]);

  // 打开弹窗时重新探测命令与 bot 列表，让暂停中的 bot 及时消失。
  useEffect(() => {
    if (open) void refreshOrcaHandoff();
  }, [open, refreshOrcaHandoff]);

  if (!open) return null;

  const isHtml = doc.kind === 'html';
  const isSources = doc.layer === 'sources';
  const intentOptions = mode === 'study' ? STUDY_INTENT_OPTIONS : REVISION_INTENT_OPTIONS;
  const kind: RevisionKind =
    lockedKind ??
    (mode === 'revision' ? 'revision' : intent === 'pitfall-note' ? 'note' : 'question');

  const switchMode = (next: CaptureMode) => {
    setMode(next);
    setIntent((prev) => sanitizeIntentForMode(prev, next));
    setError('');
  };

  const submit = async (action: 'queue' | 'copy' | 'send') => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const id = await ensureCreated();
      if (action === 'copy') {
        onClose();
        if (mode === 'study') await copyStudyContext([id]);
        else await copyHandoffPrompt([id]);
        return;
      }
      if (action === 'send') {
        try {
          await sendToOrca({ kind: mode === 'study' ? 'study' : 'revision', ids: [id] });
          onClose();
        } catch (sendErr) {
          const reason = sendErr instanceof Error ? sendErr.message : '发送到 Orca 失败';
          setError(`已存入修订队列，但发送失败：${reason}。可改用复制，或到修订队列重试。`);
        }
        return;
      }
      onClose();
      openQueueDrawer({ relPath: doc.relPath });
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入修订队列失败');
    } finally {
      setBusy(false);
    }
  };

  const ensureCreated = async (): Promise<string> => {
    if (savedId) return savedId;
    const created = await createRevisionItem({
      channel: 'doc-reader',
      kind,
      planId: planId ?? null,
      relPath: doc.relPath,
      note,
      anchor,
      intent: intent ?? undefined,
      targetPath: isSources && targetPath.trim() ? targetPath.trim() : undefined,
      aiSnapshot,
    });
    setSavedId(created.item.id);
    return created.item.id;
  };

  const sendEnabled =
    canSendToOrca({
      available: orcaHandoffAvailable,
      selected: orcaSelectedBot,
      count: 1,
      bots: orcaHandoffBots,
    }) && Boolean(note.trim());

  const dialog = (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="关闭"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/25"
      />
      <div className="relative max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">{title}</h2>
            <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
              {doc.relPath} · {doc.layer} 层{isHtml ? ' · HTML 原始资料' : ''}
              {planId ? ` · 计划 ${planId}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭捕获弹窗"
            className="rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!lockedKind && (
          <div className="mt-3 inline-flex w-full rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => switchMode('study')}
              aria-pressed={mode === 'study'}
              className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2.5 py-1.5 transition ${
                mode === 'study'
                  ? 'bg-white text-blue-800 shadow-2xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <NotebookPen className="h-3.5 w-3.5" />
              伴学疑问 / 笔记
            </button>
            <button
              type="button"
              onClick={() => switchMode('revision')}
              aria-pressed={mode === 'revision'}
              className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2.5 py-1.5 transition ${
                mode === 'revision'
                  ? 'bg-white text-violet-800 shadow-2xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              修订文档
            </button>
          </div>
        )}

        <div className="mt-3 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px] text-[var(--ink-secondary)]">
          <div className="flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
            已捕获锚点
            <span className="rounded border border-[var(--line-hairline)] bg-white px-1 py-0.5 text-[10px] font-normal">
              {KIND_LABELS[kind]}
            </span>
          </div>
          <div className="mt-0.5 break-words">{describeAnchor(anchor)}</div>
          {anchor.contextBefore || anchor.contextAfter ? (
            <div className="mt-1 break-words text-slate-500">
              …{anchor.contextBefore ?? ''}{' '}
              <span className="font-medium text-[var(--ink-primary)]">{anchor.quote}</span>{' '}
              {anchor.contextAfter ?? ''}…
            </div>
          ) : null}
        </div>

        {aiSnapshot ? (
          <div className="mt-3 max-h-28 overflow-y-auto rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-[11px] text-violet-900">
            <div className="font-medium">AI 抽测快照</div>
            {aiSnapshot.question ? <div className="mt-1">问：{aiSnapshot.question}</div> : null}
            {aiSnapshot.answer ? <div className="mt-1">答：{aiSnapshot.answer}</div> : null}
            {aiSnapshot.critique ? <div className="mt-1">点评：{aiSnapshot.critique}</div> : null}
          </div>
        ) : null}

        <label className="mt-3 block text-[11px] font-medium text-[var(--ink-primary)]">
          一句话备注
          <textarea
            autoFocus
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={
              mode === 'study'
                ? '例如：这里为什么先标红再消红？想听一个生活化类比'
                : isHtml
                  ? '例如：把这篇原始资料的核心结论提炼进 wiki 对比专题'
                  : '例如：这里缺一组正反对比，补上取舍边界'
            }
            className="mt-1 w-full resize-none rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 text-xs font-normal text-[var(--ink-primary)] focus:border-blue-600 focus:outline-none"
          />
        </label>

        <div className="mt-2.5">
          <div className="text-[11px] font-medium text-[var(--ink-primary)]">
            {mode === 'study' ? '伴学意图（可选）' : '快捷意图（可选）'}
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {intentOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setIntent((prev) => (prev === option.value ? null : option.value))}
                className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                  intent === option.value
                    ? 'border-blue-300 bg-blue-50 font-medium text-blue-800'
                    : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {isSources && mode === 'revision' ? (
          <label className="mt-3 block text-[11px] font-medium text-[var(--ink-primary)]">
            目标 wiki 路径（可选）
            <input
              value={targetPath}
              onChange={(event) => setTargetPath(event.target.value)}
              placeholder="wiki/topic/note.md"
              className="mt-1 w-full rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 font-mono text-xs font-normal text-[var(--ink-primary)] focus:border-blue-600 focus:outline-none"
            />
            <span className="mt-1 block font-normal text-[var(--ink-secondary)]">
              sources/ 修订项默认只做「消化 / 提炼」，不会修改原文；.html/.htm 仅整篇处理。
            </span>
          </label>
        ) : null}

        {orcaHandoffAvailable ? (
          <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2">
            <OrcaBotPicker />
            <p className="mt-1 text-[10px] leading-relaxed text-violet-900">
              发送会先存入修订队列，再把与复制相同的正文交给所选 bot 新开 chat；修订项状态与 Markdown 都不变。
            </p>
          </div>
        ) : null}

        {error ? (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
            {error}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-1.5 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy || !note.trim()}
            onClick={() => void submit('queue')}
            className="rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)] disabled:opacity-50"
          >
            存入收件箱
          </button>
          <button
            type="button"
            disabled={busy || !note.trim()}
            onClick={() => void submit('copy')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
            <span>存入并复制{mode === 'study' ? '伴学' : '交接'}上下文</span>
          </button>
          {orcaHandoffAvailable ? (
            <button
              type="button"
              disabled={busy || !sendEnabled}
              onClick={() => void submit('send')}
              title={orcaSelectedBot ? '先存入队列，再发送到所选 bot 的新 chat' : '请先选择 Orca bot'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              <span>存入并发送到 Orca</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );

  // 渲染到 body：避免被阅读页顶栏的 sticky / backdrop-blur 包含块限制，
  // 修正从孤点栏打开时弹窗位置与层级被压在页面内容里的问题。
  if (typeof document === 'undefined') return null;
  return createPortal(dialog, document.body);
}