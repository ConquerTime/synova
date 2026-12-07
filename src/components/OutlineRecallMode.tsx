'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Eye, EyeOff, Flag } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { reconcileHeadingWeakSpots, type MatchedWeakSpot } from '@/lib/kb/weak-spots';
import type { HeadingGroup, WeakSpotRecord } from '@/lib/kb/types';

export function OutlineRecallMode({
  groups,
  weakSpots,
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
  onToggleWeakSpot,
  onCleanupDrifted,
  defaultOnlyWeak = false,
}: {
  groups: HeadingGroup[];
  weakSpots?: Record<string, WeakSpotRecord>;
  currentRelPath: string;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
  onToggleWeakSpot?: (group: HeadingGroup, activeMatch: MatchedWeakSpot | null) => void;
  onCleanupDrifted?: (keys: string[]) => void;
  /** `/review` 打开含卡壳点的文档时默认收束只看卡壳项。 */
  defaultOnlyWeak?: boolean;
}) {
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(() => new Set());
  const [onlyWeak, setOnlyWeak] = useState(defaultOnlyWeak);

  const { matched, drifted } = useMemo(
    () => reconcileHeadingWeakSpots(groups, weakSpots),
    [groups, weakSpots]
  );
  const matchByCurrentKey = useMemo(() => {
    const map = new Map<string, MatchedWeakSpot>();
    for (const item of matched) map.set(item.currentKey, item);
    return map;
  }, [matched]);

  const visibleGroups = onlyWeak
    ? groups.filter((group) => matchByCurrentKey.has(group.key))
    : groups;

  if (groups.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--ink-secondary)]">
        当前文档没有 H2/H3 标题结构，建议切换回「原文阅读」或使用右侧「AI 抽测」。
      </div>
    );
  }

  const allRevealed =
    visibleGroups.length > 0 &&
    visibleGroups.every((group) => revealedKeys.has(group.key));

  const toggleOne = (key: string) => {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const weakCount = matched.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
        <span className="min-w-0 flex-1">
          <strong>大纲盲讲模式</strong>：仅显示标题与加粗关键词锚点。先合上记忆口述每一节的核心原理与取舍，再点击展开核对；讲不通的 H2 可一键标记「卡壳」。
        </span>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOnlyWeak((prev) => !prev)}
            aria-pressed={onlyWeak}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-medium ${
              onlyWeak
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-blue-300 bg-white text-blue-800 hover:bg-blue-50'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            <span>{onlyWeak ? '展开全篇大纲' : `只看卡壳 (${weakCount})`}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setRevealedKeys(
                allRevealed
                  ? new Set()
                  : new Set(visibleGroups.map((group) => group.key))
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
      </div>

      {visibleGroups.length === 0 ? (
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--ink-secondary)]">
          {onlyWeak
            ? '当前文档没有未消红的卡壳 H2。可以展开全篇大纲正常盲讲。'
            : '当前可盲讲的 H2 分组为空。'}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleGroups.map((group, idx) => {
            const isOpen = revealedKeys.has(group.key);
            const activeMatch = matchByCurrentKey.get(group.key) ?? null;
            return (
              <div
                key={group.key}
                className={`rounded-xl border bg-[var(--bg-surface)] ${
                  activeMatch
                    ? 'border-red-200 ring-1 ring-red-100'
                    : 'border-[var(--line-hairline)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3 px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => toggleOne(group.key)}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-slate-400">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span
                          className={`font-semibold text-[var(--ink-primary)] ${
                            group.level === 2 ? 'text-base' : 'text-sm'
                          }`}
                        >
                          {group.heading}
                        </span>
                        {activeMatch && (
                          <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                            卡壳{activeMatch.stuckCount > 1 ? ` ×${activeMatch.stuckCount}` : ''}
                          </span>
                        )}
                      </div>
                      {group.children.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {group.children.map((child) => (
                            <span
                              key={child.anchorId}
                              className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                            >
                              {child.heading}
                            </span>
                          ))}
                        </div>
                      )}
                      {group.anchors.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {group.anchors.slice(0, 10).map((anchor) => (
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
                  </button>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <button
                      type="button"
                      disabled={!onToggleWeakSpot}
                      onClick={() => onToggleWeakSpot?.(group, activeMatch)}
                      title={
                        activeMatch
                          ? '消红该 H2 卡壳项（手动）'
                          : '标记该 H2 讲不通（含子 H3）'
                      }
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                        activeMatch
                          ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                          : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]'
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" />
                      <span>{activeMatch ? '已卡壳' : '卡壳'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleOne(group.key)}
                      aria-expanded={isOpen}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
                    >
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
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-[var(--line-hairline)] px-5 py-4">
                    <MarkdownRenderer
                      markdown={group.combinedBodyMarkdown}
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
      )}

      {drifted.length > 0 && onCleanupDrifted && (
        <details className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          <summary className="cursor-pointer font-medium">
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
            原文标题已变更或删除的旧卡壳项（{drifted.length}）· 一键清理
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