'use client';

import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Link2Off,
  Route,
} from 'lucide-react';
import { LAYER_META } from '@/lib/kb/ui-meta';
import {
  computeRouteProgress,
  isRouteDocCompleted,
  validRouteMembers,
} from '@/lib/kb/reading-route';
import type { ReadingRouteProgress } from '@/lib/kb/reading-route';
import type { KbRoute } from '@/lib/kb/types';

const NAV_BUTTON =
  'inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)] disabled:cursor-not-allowed disabled:opacity-40';

export function DocRouteBar({
  route,
  currentDocId,
  progress,
  open,
  onToggleOpen,
  onNavigate,
  onSetCompleted,
  onBackToMap,
  compact = false,
}: {
  route: KbRoute;
  currentDocId: string;
  progress: ReadingRouteProgress;
  open: boolean;
  onToggleOpen: () => void;
  onNavigate: (docId: string) => void;
  onSetCompleted: (docId: string, completed: boolean) => void;
  onBackToMap: () => void;
  /** 全屏阅读：贴着覆盖层顶部，不额外占页面高度。 */
  compact?: boolean;
}) {
  const valid = validRouteMembers(route);
  const currentIndex = valid.findIndex((member) => member.docId === currentDocId);
  const prev = currentIndex > 0 ? valid[currentIndex - 1] : null;
  const next =
    currentIndex >= 0 && currentIndex < valid.length - 1
      ? valid[currentIndex + 1]
      : null;
  const { completed, total, ratio } = computeRouteProgress(route, progress);
  let validNumber = 0;
  const numberedMembers = route.members.map((member) => ({
    member,
    number: member.broken || !member.docId ? null : ++validNumber,
  }));

  return (
    <div
      className={`border-b border-[var(--line-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur ${
        compact ? 'sticky top-0 z-20' : ''
      }`}
    >
      <div
        className={`mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 ${
          compact ? 'px-4 py-2 pr-28' : 'px-6 py-2.5'
        }`}
      >
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          aria-controls="doc-route-list"
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
        >
          <Route className="h-3.5 w-3.5 text-blue-600" />
          <span>路线</span>
          {open ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronDown className="h-3 w-3" />
          )}
        </button>

        <span
          className="min-w-0 max-w-[18rem] truncate text-xs font-semibold text-[var(--ink-primary)]"
          title={route.title}
        >
          {route.title}
        </span>

        <span className="shrink-0 font-mono text-[11px] text-[var(--ink-secondary)]">
          第 {currentIndex >= 0 ? currentIndex + 1 : '?'} / {total} 篇
        </span>

        <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-slate-100 sm:block">
          <div
            className="h-full rounded-full bg-blue-500 transition-[width]"
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        </div>
        <span className="shrink-0 font-mono text-[11px] text-[var(--ink-secondary)]">
          已完成 {completed}/{total}
        </span>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => prev && onNavigate(prev.docId)}
            disabled={!prev}
            className={NAV_BUTTON}
            title="上一篇（快捷键 [）"
          >
            <ChevronLeft className="h-3 w-3" />
            <span>上一篇</span>
          </button>
          <button
            type="button"
            onClick={() => (next ? onNavigate(next.docId) : onBackToMap())}
            className={NAV_BUTTON}
            title={next ? '下一篇（快捷键 ]）' : '回到地图'}
          >
            <span>{next ? '下一篇' : '回到地图'}</span>
            <ChevronRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {open && (
        <div
          id="doc-route-list"
          className={`mx-auto max-w-7xl border-t border-[var(--line-hairline)] ${
            compact ? 'px-4' : 'px-6'
          }`}
        >
          <ol className="max-h-64 divide-y divide-[var(--line-hairline)]/60 overflow-y-auto py-1">
            {numberedMembers.map(({ member, number }, idx) => {
              const done = member.docId
                ? isRouteDocCompleted(progress, member.docId)
                : false;
              const isCurrent = member.docId === currentDocId;
              const layerMeta = member.layer ? LAYER_META[member.layer] : null;

              return (
                <li
                  key={`${member.docId ?? member.rawTarget}-${idx}`}
                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${
                    isCurrent ? 'bg-blue-50' : ''
                  }`}
                >
                  <span className="w-5 shrink-0 text-right font-mono text-[10px] text-[var(--ink-secondary)]">
                    {number ?? '—'}
                  </span>

                  {member.docId ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSetCompleted(member.docId!, !done)
                      }
                      aria-label={done ? '标记为未完成' : '标记为已完成'}
                      title={done ? '标记为未完成' : '标记为已完成'}
                      className="shrink-0 text-emerald-600 hover:text-emerald-700"
                    >
                      {done ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <Circle className="h-4 w-4 text-slate-300" />
                      )}
                    </button>
                  ) : (
                    <Link2Off className="h-4 w-4 shrink-0 text-amber-500" />
                  )}

                  {member.docId ? (
                    <button
                      type="button"
                      onClick={() => onNavigate(member.docId!)}
                      className={`min-w-0 flex-1 truncate text-left text-xs ${
                        isCurrent
                          ? 'font-semibold text-blue-900'
                          : 'text-[var(--ink-primary)] hover:text-blue-700'
                      }`}
                      title={member.rawTarget}
                    >
                      {member.title}
                    </button>
                  ) : (
                    <span
                      className="min-w-0 flex-1 truncate text-xs text-amber-700"
                      title={member.rawTarget}
                    >
                      {member.title}
                    </span>
                  )}

                  {member.broken || !member.docId ? (
                    <span className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                      断链
                    </span>
                  ) : layerMeta ? (
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${layerMeta.badgeClass}`}
                    >
                      {layerMeta.shortLabel}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}