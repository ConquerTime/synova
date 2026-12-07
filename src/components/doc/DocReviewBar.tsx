'use client';

import { STATUS_META } from '@/lib/kb/ui-meta';
import type { DocStatus, FsrsRatingKey, KbDocDetail } from '@/lib/kb/types';

const RATING_BUTTONS: ReadonlyArray<{
  key: FsrsRatingKey;
  label: string;
  hint: string;
  className: string;
}> = [
  {
    key: 'again',
    label: '没记住',
    hint: '重来',
    className: 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100',
  },
  {
    key: 'hard',
    label: '模糊',
    hint: '过两天',
    className: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
  },
  {
    key: 'good',
    label: '讲得清',
    hint: '正常排期',
    className: 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100',
  },
  {
    key: 'easy',
    label: '很稳',
    hint: '拉长间隔',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100',
  },
];

export function DocReviewBar({
  doc,
  busy,
  notice,
  onRate,
  onStatusChange,
  compact = false,
  hasActiveWeakSpots = false,
}: {
  doc: KbDocDetail;
  busy: boolean;
  notice: string;
  onRate: (rating: FsrsRatingKey) => void;
  onStatusChange: (status: DocStatus) => void;
  /** Inline toolbar variant: collapses rating buttons into a dropdown on narrow containers. */
  compact?: boolean;
  /** 存在未消红卡壳点时轻量建议 Hard；不拦截 Good / Easy。 */
  hasActiveWeakSpots?: boolean;
}) {
  const ratingButtons = RATING_BUTTONS.map((btn) => {
    const suggested = hasActiveWeakSpots && btn.key === 'hard';
    return (
      <button
        key={btn.key}
        type="button"
        disabled={busy}
        onClick={() => onRate(btn.key)}
        title={`${btn.label} · ${btn.hint}${suggested ? ' · 建议先聚焦卡壳小节' : ''}`}
        aria-label={`${btn.label} · ${btn.hint}`}
        className={`rounded-lg border ${
          compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
        } font-medium transition disabled:opacity-50 ${btn.className} ${
          suggested ? 'ring-2 ring-amber-300 ring-offset-1' : ''
        }`}
      >
        {btn.label}
        {suggested && (
          <span className="ml-1 rounded bg-amber-200/80 px-1 py-px text-[9px] font-semibold text-amber-900">
            建议
          </span>
        )}
      </button>
    );
  });

  return (
    <div
      className={
        compact
          ? 'flex flex-wrap items-center gap-x-3 gap-y-2 text-xs'
          : 'flex flex-wrap items-center justify-between gap-3 text-xs'
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[var(--ink-secondary)]">消化阶段：</span>
        <select
          value={doc.status}
          onChange={(e) => onStatusChange(e.target.value as DocStatus)}
          className={`rounded-md border px-2 py-1 text-xs font-medium ${STATUS_META[doc.status].className}`}
        >
          <option value="inbox">待阅读 (inbox)</option>
          <option value="digesting">消化中 (digesting)</option>
          <option value="evergreen">常青成文 (evergreen)</option>
          <option value="stale">待更新 (stale)</option>
        </select>
        {notice && (
          <span className="font-medium text-emerald-700">{notice}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {hasActiveWeakSpots && (
          <span
            className="mr-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
            title="评分不会自动清除卡壳标记；建议先针对卡壳小节选择「模糊」。"
          >
            有未消红卡壳点
          </span>
        )}
        <span className="mr-1 text-[var(--ink-secondary)]">打卡：</span>
        {compact ? (
          <>
            <div className="hidden flex-wrap items-center gap-1.5 @4xl:flex">
              {ratingButtons}
            </div>
            <select
              value=""
              disabled={busy}
              onChange={(e) => {
                if (!e.target.value) return;
                onRate(e.target.value as FsrsRatingKey);
              }}
              aria-label="打卡"
              className="rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1.5 text-xs font-medium text-[var(--ink-primary)] disabled:opacity-50 @4xl:hidden"
            >
              <option value="">选择打卡结果…</option>
              {RATING_BUTTONS.map((btn) => (
                <option key={btn.key} value={btn.key}>
                  {btn.label} · {btn.hint}
                </option>
              ))}
            </select>
          </>
        ) : (
          ratingButtons
        )}
      </div>
    </div>
  );
}