'use client';

import Link from 'next/link';
import { ArrowUpRight, ChevronRight, FileCode2, Home } from 'lucide-react';
import { getFilenameFromRelPath, type MasteryCounts } from '@/lib/kb/directory-tree';
import { docHref, MASTERY_META, STATUS_META } from '@/lib/kb/ui-meta';
import type { KbDocSummary, MasteryLevel, ReviewStateFile } from '@/lib/kb/types';

const MASTERY_ORDER: readonly MasteryLevel[] = [
  'strong',
  'partial',
  'gap',
  'untested',
];

export function MasteryDistributionBar({
  counts,
  total,
  compact = false,
}: {
  counts: MasteryCounts;
  total: number;
  compact?: boolean;
}) {
  const safeTotal = Math.max(
    1,
    counts.strong + counts.partial + counts.gap + counts.untested || total
  );
  return (
    <div className="space-y-1.5">
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
        {MASTERY_ORDER.map((key) => {
          const val = counts[key];
          if (val === 0) return null;
          const meta = MASTERY_META[key];
          return (
            <div
              key={key}
              style={{
                width: `${(val / safeTotal) * 100}%`,
                backgroundColor: meta.dotColor,
              }}
              title={`${meta.label}: ${val} 篇`}
            />
          );
        })}
      </div>
      {!compact && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--ink-secondary)]">
          {MASTERY_ORDER.map((key) => {
            const meta = MASTERY_META[key];
            return (
              <span key={key} className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: meta.dotColor }}
                />
                <span>
                  {meta.label} {counts[key]}
                </span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PathBreadcrumb({
  segments,
  isLastFile,
  onSelectRoot,
  onSelectFolder,
}: {
  segments: string[];
  isLastFile: boolean;
  onSelectRoot: () => void;
  onSelectFolder: (folderPath: string) => void;
}) {
  return (
    <nav
      aria-label="目录面包屑"
      className="flex flex-wrap items-center gap-1 text-xs text-[var(--ink-secondary)]"
    >
      <button
        type="button"
        onClick={onSelectRoot}
        className="inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
      >
        <Home className="h-3 w-3" />
        <span>全部目录</span>
      </button>
      {segments.map((seg, idx) => {
        const isLast = idx === segments.length - 1;
        const folderPath = segments.slice(0, idx + 1).join('/');
        return (
          <span key={folderPath} className="inline-flex items-center gap-1">
            <ChevronRight className="h-3 w-3 text-slate-300" />
            {isLast && isLastFile ? (
              <span className="whitespace-nowrap font-mono text-[11px] font-medium text-[var(--ink-primary)]">
                {seg}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onSelectFolder(folderPath)}
                className={`whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[11px] transition ${
                  isLast
                    ? 'bg-[var(--bg-tint)] font-semibold text-[var(--ink-primary)]'
                    : 'hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {seg}
              </button>
            )}
          </span>
        );
      })}
    </nav>
  );
}

export function FolderDocRow({
  doc,
  reviewState,
  onLocateDoc,
}: {
  doc: KbDocSummary;
  reviewState: ReviewStateFile;
  onLocateDoc: (docId: string) => void;
}) {
  const mastery = reviewState.docs[doc.id]?.mastery ?? 'untested';
  const isHtml = doc.kind === 'html';
  return (
    <li className="flex items-center justify-between gap-2 px-3 py-2 transition hover:bg-slate-50">
      <button
        type="button"
        onClick={() => onLocateDoc(doc.id)}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        {isHtml ? (
          <FileCode2
            className="h-3.5 w-3.5 shrink-0 text-amber-600"
            aria-label="HTML 原始资料"
          />
        ) : (
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: MASTERY_META[mastery].dotColor }}
            title={MASTERY_META[mastery].label}
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-[var(--ink-primary)]">
            {doc.title}
          </div>
          <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--ink-secondary)]">
            {getFilenameFromRelPath(doc.relPath)} · 出链 {doc.outboundCount} · 反链{' '}
            {doc.backlinkCount}
          </div>
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
        {isHtml ? (
          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
            HTML
          </span>
        ) : (
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_META[doc.status].className}`}
          >
            {STATUS_META[doc.status].label}
          </span>
        )}
        <Link
          href={docHref(doc.id)}
          title={`进入阅读《${doc.title}》`}
          aria-label={`进入阅读《${doc.title}》`}
          className="rounded p-1 text-slate-400 hover:bg-[var(--bg-tint)] hover:text-blue-700"
        >
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </li>
  );
}
