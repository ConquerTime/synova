'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ArrowUpRight, FileCode2, FileText } from 'lucide-react';
import type { FolderTreeNode } from '@/lib/kb/directory-tree';
import {
  docHref,
  formatRelativeTime,
  LAYER_META,
  MASTERY_META,
} from '@/lib/kb/ui-meta';
import type { KbDocSummary, ReviewStateFile } from '@/lib/kb/types';
import { MasteryDistributionBar } from './InspectorPrimitives';

export function RootOverviewPanel({
  roots,
  visibleDocs,
  reviewState,
  totalFoldersCount,
  onSelectFolder,
  onLocateDoc,
}: {
  roots: FolderTreeNode[];
  visibleDocs: KbDocSummary[];
  reviewState: ReviewStateFile;
  totalFoldersCount: number;
  onSelectFolder: (folderPath: string) => void;
  onLocateDoc: (docId: string) => void;
}) {
  const recentVisibleDocs = useMemo(
    () => [...visibleDocs].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 6),
    [visibleDocs]
  );

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              目录工作台概览
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              单击左侧任意目录或文档即可在此处预览摘要、章节大纲与上下游关联；双击或按 Enter 直接进入阅读。
            </p>
          </div>
          <span className="tabular-nums rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono text-xs text-[var(--ink-secondary)]">
            共 {visibleDocs.length} 篇文档 · {totalFoldersCount} 个目录
          </span>
        </div>

        {/* Layer Cards */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold text-[var(--ink-secondary)]">
            四层架构目录
          </h3>
          {roots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--line-hairline)] p-6 text-center text-xs text-slate-400">
              当前筛选下暂无目录
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {roots.map((root) => {
                const meta = LAYER_META[root.layer];
                return (
                  <button
                    key={root.id}
                    type="button"
                    onClick={() => onSelectFolder(root.path)}
                    className="flex flex-col gap-2.5 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4 text-left transition hover:border-blue-300 hover:bg-blue-50/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: meta.barColor }}
                        />
                        <span className="text-sm font-semibold text-[var(--ink-primary)]">
                          {meta.shortLabel}
                        </span>
                        <span className="text-xs text-[var(--ink-secondary)]">
                          {meta.label}
                        </span>
                      </span>
                      <span className="tabular-nums font-mono text-xs font-semibold text-[var(--ink-secondary)]">
                        {root.docCount}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--ink-secondary)]">
                      {meta.description}
                    </p>
                    <MasteryDistributionBar
                      counts={root.masteryCounts}
                      total={root.docCount}
                      compact
                    />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Docs */}
        {recentVisibleDocs.length > 0 && (
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[var(--ink-secondary)]">
              最近更新文档
            </h3>
            <ul className="divide-y divide-[var(--line-hairline)] overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
              {recentVisibleDocs.map((doc) => {
                const mastery = reviewState.docs[doc.id]?.mastery ?? 'untested';
                const isHtml = doc.kind === 'html';
                return (
                  <li
                    key={doc.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 transition hover:bg-slate-50"
                  >
                    <button
                      type="button"
                      onClick={() => onLocateDoc(doc.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {isHtml ? (
                            <FileCode2
                              className="h-3.5 w-3.5 shrink-0 text-amber-600"
                              aria-label="HTML 原始资料"
                            />
                          ) : (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: MASTERY_META[mastery].dotColor }}
                            />
                          )}
                          <span className="truncate text-sm font-medium text-[var(--ink-primary)]">
                            {doc.title}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ink-secondary)]">
                          <span className="truncate">{doc.relPath}</span>
                          <span>·</span>
                          <span>{formatRelativeTime(doc.mtimeIso)}</span>
                        </div>
                      </div>
                    </button>

                    <Link
                      href={docHref(doc.id)}
                      title={`进入阅读《${doc.title}》`}
                      aria-label={`进入阅读《${doc.title}》`}
                      className="shrink-0 rounded p-1 text-slate-400 hover:bg-[var(--bg-tint)] hover:text-blue-700"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
