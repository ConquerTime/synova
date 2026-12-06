'use client';

import Link from 'next/link';
import { AlertCircle } from 'lucide-react';
import { docHref, MASTERY_META } from '@/lib/kb/ui-meta';
import type { DomainCoverageRow, KbDocSummary, ReviewStateFile } from '@/lib/kb/types';

function DocPillList({
  docs,
  reviewState,
}: {
  docs: KbDocSummary[];
  reviewState: ReviewStateFile;
}) {
  if (docs.length === 0) {
    return <span className="text-xs text-slate-300">—</span>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {docs.map((d) => {
        const mastery = reviewState.docs[d.id]?.mastery ?? 'untested';
        return (
          <Link
            key={d.id}
            href={docHref(d.id)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-xs text-[var(--ink-primary)] transition hover:border-blue-300 hover:bg-blue-50/50"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: MASTERY_META[mastery].dotColor }}
            />
            <span className="max-w-[180px] truncate">{d.title}</span>
          </Link>
        );
      })}
    </div>
  );
}

export function CoverageMatrix({
  rows,
  reviewState,
}: {
  rows: DomainCoverageRow[];
  reviewState: ReviewStateFile;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line-hairline)] bg-[var(--bg-tint)] text-xs font-semibold text-[var(--ink-secondary)]">
              <th className="px-4 py-3">知识领域 (Domain)</th>
              <th className="px-4 py-3">原始资料 (Sources)</th>
              <th className="px-4 py-3">整理专题 (Wiki)</th>
              <th className="px-4 py-3">个人实战 (Self)</th>
              <th className="px-4 py-3">场景冲刺 (Spaces)</th>
              <th className="px-4 py-3">覆盖诊断</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line-hairline)] align-top">
            {rows.map((row) => {
              const missingWiki = row.sources.length > 0 && row.wiki.length === 0;
              const missingSelf = row.wiki.length > 0 && row.self.length === 0;
              return (
                <tr key={row.domain} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3.5">
                    <div className="font-mono text-xs font-semibold text-[var(--ink-primary)]">
                      {row.domain}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--ink-secondary)]">
                      共 {row.total} 篇 · 稳固 {row.strongCount} / 模糊 {row.partialCount}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <DocPillList docs={row.sources} reviewState={reviewState} />
                  </td>
                  <td className="px-4 py-3.5">
                    <DocPillList docs={row.wiki} reviewState={reviewState} />
                  </td>
                  <td className="px-4 py-3.5">
                    <DocPillList docs={row.self} reviewState={reviewState} />
                  </td>
                  <td className="px-4 py-3.5">
                    <DocPillList docs={row.spaces} reviewState={reviewState} />
                  </td>
                  <td className="px-4 py-3.5 text-xs">
                    {missingWiki ? (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800">
                        <AlertCircle className="h-3.5 w-3.5" />
                        有原始资料但缺 Wiki 整理
                      </span>
                    ) : missingSelf ? (
                      <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-blue-800">
                        <AlertCircle className="h-3.5 w-3.5" />
                        有理论专题但缺 Self 实战
                      </span>
                    ) : (
                      <span className="text-emerald-700">闭环完整</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
