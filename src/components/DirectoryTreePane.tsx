'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileCode2,
  Folder,
  FolderOpen,
  Map as MapIcon,
  Search,
  X,
} from 'lucide-react';
import {
  folderNodeId,
  highlightMatchSegments,
  isMapsFolder,
  type FlatTreeRow,
  type TreeLabelMode,
  type TreeSortMode,
} from '@/lib/kb/directory-tree';
import { docHref, LAYER_META, MASTERY_META } from '@/lib/kb/ui-meta';

export interface DirectoryTreePaneProps {
  rows: FlatTreeRow[];
  totalVisibleDocs: number;
  selectedKey: string | null;
  scrollTrigger: { key: string; seq: number } | null;
  query: string;
  onQueryChange: (query: string) => void;
  isFilterActive: boolean;
  labelMode: TreeLabelMode;
  onLabelModeChange: (mode: TreeLabelMode) => void;
  sortMode: TreeSortMode;
  onSortModeChange: (mode: TreeSortMode) => void;
  onSelectFolder: (folderPath: string) => void;
  onToggleFolder: (folderPath: string) => void;
  onSelectDoc: (docId: string) => void;
  onOpenDoc: (docId: string) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
}

function IndentGuides({ depth }: { depth: number }) {
  if (depth <= 0) return null;
  return (
    <>
      {Array.from({ length: depth }).map((_, i) => (
        <span
          key={i}
          aria-hidden="true"
          style={{ left: i * 14 + 15 }}
          className="pointer-events-none absolute top-0 bottom-0 w-px bg-[var(--line-hairline)]"
        />
      ))}
    </>
  );
}

function HighlightedText({
  text,
  query,
}: {
  text: string;
  query: string;
}) {
  const segments = useMemo(
    () => highlightMatchSegments(text, query),
    [text, query]
  );

  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            className="rounded-xs bg-amber-200/80 px-0.5 text-inherit"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
}

