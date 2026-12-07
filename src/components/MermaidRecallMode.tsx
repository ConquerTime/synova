'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Flag } from 'lucide-react';
import { MermaidDiagram } from './MermaidDiagram';
import { MarkdownRenderer } from './MarkdownRenderer';
import { reconcileMermaidWeakSpots, type MatchedWeakSpot } from '@/lib/kb/weak-spots';
import type { HeadingSection, MermaidBlock, WeakSpotRecord } from '@/lib/kb/types';

export function MermaidRecallMode({
  blocks,
  sections,
  weakSpots,
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
  onToggleWeakSpot,
  onCleanupDrifted,
  defaultOnlyWeak = false,
}: {
  blocks: MermaidBlock[];
  sections: HeadingSection[];
  weakSpots?: Record<string, WeakSpotRecord>;
  currentRelPath: string;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
  onToggleWeakSpot?: (block: MermaidBlock, activeMatch: MatchedWeakSpot | null) => void;
  onCleanupDrifted?: (keys: string[]) => void;
  defaultOnlyWeak?: boolean;
}) {
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [onlyWeak, setOnlyWeak] = useState(defaultOnlyWeak);

  const { matched, drifted } = useMemo(
    () => reconcileMermaidWeakSpots(blocks, weakSpots),
    [blocks, weakSpots]
  );
  const matchByCurrentKey = useMemo(() => {
    const map = new Map<string, MatchedWeakSpot>();
    for (const item of matched) map.set(item.currentKey, item);
    return map;
  }, [matched]);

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

  const visibleBlocks = onlyWeak
    ? blocks.filter((block) => matchByCurrentKey.has(block.weakSpotKey))
    : blocks;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
        <span className="min-w-0 flex-1">
          <strong>Mermaid 图表盲讲</strong>：看着下方流程图/架构图口述每个节点的职责、数据流向与异常处理，讲完再展开对应章节核对；讲不清的图可单独标红。
        </span>
        <button
          type="button"
          onClick={() => setOnlyWeak((prev) => !prev)}
          aria-pressed={onlyWeak}
          className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1 font-medium ${
            onlyWeak
              ? 'border-red-300 bg-red-50 text-red-700'
              : 'border-blue-300 bg-white text-blue-800 hover:bg-blue-50'
          }`}
        >
          <Flag className="h-3.5 w-3.5" />
          <span>{onlyWeak ? '显示全部图表' : `只看卡壳 (${matched.length})`}</span>
        </button>
      </div>

      {visibleBlocks.length === 0 ? (
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--ink-secondary)]">
          当前没有未消红的卡壳 Mermaid 图表。可以切回全部图表继续盲讲。
        </div>
      ) : (
        visibleBlocks.map((block, idx) => {
          const matchingSection = sections.find(
            (s) => s.heading === block.heading || s.bodyMarkdown.includes(block.code)
          );
          const isOpen = revealed.has(block.id);
          const activeMatch = matchByCurrentKey.get(block.weakSpotKey) ?? null;

          return (
            <div
              key={block.id}
              className={`rounded-xl border bg-[var(--bg-surface)] p-5 ${
                activeMatch
                  ? 'border-red-200 ring-1 ring-red-100'
                  : 'border-[var(--line-hairline)]'
              }`}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[var(--ink-primary)]">
                  图 {idx + 1} · {block.heading}
                  {activeMatch && (
                    <span className="ml-2 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                      卡壳{activeMatch.stuckCount > 1 ? ` ×${activeMatch.stuckCount}` : ''}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!onToggleWeakSpot}
                    onClick={() => onToggleWeakSpot?.(block, activeMatch)}
                    title={
                      activeMatch
                        ? '消红该 Mermaid 图块（手动）'
                        : '标记该 Mermaid 图块讲不通'
                    }
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      activeMatch
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                        : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span>{activeMatch ? '已卡壳' : '卡壳'}</span>
                  </button>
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
        })
      )}

      {drifted.length > 0 && onCleanupDrifted && (
        <details className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          <summary className="cursor-pointer font-medium">
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
            原文图表已变更或删除的旧卡壳项（{drifted.length}）· 一键清理
          </summary>
          <div className="mt-2 space-y-1.5">
            {drifted.map((item) => (
              <div key={item.key} className="truncate text-[11px] text-amber-800">
                {item.titleSnapshot} · 复发 {item.stuckCount} 次
              </div>
            ))}
            <button
              type="button"
              onClick={() => onCleanupDrifted(drifted.map((item) => item.key))}
              className="mt-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
            >
              清理这 {drifted.length} 条漂移卡壳项
            </button>
          </div>
        </details>
      )}
    </div>
  );
}