'use client';

import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, History, Link2Off } from 'lucide-react';
import { LocalPlanetGraph } from './LocalPlanetGraph';
import { RouteMembershipCard } from './doc/RouteMembershipCard';
import { docHref, LAYER_META, MASTERY_META } from '@/lib/kb/ui-meta';
import type { BrokenLink, DocReviewRecord, KbDocSummary } from '@/lib/kb/types';

function LinkGroup({
  title,
  items,
  direction,
  onNavigateDoc,
}: {
  title: string;
  items: KbDocSummary[];
  direction: 'in' | 'out';
  onNavigateDoc?: (docId: string) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-[var(--ink-secondary)]">
        <span>{title}</span>
        <span className="tabular-nums font-mono">{items.length}</span>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400">暂无</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => {
            const className =
              'flex items-start gap-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs transition hover:border-blue-300 hover:bg-blue-50/40';
            const content = (
              <>
                {direction === 'in' ? (
                  <ArrowDownLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                ) : (
                  <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-[var(--ink-primary)]">
                    {item.title}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                    <span>{LAYER_META[item.layer].shortLabel}</span>
                    <span>·</span>
                    <span className="truncate">{item.domain}</span>
                  </div>
                </div>
              </>
            );

            return (
              <li key={item.id}>
                {onNavigateDoc ? (
                  <a
                    href={docHref(item.id)}
                    className={className}
                    onClick={(event) => {
                      if (
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey
                      ) {
                        return;
                      }
                      event.preventDefault();
                      onNavigateDoc(item.id);
                    }}
                  >
                    {content}
                  </a>
                ) : (
                  <Link href={docHref(item.id)} className={className}>
                    {content}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ContextDrawer({
  currentDocId,
  docKind = 'md',
  neighbors,
  brokenLinks,
  reviewRecord,
  onNavigateDoc,
}: {
  currentDocId: string;
  docKind?: 'md' | 'html';
  neighbors: {
    sources: KbDocSummary[];
    prereqs: KbDocSummary[];
    related: KbDocSummary[];
    backlinks: KbDocSummary[];
  };
  brokenLinks: BrokenLink[];
  reviewRecord: DocReviewRecord | null;
  onNavigateDoc?: (docId: string) => void;
}) {
  const mastery = reviewRecord?.mastery ?? 'untested';
  const masteryMeta = MASTERY_META[mastery];

  return (
    <div className="space-y-5 text-sm">
      {docKind === 'html' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          HTML 原始资料为只读预览，不参与 FSRS 复习、学习模式与知识图谱。
        </div>
      )}

      {docKind !== 'html' && (
        <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--ink-primary)]">学习与复习档案</span>
            <span
              className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${masteryMeta.badgeClass}`}
            >
              {masteryMeta.label}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-[var(--ink-secondary)]">
            <div>
              累计自测：<strong className="text-[var(--ink-primary)]">{reviewRecord?.reviewCount ?? 0}</strong> 次
            </div>
            <div>
              下次到期：<strong className="font-mono text-[var(--ink-primary)]">{reviewRecord?.dueDate ?? '未排期'}</strong>
            </div>
          </div>
        </div>
      )}

      {docKind !== 'html' && <RouteMembershipCard docId={currentDocId} />}

      {docKind !== 'html' && (
        <LocalPlanetGraph docId={currentDocId} onNavigateDoc={onNavigateDoc} />
      )}

      <LinkGroup
        title="上游原始资料 (Sources)"
        items={neighbors.sources}
        direction="in"
        onNavigateDoc={onNavigateDoc}
      />
      <LinkGroup
        title="前置依赖 (Prereqs)"
        items={neighbors.prereqs}
        direction="in"
        onNavigateDoc={onNavigateDoc}
      />
      <LinkGroup
        title="实战与关联 (Related)"
        items={neighbors.related}
        direction="out"
        onNavigateDoc={onNavigateDoc}
      />
      <LinkGroup
        title="反向引用 (Backlinks)"
        items={neighbors.backlinks}
        direction="in"
        onNavigateDoc={onNavigateDoc}
      />

      {brokenLinks.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            <Link2Off className="h-3.5 w-3.5" />
            <span>发现 {brokenLinks.length} 条断链</span>
          </div>
          <ul className="space-y-1 font-mono text-[11px]">
            {brokenLinks.map((b, i) => (
              <li key={i}>{b.rawTarget}</li>
            ))}
          </ul>
        </div>
      )}

      {reviewRecord && reviewRecord.logs.length > 0 && (
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-secondary)]">
            <History className="h-3.5 w-3.5" />
            <span>最近复习记录</span>
          </div>
          <ul className="space-y-1.5 text-xs">
            {[...reviewRecord.logs]
              .reverse()
              .slice(0, 5)
              .map((log, i) => (
                <li
                  key={i}
                  className="flex items-center justify-between rounded border border-[var(--line-hairline)] bg-white px-2.5 py-1.5"
                >
                  <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                    {log.timestamp.slice(0, 10)}
                  </span>
                  <span className="font-medium text-[var(--ink-primary)]">
                    {log.rating.toUpperCase()} · +{log.scheduledDays} 天
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}