export function DirectoryTreePane({
  rows,
  totalVisibleDocs,
  selectedKey,
  scrollTrigger,
  query,
  onQueryChange,
  isFilterActive,
  labelMode,
  onLabelModeChange,
  sortMode,
  onSortModeChange,
  onSelectFolder,
  onToggleFolder,
  onSelectDoc,
  onOpenDoc,
  onExpandAll,
  onCollapseAll,
}: DirectoryTreePaneProps) {
  const treeRef = useRef<HTMLDivElement>(null);

  const rowIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((r, idx) => map.set(r.node.id, idx));
    return map;
  }, [rows]);

  const scrollRowIntoView = (key: string) => {
    const container = treeRef.current;
    if (!container) return;
    const escaped = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const el = container.querySelector<HTMLElement>(
      `[data-tree-key="${escaped}"]`
    );
    el?.scrollIntoView({ block: 'nearest' });
  };

  useEffect(() => {
    if (!scrollTrigger) return;
    scrollRowIntoView(scrollTrigger.key);
  }, [scrollTrigger]);

  const selectRowAt = (index: number) => {
    const row = rows[index];
    if (!row) return;
    if (row.node.kind === 'folder') {
      onSelectFolder(row.node.path);
    } else {
      onSelectDoc(row.node.doc.id);
    }
    scrollRowIntoView(row.node.id);
  };

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) return;

    const currentIdx = selectedKey ? (rowIndexByKey.get(selectedKey) ?? -1) : -1;
    const currentRow = currentIdx >= 0 ? rows[currentIdx] : undefined;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx =
        currentIdx < 0 ? 0 : Math.min(rows.length - 1, currentIdx + 1);
      selectRowAt(nextIdx);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx =
        currentIdx < 0 ? rows.length - 1 : Math.max(0, currentIdx - 1);
      selectRowAt(prevIdx);
      return;
    }

    if (!currentRow) return;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (currentRow.node.kind === 'folder') {
        if (!currentRow.isExpanded && currentRow.hasChildren) {
          onToggleFolder(currentRow.node.path);
        } else if (currentRow.isExpanded && currentIdx + 1 < rows.length) {
          const next = rows[currentIdx + 1];
          if (next.depth > currentRow.depth) {
            selectRowAt(currentIdx + 1);
          }
        }
      }
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (currentRow.node.kind === 'folder' && currentRow.isExpanded) {
        onToggleFolder(currentRow.node.path);
      } else if (currentRow.node.parentPath) {
        onSelectFolder(currentRow.node.parentPath);
        scrollRowIntoView(folderNodeId(currentRow.node.parentPath));
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (currentRow.node.kind === 'doc') {
        onOpenDoc(currentRow.node.doc.id);
      } else {
        onToggleFolder(currentRow.node.path);
      }
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && rows.length > 0) {
      e.preventDefault();
      treeRef.current?.focus();
      if (!selectedKey || !rowIndexByKey.has(selectedKey)) {
        selectRowAt(0);
      }
    } else if (e.key === 'Escape' && query) {
      e.preventDefault();
      onQueryChange('');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-surface)]">
      {/* Sticky Toolbar */}
      <div className="shrink-0 space-y-2 border-b border-[var(--line-hairline)] bg-[var(--bg-surface)] p-3">
        {/* Search Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-secondary)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="过滤标题 / 文件名 / 路径 / 标签…"
            aria-label="在目录树中过滤文件"
            className="w-full rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-7 text-xs text-[var(--ink-primary)] placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="清空过滤条件"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
          <div
            className="inline-flex rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-0.5"
            role="group"
            aria-label="显示名称切换"
          >
            <button
              type="button"
              onClick={() => onLabelModeChange('title')}
              className={`rounded px-2 py-0.5 font-medium transition ${
                labelMode === 'title'
                  ? 'bg-white text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              标题
            </button>
            <button
              type="button"
              onClick={() => onLabelModeChange('filename')}
              className={`rounded px-2 py-0.5 font-medium transition ${
                labelMode === 'filename'
                  ? 'bg-white text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              文件名
            </button>
          </div>

          <div className="flex items-center gap-1">
            <select
              aria-label="目录树排序方式"
              value={sortMode}
              onChange={(e) => onSortModeChange(e.target.value as TreeSortMode)}
              className="rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-1 text-[11px] text-[var(--ink-primary)] focus:border-blue-400 focus:outline-none"
            >
              <option value="name">编号顺序</option>
              <option value="mtime">最近更新</option>
              <option value="mastery">薄弱优先</option>
            </select>

            <button
              type="button"
              onClick={onExpandAll}
              title="全部展开"
              aria-label="全部展开目录"
              className="rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-[var(--ink-secondary)] transition hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
            >
              <ChevronsUpDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onCollapseAll}
              title="全部折叠"
              aria-label="全部折叠目录"
              className="rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-[var(--ink-secondary)] transition hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
            >
              <ChevronsDownUp className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {isFilterActive && (
          <div className="flex items-center justify-between rounded-md bg-blue-50/80 px-2.5 py-1 text-[11px] text-blue-800">
            <span>匹配 {totalVisibleDocs} 篇 · 已自动展开命中路径</span>
          </div>
        )}
      </div>

      {/* Tree Body */}
      <div
        ref={treeRef}
        role="tree"
        tabIndex={0}
        aria-label="知识库目录树"
        onKeyDown={handleTreeKeyDown}
        className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2 focus:outline-none"
      >
        {rows.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-slate-400">
            当前筛选条件下没有匹配的文档
          </div>
        ) : (
          <div className="space-y-0.5">
            {rows.map((row) => {
              const { node, depth, isExpanded, hasChildren } = row;
              const isSelected = selectedKey === node.id;
              const paddingLeft = depth * 14 + 8;

              if (node.kind === 'folder') {
                const layerMeta = LAYER_META[node.layer];
                const isRoot = depth === 0;
                const mapsFolder = isMapsFolder(node.path);

                return (
                  <div
                    key={node.id}
                    data-tree-key={node.id}
                    role="treeitem"
                    aria-level={depth + 1}
                    aria-expanded={isExpanded}
                    aria-selected={isSelected}
                    onClick={() => {
                      if (isSelected) {
                        if (hasChildren) onToggleFolder(node.path);
                      } else {
                        onSelectFolder(node.path);
                        if (!isExpanded && hasChildren) {
                          onToggleFolder(node.path);
                        }
                      }
                    }}
                    title={node.path}
                    style={{ paddingLeft }}
                    className={`group relative flex cursor-pointer items-center gap-1.5 rounded-md py-1.5 pr-2 text-xs select-none transition ${
                      isSelected
                        ? 'bg-blue-50 text-blue-900 ring-1 ring-inset ring-blue-200'
                        : 'text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]/75'
                    }`}
                  >
                    <IndentGuides depth={depth} />

                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={isExpanded ? `折叠 ${node.name}` : `展开 ${node.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFolder(node.path);
                      }}
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--ink-secondary)] hover:bg-slate-200/70 hover:text-[var(--ink-primary)]"
                    >
                      {hasChildren ? (
                        isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )
                      ) : (
                        <span className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {isRoot ? (
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: layerMeta.barColor }}
                      />
                    ) : mapsFolder ? (
                      <MapIcon className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    ) : isExpanded ? (
                      <FolderOpen
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: layerMeta.fgColor }}
                      />
                    ) : (
                      <Folder
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: layerMeta.fgColor }}
                      />
                    )}

                    {isRoot ? (
                      <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {layerMeta.shortLabel}
                        </span>
                        <span className="truncate text-[11px] text-[var(--ink-secondary)]">
                          {layerMeta.label}
                        </span>
                      </div>
                    ) : (
                      <span className="min-w-0 flex-1 truncate font-medium">
                        <HighlightedText text={node.name} query={query} />
                      </span>
                    )}

                    <span className="tabular-nums shrink-0 rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink-secondary)]">
                      {node.docCount}
                    </span>
                  </div>
                );
              }

              // Document Row
              const doc = node.doc;
              const isHtml = doc.kind === 'html';
              const primaryLabel =
                labelMode === 'filename' ? node.filename : doc.title;

              return (
                <div
                  key={node.id}
                  data-tree-key={node.id}
                  role="treeitem"
                  aria-level={depth + 1}
                  aria-selected={isSelected}
                  onClick={() => onSelectDoc(doc.id)}
                  onDoubleClick={() => onOpenDoc(doc.id)}
                  title={`${doc.title}\n${doc.relPath}`}
                  style={{ paddingLeft: paddingLeft + 18 }}
                  className={`group relative flex cursor-pointer items-center gap-2 rounded-md py-1.5 pr-1.5 text-xs select-none transition ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]/75'
                  }`}
                >
                  <IndentGuides depth={depth} />

                  {isHtml ? (
                    <span
                      className="inline-flex shrink-0"
                      title="HTML 原始资料"
                      aria-label="HTML 原始资料"
                    >
                      <FileCode2
                        className={`h-3.5 w-3.5 ${
                          isSelected ? 'text-blue-100' : 'text-amber-600'
                        }`}
                      />
                    </span>
                  ) : (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: isSelected
                          ? '#ffffff'
                          : MASTERY_META[node.mastery].dotColor,
                      }}
                      title={`掌握度：${MASTERY_META[node.mastery].label}`}
                    />
                  )}

                  <span
                    className={`min-w-0 flex-1 truncate ${
                      labelMode === 'filename' ? 'font-mono text-[11.5px]' : ''
                    }`}
                  >
                    <HighlightedText text={primaryLabel} query={query} />
                  </span>

                  <Link
                    href={docHref(doc.id)}
                    onClick={(e) => e.stopPropagation()}
                    title="直接进入阅读页"
                    aria-label={`进入阅读《${doc.title}》`}
                    className={`shrink-0 rounded p-0.5 transition ${
                      isSelected
                        ? 'text-blue-100 hover:bg-blue-500 hover:text-white'
                        : 'text-slate-400 opacity-0 group-hover:opacity-100 hover:bg-slate-200/80 hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer keyboard hint */}
      <div className="hidden shrink-0 items-center justify-between border-t border-[var(--line-hairline)] bg-[var(--bg-canvas)]/70 px-3 py-1.5 text-[10px] text-[var(--ink-secondary)] sm:flex">
        <span>↑↓ 选择 · ←→ 折叠/展开 · 单击阅读 · Enter/双击 全屏</span>
        <span className="tabular-nums font-mono">{totalVisibleDocs} 篇</span>
      </div>
    </div>
  );
}
