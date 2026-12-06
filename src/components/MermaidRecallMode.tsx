'use client';

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { MermaidDiagram } from './MermaidDiagram';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { HeadingSection, MermaidBlock } from '@/lib/kb/types';

export function MermaidRecallMode({
  blocks,
  sections,
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
}: {
  blocks: MermaidBlock[];
  sections: HeadingSection[];
  currentRelPath: string;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
}) {
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());

  if (blocks.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--ink-secondary)]">
        当前文档暂未包含 Mermaid 图表。
      </div>
    );
  }

  const toggle = (id: string) => {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
        <strong>Mermaid 图表盲讲</strong>：看着下方流程图/架构图口述每个节点的职责、数据流向与异常处理，讲完再展开对应章节核对。
      </div>

      {blocks.map((block, idx) => {
        const matchingSection = sections.find(
          (s) => s.heading === block.heading || s.bodyMarkdown.includes(block.code)
        );
        const isOpen = revealed.has(block.id);

        return (
          <div
            key={block.id}
            className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[var(--ink-primary)]">
                图 {idx + 1} · {block.heading}
              </div>
              {matchingSection && (
                <button
                  type="button"
                  onClick={() => toggle(block.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
                >
                  {isOpen ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      <span>隐藏文字对照</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      <span>展开章节对照</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <MermaidDiagram code={block.code} />

            {isOpen && matchingSection && (
              <div className="mt-4 border-t border-[var(--line-hairline)] pt-4">
                <MarkdownRenderer
                  markdown={matchingSection.bodyMarkdown}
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
  );
}
