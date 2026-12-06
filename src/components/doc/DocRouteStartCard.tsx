'use client';

import Link from 'next/link';
import { ArrowRight, CheckCircle2, Route } from 'lucide-react';
import {
  buildRouteHref,
  computeRouteProgress,
  resolveRouteResumeDocId,
  validRouteMembers,
} from '@/lib/kb/reading-route';
import type { ReadingRouteProgress } from '@/lib/kb/reading-route';
import type { KbRoute } from '@/lib/kb/types';

export function DocRouteStartCard({
  route,
  progress,
}: {
  route: KbRoute;
  progress: ReadingRouteProgress;
}) {
  const { completed, total, ratio } = computeRouteProgress(route, progress);
  const resumeId = resolveRouteResumeDocId(route, progress);
  const valid = validRouteMembers(route);
  const resume = valid.find((member) => member.docId === resumeId) ?? null;
  const firstId = valid[0]?.docId ?? null;
  const hasProgress = progress.lastDocId !== null || completed > 0;

  return (
    <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-900">
            <Route className="h-3.5 w-3.5" />
            <span>阅读路线</span>
          </div>
          <p className="mt-1 text-sm font-semibold text-[var(--ink-primary)]">
            {route.title}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-secondary)]">
            共 {total} 篇 · 已完成 {completed} 篇
            {resume && hasProgress ? ` · 从《${resume.title}》继续` : ''}
          </p>
        </div>

        {resumeId ? (
          <Link
            href={buildRouteHref(resumeId, route.id)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800"
          >
            <span>{hasProgress ? '继续按地图阅读' : '开始按地图阅读'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        ) : (
          <span className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">
            路线暂无可阅读文档
          </span>
        )}
      </div>

      {total > 0 && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/80">
          <div
            className="h-full rounded-full bg-blue-500 transition-[width]"
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        </div>
      )}

      {completed > 0 && (
        <div className="mt-2 inline-flex items-center gap-1 text-[11px] text-emerald-700">
          <CheckCircle2 className="h-3 w-3" />
          <span>进度保存在本机浏览器；可随时从头开始。</span>
        </div>
      )}

      {hasProgress && firstId && firstId !== resumeId && (
        <Link
          href={buildRouteHref(firstId, route.id)}
          className="ml-3 mt-2 inline-block text-[11px] text-blue-700 hover:underline"
        >
          从头开始
        </Link>
      )}
    </div>
  );
}