'use client';

import { useState } from 'react';
import { BookOpenCheck, Loader2, MessageSquarePlus, NotebookPen } from 'lucide-react';
import { RevisionCaptureDialog } from '@/components/revision/RevisionCaptureDialog';
import { standaloneBarCopy } from '@/lib/kb/home-view';
import { LAYER_META } from '@/lib/kb/ui-meta';
import type { DocLearningStatus, KbDocDetail } from '@/lib/kb/types';

/**
 * 孤点单篇快学栏：仅命中共享孤点谓词且未带有效 `?plan=` / `?route=` 时显示。
 * 与 `DocPlanBar` / `DocRouteBar` 由 `resolveDocHeaderMode` 互斥裁决，绝不叠放。
 */
export function StandaloneBar({
  doc,
  status,
  busy,
  compact = false,
  onMarkLearned,
  onArchive,
}: {
  doc: KbDocDetail;
  status: DocLearningStatus;
  busy: boolean;
  compact?: boolean;
  onMarkLearned: () => void;
  onArchive: () => void;
}) {
  const [captureOpen, setCaptureOpen] = useState(false);
  const copy = standaloneBarCopy(status);
  const layerMeta = LAYER_META[doc.layer];

  if (!copy) return null;

  return (
    <div
      className={`border-b border-[var(--line-hairline)] bg-amber-50/60 backdrop-blur ${
        compact ? 'sticky top-0 z-20' : ''
      }`}
    >
      <div
        className={`mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 ${
          compact ? 'px-4 py-2 pr-28' : 'px-6 py-2.5'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900">
          <BookOpenCheck className="h-3.5 w-3.5" />
          孤点快学
        </span>

        <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${layerMeta.badgeClass}`}>
          {layerMeta.shortLabel}
        </span>

        <span className="min-w-0 max-w-[16rem] truncate text-[11px] text-[var(--ink-secondary)]">
          {doc.title}
        </span>

        <span className="hidden shrink-0 text-[11px] text-[var(--ink-secondary)] sm:inline">
          未加入任何活跃学习计划，可轻量消化或直接归档。
        </span>

        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCaptureOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-100"
            title="打开捕获弹窗并默认进入「伴学疑问 / 笔记」模式"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            记疑问给伴学
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onMarkLearned}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <NotebookPen className="h-3.5 w-3.5" />}
            {copy.primaryLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onArchive}
            className="rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] disabled:opacity-50"
          >
            {copy.archiveLabel}
          </button>
        </div>
      </div>

      <RevisionCaptureDialog
        open={captureOpen}
        doc={doc}
        anchor={{ kind: 'document' }}
        planId={null}
        defaultMode="study"
        defaultNote=""
        title="向伴学提问 / 记录笔记"
        onClose={() => setCaptureOpen(false)}
      />
    </div>
  );
}