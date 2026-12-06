'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  buildDirectoryTree,
  collectAllFolderPaths,
  docNodeId,
  flattenVisibleTree,
  folderNodeId,
  getAncestorFolderPaths,
  matchesTreeQuery,
  type TreeLabelMode,
  type TreeSortMode,
} from '@/lib/kb/directory-tree';
import {
  popDocHistory,
  pushDocHistory,
  resetDocHistory,
} from '@/lib/kb/doc-history';
import { ALL_LAYERS, docHref } from '@/lib/kb/ui-meta';
import type {
  DocTab,
  KbDocSummary,
  ReviewStateFile,
  StudyMode,
} from '@/lib/kb/types';
import { DirectoryTreePane } from './DirectoryTreePane';
import {
  DirectoryInspectorPane,
  type InspectorTarget,
} from './DirectoryInspectorPane';

type DirectorySelection =
  | { kind: 'folder'; path: string }
  | { kind: 'doc'; id: string }
  | null;

const STORAGE_KEYS = {
  expanded: 'second-brain-tree-expanded-v1',
  width: 'second-brain-tree-width-v1',
} as const;

const DEFAULT_SIDEBAR_WIDTH = 340;
const MIN_SIDEBAR_WIDTH = 240;
const MAX_SIDEBAR_WIDTH = 560;

function clampWidth(width: number): number {
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(width)));
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

