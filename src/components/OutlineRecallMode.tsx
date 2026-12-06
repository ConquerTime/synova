'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { HeadingSection } from '@/lib/kb/types';

export function OutlineRecallMode({
  sections,
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
}: {
  sections: HeadingSection[];
  currentRelPath: string;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
}) {
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());

  if (sections.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--ink-secondary)]">
        当前文档没有 H2/H3 标题结构，建议切换回「原文阅读」或使用右侧「AI 抽测」。
      </div>
    );
  }

  const allRevealed = revealedIds.size === sections.length;

  const toggleOne = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
        <span>
          <strong>大纲盲讲模式</strong>：仅显示标题与加粗关键词锚点。先合上记忆口述每一节的核心原理与取舍，再点击展开核对。
        </span>
        <button
          type="button"
          onClick={() =>
            setRevealedIds(
              allRevealed ? new Set() : new Set(sections.map((s) => s.id))
            )
          }
          className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-white px-2.5 py-1 font-medium text-blue-800 hover:bg-blue-50"
        >
          {allRevealed ? (
            <>
              <EyeOff className="h-3.5 w-3.5" />
              <span>全部折叠</span>
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" />
              <span>全部展开核对</span>
            </>
          )}
        </button>
      </div>

      <div className="space-y-3">
        {sections.map((sec, idx) => {
          const isOpen = revealedIds.has(sec.id);
          return (
            <div
              key={sec.id}
              className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]"
            >
              <button
                type="button"
                onClick={() => toggleOne(sec.id)}
                className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-slate-400">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className={`font-semibold text-[var(--ink-primary)] ${
                        sec.level === 2 ? 'text-base' : 'text-sm'
                      }`}
                    >
                      {sec.heading}
                    </span>
                  </div>
                  {sec.anchors.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sec.anchors.slice(0, 10).map((anchor) => (
                        <span
                          key={anchor}
                          className="rounded bg-[var(--bg-tint)] px-2 py-0.5 text-xs font-medium text-slate-700"
                        >
                          {anchor}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-xs font-medium text-[var(--ink-secondary)]">
                  {isOpen ? (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" />
                      <span>收起原文</span>
                    </>
                  ) : (
                    <>
                      <ChevronRight className="h-3.5 w-3.5" />
                      <span>展开核对</span>
                    </>
                  )}
                </span>
              </button>

              {isOpen && (
                <div className="border-t border-[var(--line-hairline)] px-5 py-4">
                  <MarkdownRenderer
                    markdown={sec.bodyMarkdown}
                    currentRelPath={currentRelPath}
                    existingDocIds={existingDocIds}
                    onNavigateDoc={onNavigateDoc}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
