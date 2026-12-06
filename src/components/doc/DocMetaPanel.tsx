'use client';

import { Clock, FileCode2, ListTree } from 'lucide-react';
import { formatRelativeTime } from '@/lib/kb/ui-meta';
import type { KbDocDetail } from '@/lib/kb/types';
import { RouteMembershipCard } from './RouteMembershipCard';

export function DocMetaPanel({ doc }: { doc: KbDocDetail }) {
  const isHtml = doc.kind === 'html';

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-secondary)]">
          <span className="tabular-nums">{doc.wordCount} 字</span>
          {isHtml ? (
            <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700">
              <FileCode2 className="h-3 w-3" />
              HTML 原始资料
            </span>
          ) : (
            <span className="tabular-nums">{doc.sectionCount} 节</span>
          )}
          {doc.mermaidCount > 0 && (
            <span className="tabular-nums">{doc.mermaidCount} 张架构图</span>
          )}
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            <span>更新于 {formatRelativeTime(doc.mtimeIso)}</span>
          </span>
          <span className="font-mono text-[11px]">
            出链 {doc.outboundCount} · 反链 {doc.backlinkCount}
          </span>
        </div>

        {doc.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {doc.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-secondary)]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {!isHtml && <RouteMembershipCard docId={doc.id} />}

      {doc.excerpt && (
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3.5">
          <div className="mb-1 text-[11px] font-semibold text-[var(--ink-secondary)]">
            内容摘要
          </div>
          <p className="text-xs leading-relaxed text-[var(--ink-primary)]">
            {doc.excerpt}
          </p>
        </div>
      )}

      {isHtml ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-800">
          HTML 原始资料以沙箱 iframe 原样预览，不提供 Markdown 章节大纲、复习与 AI 抽测。
        </div>
      ) : (
        <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between border-b border-[var(--line-hairline)] px-4 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
              <ListTree className="h-3.5 w-3.5 text-blue-600" />
              <span>章节大纲 (H2 / H3)</span>
            </div>
            <span className="tabular-nums font-mono text-[11px] text-[var(--ink-secondary)]">
              {doc.sections.length} 节
            </span>
          </div>

          {doc.sections.length === 0 ? (
            <div className="p-4 text-xs text-slate-400">
              该文档暂无 H2 / H3 章节标题
            </div>
          ) : (
            <ul className="divide-y divide-[var(--line-hairline)]/60 px-4 py-1.5">
              {doc.sections.map((sec) => (
                <li
                  key={sec.id}
                  className={`py-2 ${sec.level === 3 ? 'pl-4' : ''}`}
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 shrink-0 font-mono text-[10px] text-slate-400">
                      H{sec.level}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-xs ${
                          sec.level === 2
                            ? 'font-semibold text-[var(--ink-primary)]'
                            : 'font-medium text-[var(--ink-secondary)]'
                        }`}
                      >
                        {sec.heading}
                      </div>
                      {sec.anchors.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {sec.anchors.slice(0, 3).map((anchor, idx) => (
                            <span
                              key={`${sec.id}-a-${idx}`}
                              className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)]"
                            >
                              {anchor}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}