export function DirectoryView({
  docs,
  allDocs,
  reviewState,
  hasExternalFilter,
  initialFocusId,
  activeDocId = null,
  onDocChange,
}: {
  docs: KbDocSummary[];
  allDocs: KbDocSummary[];
  reviewState: ReviewStateFile;
  hasExternalFilter: boolean;
  initialFocusId?: string | null;
  activeDocId?: string | null;
  onDocChange: (docId: string | null) => void;
}) {
  const router = useRouter();

  const [query, setQuery] = useState('');
  const [labelMode, setLabelMode] = useState<TreeLabelMode>('title');
  const [sortMode, setSortMode] = useState<TreeSortMode>('name');
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_SIDEBAR_WIDTH);
  const [manualExpandedPaths, setManualExpandedPaths] = useState<Set<string>>(
    () => new Set<string>(ALL_LAYERS)
  );
  const [filterExpandedPaths, setFilterExpandedPaths] = useState<Set<string>>(
    () => new Set()
  );
  const [hydrated, setHydrated] = useState(false);
  const [selection, setSelection] = useState<DirectorySelection>(null);
  const [scrollTrigger, setScrollTrigger] = useState<{
    key: string;
    seq: number;
  } | null>(null);

  const [tab, setTab] = useState<DocTab>('read');
  const [studyMode, setStudyMode] = useState<StudyMode>('read');
  const [docBackStack, setDocBackStack] = useState<string[]>(() =>
    resetDocHistory()
  );
  const [docNotice, setDocNotice] = useState('');

  const scrollSeqRef = useRef(0);
  const lastAppliedFocusRef = useRef<string | null>(null);
  const lastWrittenDocRef = useRef<string | null>(null);
  const lastUrlDocRef = useRef<string | null>(null);
  const lastLocatedDocRef = useRef<string | null>(null);
  const selectedDocKnownRef = useRef(false);
  const selectionRef = useRef<DirectorySelection>(null);

  const allDocsMap = useMemo(
    () => new Map(allDocs.map((d) => [d.id, d])),
    [allDocs]
  );

  const scopedDocsMap = useMemo(
    () => new Map(docs.map((d) => [d.id, d])),
    [docs]
  );

  const tree = useMemo(
    () => buildDirectoryTree(docs, reviewState, { sortMode, query }),
    [docs, reviewState, sortMode, query]
  );

  const isFilterActive = query.trim().length > 0 || hasExternalFilter;
  const selectedDocId = selection?.kind === 'doc' ? selection.id : null;

  // Hydrate persisted preferences from localStorage once on mount without writing back
  useEffect(() => {
    const savedExpanded = readStorage(STORAGE_KEYS.expanded);
    if (savedExpanded !== null) {
      try {
        const parsed = JSON.parse(savedExpanded);
        if (Array.isArray(parsed)) {
          setManualExpandedPaths(
            new Set(parsed.filter((p): p is string => typeof p === 'string'))
          );
        }
      } catch {
        // ignore corrupt JSON
      }
    }

    const savedWidth = readStorage(STORAGE_KEYS.width);
    if (savedWidth !== null) {
      const num = Number(savedWidth);
      if (Number.isFinite(num)) {
        setSidebarWidth(clampWidth(num));
      }
    }

    setHydrated(true);
  }, []);

  const persistWidth = useCallback((width: number) => {
    writeStorage(STORAGE_KEYS.width, String(clampWidth(width)));
  }, []);

  // Auto-expand matched branches whenever filter state updates
  useEffect(() => {
    if (isFilterActive) {
      setFilterExpandedPaths(new Set(tree.autoExpandedPaths));
    }
  }, [isFilterActive, tree.autoExpandedPaths]);

  // Clear stale folder selection if a filter hides that folder
  useEffect(() => {
    if (selection?.kind === 'folder' && !tree.folderByPath.has(selection.path)) {
      setSelection(null);
    }
  }, [selection, tree.folderByPath]);

  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  useEffect(() => {
    if (!docNotice) return;
    const timer = window.setTimeout(() => setDocNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [docNotice]);

  const activeExpandedPaths = isFilterActive
    ? filterExpandedPaths
    : manualExpandedPaths;

  const flatRows = useMemo(
    () => flattenVisibleTree(tree.roots, activeExpandedPaths),
    [tree.roots, activeExpandedPaths]
  );

  const totalFoldersCount = useMemo(
    () => collectAllFolderPaths(tree.roots).length,
    [tree.roots]
  );

  const requestScrollTo = useCallback((key: string) => {
    scrollSeqRef.current += 1;
    setScrollTrigger({ key, seq: scrollSeqRef.current });
  }, []);

  const updateExpanded = useCallback(
    (
      updater: (prev: Set<string>) => Set<string>,
      options?: { persistManual?: boolean; target?: 'active' | 'manual' }
    ) => {
      const useFilterState = options?.target !== 'manual' && isFilterActive;
      if (useFilterState) {
        setFilterExpandedPaths(updater);
        return;
      }
      const next = updater(manualExpandedPaths);
      setManualExpandedPaths(next);
      if (options?.persistManual) {
        writeStorage(STORAGE_KEYS.expanded, JSON.stringify(Array.from(next)));
      }
    },
    [isFilterActive, manualExpandedPaths]
  );

  const handleToggleFolder = useCallback(
    (folderPath: string) => {
      updateExpanded(
        (prev) => {
          const next = new Set(prev);
          if (next.has(folderPath)) {
            next.delete(folderPath);
          } else {
            next.add(folderPath);
          }
          return next;
        },
        { persistManual: true }
      );
    },
    [updateExpanded]
  );

  const locateDocInTree = useCallback(
    (docId: string, options?: { persistManual?: boolean }) => {
      const doc = allDocsMap.get(docId);
      if (!doc) return;

      lastLocatedDocRef.current = `${docId}@${doc.mtimeIso}`;

      const trimmedQuery = query.trim();
      const willClearQuery = Boolean(
        trimmedQuery && scopedDocsMap.has(docId) && !matchesTreeQuery(doc, query)
      );
      if (willClearQuery) {
        setQuery('');
      }

      const willRemainFiltered =
        hasExternalFilter || (Boolean(trimmedQuery) && !willClearQuery);
      const ancestors = getAncestorFolderPaths(doc.relPath);
      const shouldPersistManual = options?.persistManual ?? !willRemainFiltered;

      updateExpanded(
        (prev) => {
          const next = new Set(prev);
          for (const path of ancestors) next.add(path);
          return next;
        },
        {
          target: willRemainFiltered ? 'active' : 'manual',
          persistManual: shouldPersistManual,
        }
      );

      requestScrollTo(docNodeId(docId));
    },
    [
      allDocsMap,
      scopedDocsMap,
      query,
      hasExternalFilter,
      updateExpanded,
      requestScrollTo,
    ]
  );

  const selectDoc = useCallback(
    (
      docId: string,
      options?: {
        pushHistory?: boolean;
        syncUrl?: boolean;
        persistManual?: boolean;
      }
    ) => {
      selectedDocKnownRef.current = allDocsMap.has(docId);
      setSelection({ kind: 'doc', id: docId });

      if (options?.pushHistory !== false) {
        setDocBackStack((prev) => pushDocHistory(prev, selectedDocId, docId));
      }

      locateDocInTree(docId, { persistManual: options?.persistManual });

      if (options?.syncUrl !== false) {
        lastWrittenDocRef.current = docId;
        onDocChange(docId);
      }
    },
    [allDocsMap, selectedDocId, locateDocInTree, onDocChange]
  );

  const exitDoc = useCallback(
    (nextSelection: DirectorySelection) => {
      setSelection(nextSelection);
      setDocBackStack(resetDocHistory());
      selectedDocKnownRef.current = false;
      lastWrittenDocRef.current = null;
      onDocChange(null);
    },
    [onDocChange]
  );

  const handleSelectRoot = useCallback(() => {
    exitDoc(null);
  }, [exitDoc]);

  const handleSelectFolder = useCallback(
    (folderPath: string) => {
      exitDoc({ kind: 'folder', path: folderPath });
    },
    [exitDoc]
  );

  const handleLocateFolder = useCallback(
    (folderPath: string) => {
      const ancestors = getAncestorFolderPaths(folderPath);
      updateExpanded(
        (prev) => {
          const next = new Set(prev);
          for (const path of ancestors) next.add(path);
          next.add(folderPath);
          return next;
        },
        { persistManual: !isFilterActive }
      );
      exitDoc({ kind: 'folder', path: folderPath });
      requestScrollTo(folderNodeId(folderPath));
    },
    [updateExpanded, isFilterActive, requestScrollTo, exitDoc]
  );

  const handleSelectDoc = useCallback(
    (docId: string) => {
      selectDoc(docId);
    },
    [selectDoc]
  );

  const handleLocateDoc = useCallback(
    (docId: string, options?: { persistManual?: boolean; pushHistory?: boolean }) => {
      selectDoc(docId, {
        persistManual: options?.persistManual,
        pushHistory: options?.pushHistory,
      });
    },
    [selectDoc]
  );

  const handleBackDoc = useCallback(() => {
    let stack = docBackStack;
    let target: string | null = null;

    while (stack.length > 0) {
      const popped = popDocHistory(stack);
      stack = popped.stack;
      if (popped.previous && allDocsMap.has(popped.previous)) {
        target = popped.previous;
        break;
      }
    }

    if (!target) {
      setDocBackStack(resetDocHistory());
      return;
    }

    setDocBackStack(stack);
    selectDoc(target, { pushHistory: false });
  }, [docBackStack, allDocsMap, selectDoc]);

  // Deep link /explore?focus=<docId> — ignored when an explicit doc is open.
  useEffect(() => {
    if (!hydrated) return;
    if (!initialFocusId) {
      lastAppliedFocusRef.current = null;
      return;
    }
    if (activeDocId) return;
    if (lastAppliedFocusRef.current === initialFocusId) return;
    if (allDocsMap.has(initialFocusId)) {
      lastAppliedFocusRef.current = initialFocusId;
      handleLocateDoc(initialFocusId, { persistManual: false, pushHistory: false });
    }
  }, [hydrated, initialFocusId, activeDocId, allDocsMap, handleLocateDoc]);

  // Sync selections triggered outside the explorer (deep link, browser history).
  useEffect(() => {
    if (!hydrated) return;

    if (activeDocId === lastWrittenDocRef.current) {
      lastUrlDocRef.current = activeDocId;
      return;
    }
    if (activeDocId === lastUrlDocRef.current) return;
    lastUrlDocRef.current = activeDocId;

    if (activeDocId) {
      selectDoc(activeDocId, {
        pushHistory: false,
        syncUrl: false,
        persistManual: false,
      });
    } else if (selectionRef.current?.kind === 'doc') {
      setSelection(null);
      setDocBackStack(resetDocHistory());
      selectedDocKnownRef.current = false;
    }
  }, [hydrated, activeDocId, selectDoc]);

  // Locate an externally opened document once per version, including after the
  // corpus finishes loading.
  useEffect(() => {
    if (!hydrated || !activeDocId) return;
    if (selectedDocId !== activeDocId) return;
    const doc = allDocsMap.get(activeDocId);
    if (!doc) return;

    const key = `${activeDocId}@${doc.mtimeIso}`;
    if (lastLocatedDocRef.current === key) return;

    selectedDocKnownRef.current = true;
    locateDocInTree(activeDocId, { persistManual: false });
  }, [hydrated, activeDocId, selectedDocId, allDocsMap, locateDocInTree]);

  // A document that was readable and then disappeared (deleted/renamed on
  // disk) returns to the overview with a notice. A never-valid deep link is
  // handled by the panel's own error card instead.
  useEffect(() => {
    if (!hydrated) return;
    if (selection?.kind !== 'doc') return;

    if (allDocsMap.has(selection.id)) {
      selectedDocKnownRef.current = true;
      return;
    }
    if (!selectedDocKnownRef.current) return;

    selectedDocKnownRef.current = false;
    setSelection(null);
    setDocBackStack(resetDocHistory());
    lastWrittenDocRef.current = null;
    onDocChange(null);
    setDocNotice('当前文档已不在知识库中，已返回概览');
  }, [hydrated, selection, allDocsMap, onDocChange]);

  const handleExpandAll = useCallback(() => {
    const allPaths = collectAllFolderPaths(tree.roots);
    updateExpanded(() => new Set(allPaths), { persistManual: true });
  }, [tree.roots, updateExpanded]);

  const handleCollapseAll = useCallback(() => {
    updateExpanded(() => new Set(), { persistManual: true });
  }, [updateExpanded]);

  const handleOpenDoc = useCallback(
    (docId: string) => {
      router.push(docHref(docId));
    },
    [router]
  );

  // Draggable vertical splitter on desktop
  const handleSplitterPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    let latestWidth = startWidth;

    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    const onMove = (moveEvent: PointerEvent) => {
      latestWidth = clampWidth(startWidth + (moveEvent.clientX - startX));
      setSidebarWidth(latestWidth);
    };

    const onUp = () => {
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      persistWidth(latestWidth);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleSplitterKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = clampWidth(sidebarWidth - 16);
      setSidebarWidth(next);
      persistWidth(next);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = clampWidth(sidebarWidth + 16);
      setSidebarWidth(next);
      persistWidth(next);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
      persistWidth(DEFAULT_SIDEBAR_WIDTH);
    }
  };

  const selectedKey =
    selection?.kind === 'folder'
      ? folderNodeId(selection.path)
      : selection?.kind === 'doc'
        ? docNodeId(selection.id)
        : null;

  const inspectorTarget = useMemo<InspectorTarget>(() => {
    if (selection?.kind === 'doc') {
      const doc = allDocsMap.get(selection.id);
      return {
        kind: 'doc',
        id: selection.id,
        doc,
        isFilteredOut: Boolean(doc) && !tree.docById.has(selection.id),
        initialMastery: reviewState.docs[selection.id]?.mastery,
      };
    }
    if (selection?.kind === 'folder') {
      const folder = tree.folderByPath.get(selection.path);
      if (folder) {
        return { kind: 'folder', folder };
      }
    }
    return { kind: 'root' };
  }, [selection, allDocsMap, tree.docById, tree.folderByPath, reviewState]);

  const visibleDocs = useMemo(
    () => Array.from(tree.docById.values()).map((n) => n.doc),
    [tree.docById]
  );

  return (
    <div className="space-y-4 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
      {docNotice && (
        <div className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
          {docNotice}
        </div>
      )}

      {/* Split-Pane Workbench */}
      <div
        style={{ '--tree-pane-w': `${sidebarWidth}px` } as React.CSSProperties}
        className="flex flex-col overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-xs lg:min-h-0 lg:flex-1 lg:flex-row"
      >
        {/* Left Directory Tree */}
        <aside className="h-[380px] w-full shrink-0 border-b border-[var(--line-hairline)] lg:h-full lg:w-[var(--tree-pane-w)] lg:border-r lg:border-b-0">
          <DirectoryTreePane
            rows={flatRows}
            totalVisibleDocs={tree.totalVisibleDocs}
            selectedKey={selectedKey}
            scrollTrigger={scrollTrigger}
            query={query}
            onQueryChange={setQuery}
            isFilterActive={isFilterActive}
            labelMode={labelMode}
            onLabelModeChange={setLabelMode}
            sortMode={sortMode}
            onSortModeChange={setSortMode}
            onSelectFolder={handleSelectFolder}
            onToggleFolder={handleToggleFolder}
            onSelectDoc={handleSelectDoc}
            onOpenDoc={handleOpenDoc}
            onExpandAll={handleExpandAll}
            onCollapseAll={handleCollapseAll}
          />
        </aside>

        {/* Draggable Divider */}
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="拖拽调节目录树宽度（双击恢复默认宽度）"
          aria-valuenow={sidebarWidth}
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={MAX_SIDEBAR_WIDTH}
          title="拖拽调节宽度，双击重置"
          onPointerDown={handleSplitterPointerDown}
          onDoubleClick={() => {
            setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
            persistWidth(DEFAULT_SIDEBAR_WIDTH);
          }}
          onKeyDown={handleSplitterKeyDown}
          className="hidden w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-[var(--bg-canvas)] transition hover:bg-blue-200 focus:bg-blue-300 focus:outline-none lg:flex"
        >
          <span className="h-8 w-0.5 rounded-full bg-slate-300" />
        </div>

        {/* Right Inspector & Reader Workbench */}
        <section className="min-h-[420px] min-w-0 flex-1 bg-[var(--bg-surface)] lg:h-full lg:min-h-0">
          <DirectoryInspectorPane
            target={inspectorTarget}
            roots={tree.roots}
            visibleDocs={visibleDocs}
            reviewState={reviewState}
            totalFoldersCount={totalFoldersCount}
            onSelectRoot={handleSelectRoot}
            onSelectFolder={handleLocateFolder}
            onLocateDoc={handleLocateDoc}
            tab={tab}
            onTabChange={setTab}
            studyMode={studyMode}
            onStudyModeChange={setStudyMode}
            canGoBack={Boolean(selectedDocId) && docBackStack.length > 0}
            onBack={handleBackDoc}
            onCloseDoc={handleSelectRoot}
            onNavigateDoc={handleLocateDoc}
          />
        </section>
      </div>
    </div>
  );
}