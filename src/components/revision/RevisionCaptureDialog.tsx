'use client';

import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { describeAnchor } from '@/lib/kb/revision-queue/anchors';
import type { RevisionAnchor, RevisionAiSnapshot, RevisionIntent } from '@/lib/kb/revision-queue/types';
import type { KbDocDetail } from '@/lib/kb/types';

const INTENT_OPTIONS: Array<{ value: RevisionIntent; label: string }> = [
  { value: 'deepen', label: '补充深化' },
  { value: 'verify', label: '修正核实' },
  { value: 'distill-wiki', label: '提炼进 wiki' },
  { value: 'fix-link', label: '修复链接' },
];

export function RevisionCaptureDialog({
  open,
  doc,
  anchor,
  defaultNote = '',
  aiSnapshot = null,
  title = '记录修订项',
  onClose,
}: {
  open: boolean;
  doc: KbDocDetail;
  anchor: RevisionAnchor;
  defaultNote?: string;
  aiSnapshot?: RevisionAiSnapshot | null;
  title?: string;
  onClose: () => void;
}) {
  const { createRevisionItem, openQueueDrawer } = useKb();
  const [note, setNote] = useState(defaultNote);
  const [intent, setIntent] = useState<RevisionIntent | null>(null);
  const [targetPath, setTargetPath] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNote(defaultNote);
    setIntent(doc.layer === 'sources' ? 'distill-wiki' : null);
    setTargetPath('');
    setError('');
    setBusy(false);
  }, [open, defaultNote, doc.layer, anchor.kind, anchor.quote, anchor.heading]);

  if (!open) return null;

  const isHtml = doc.kind === 'html';
  const isSources = doc.layer === 'sources';

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await createRevisionItem({
        channel: 'doc-reader',
        relPath: doc.relPath,
        note,
        anchor,
        intent: intent ?? undefined,
        targetPath: isSources && targetPath.trim() ? targetPath.trim() : undefined,
        aiSnapshot,
      });
      onClose();
      openQueueDrawer({ relPath: doc.relPath });
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入修订队列失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="关闭"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/25"
      />
      <div className="relative w-full max-w-lg rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">{title}</h2>
            <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
              {doc.relPath} · {doc.layer} 层{isHtml ? ' · HTML 原始资料' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭修订项捕获"
            className="rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px] text-[var(--ink-secondary)]">
          <div className="font-medium text-[var(--ink-primary)]">已捕获锚点</div>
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
              isHtml
                ? '例如：把这篇原始资料的核心结论提炼进 wiki 对比专题'
                : '例如：这里缺一组正反对比，补上取舍边界'
            }
            className="mt-1 w-full resize-none rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 text-xs font-normal text-[var(--ink-primary)] focus:border-blue-600 focus:outline-none"
          />
        </label>

        <div className="mt-2.5">
          <div className="text-[11px] font-medium text-[var(--ink-primary)]">快捷意图（可选）</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {INTENT_OPTIONS.map((option) => (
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

        {isSources ? (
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

        {error ? (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
            {error}
          </div>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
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
            onClick={() => void submit()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>加入修订队列</span>
          </button>
        </div>
      </div>
    </div>
  );
}