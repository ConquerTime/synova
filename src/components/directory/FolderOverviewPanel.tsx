'use client';

import { Folder, FolderOpen, Map as MapIcon } from 'lucide-react';
import {
  isMapsFolder,
  type DocTreeNode,
  type FolderTreeNode,
} from '@/lib/kb/directory-tree';
import { LAYER_META } from '@/lib/kb/ui-meta';
import type { ReviewStateFile } from '@/lib/kb/types';
import {
  FolderDocRow,
  MasteryDistributionBar,
  PathBreadcrumb,
} from './InspectorPrimitives';

export function FolderOverviewPanel({
  folder,
  reviewState,
  onSelectRoot,
  onSelectFolder,
  onLocateDoc,
}: {
  folder: FolderTreeNode;
  reviewState: ReviewStateFile;
  onSelectRoot: () => void;
  onSelectFolder: (folderPath: string) => void;
  onLocateDoc: (docId: string) => void;
}) {
  const layerMeta = LAYER_META[folder.layer];
  const pathSegments = folder.path.split('/').filter(Boolean);
  const directFolders = folder.children.filter(
    (c): c is FolderTreeNode => c.kind === 'folder'
  );
  const directDocs = folder.children.filter(
    (c): c is DocTreeNode => c.kind === 'doc'
  );

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="space-y-5">
        <PathBreadcrumb
          segments={pathSegments}
          isLastFile={false}
          onSelectRoot={onSelectRoot}
          onSelectFolder={onSelectFolder}
        />

        <div className="space-y-3 border-b border-[var(--line-hairline)] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {isMapsFolder(folder.path) ? (
                <MapIcon className="h-5 w-5 text-blue-600" />
              ) : (
                <FolderOpen
                  className="h-5 w-5"
                  style={{ color: layerMeta.fgColor }}
                />
              )}
              <h2 className="text-lg font-semibold text-[var(--ink-primary)]">
                {folder.depth === 0
                  ? `${layerMeta.shortLabel} · ${layerMeta.label}`
                  : folder.name}
              </h2>
            </div>
            <span
              className={`rounded border px-2 py-0.5 text-[11px] font-medium ${layerMeta.badgeClass}`}
            >
              {folder.docCount} 篇文档
            </span>
          </div>

          <div className="font-mono text-xs text-[var(--ink-secondary)]">
            {folder.path}/
          </div>

          {folder.depth === 0 && (
            <p className="text-xs text-[var(--ink-secondary)]">
              {layerMeta.description}
            </p>
          )}

          <MasteryDistributionBar
            counts={folder.masteryCounts}
            total={folder.docCount}
          />
        </div>

        {directFolders.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-[var(--ink-secondary)]">
              子目录 ({directFolders.length})
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {directFolders.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onSelectFolder(sub.path)}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-left transition hover:border-blue-300 hover:bg-blue-50/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      {isMapsFolder(sub.path) ? (
                        <MapIcon className="h-4 w-4 shrink-0 text-blue-600" />
                      ) : (
                        <Folder
                          className="h-4 w-4 shrink-0"
                          style={{ color: layerMeta.fgColor }}
                        />
                      )}
                      <span className="truncate text-sm font-medium text-[var(--ink-primary)]">
                        {sub.name}
                      </span>
                    </span>
                    <span className="tabular-nums shrink-0 font-mono text-xs text-[var(--ink-secondary)]">
                      {sub.docCount} 篇
                    </span>
                  </div>
                  <MasteryDistributionBar
                    counts={sub.masteryCounts}
                    total={sub.docCount}
                    compact
                  />
                </button>
              ))}
            </div>
          </section>
        )}

        {directDocs.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-[var(--ink-secondary)]">
              当前目录文档 ({directDocs.length})
            </h3>
            <ul className="divide-y divide-[var(--line-hairline)] overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
              {directDocs.map((item) => (
                <FolderDocRow
                  key={item.id}
                  doc={item.doc}
                  reviewState={reviewState}
                  onLocateDoc={onLocateDoc}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
