'use client';

import type { FolderTreeNode } from '@/lib/kb/directory-tree';
import type {
  DocTab,
  KbDocSummary,
  MasteryLevel,
  ReviewStateFile,
  StudyMode,
} from '@/lib/kb/types';
import { DocWorkbenchPanel } from './doc/DocWorkbenchPanel';
import { FolderOverviewPanel } from './directory/FolderOverviewPanel';
import { RootOverviewPanel } from './directory/RootOverviewPanel';

export type InspectorTarget =
  | { kind: 'root' }
  | { kind: 'folder'; folder: FolderTreeNode }
  | {
      kind: 'doc';
      id: string;
      doc?: KbDocSummary;
      isFilteredOut: boolean;
      initialMastery?: MasteryLevel;
    };

interface DirectoryInspectorPaneProps {
  target: InspectorTarget;
  roots: FolderTreeNode[];
  visibleDocs: KbDocSummary[];
  reviewState: ReviewStateFile;
  totalFoldersCount: number;
  onSelectRoot: () => void;
  onSelectFolder: (folderPath: string) => void;
  onLocateDoc: (docId: string) => void;
  tab: DocTab;
  onTabChange: (tab: DocTab) => void;
  studyMode: StudyMode;
  onStudyModeChange: (mode: StudyMode) => void;
  canGoBack: boolean;
  onBack: () => void;
  onCloseDoc: () => void;
  onNavigateDoc: (docId: string) => void;
}

export function DirectoryInspectorPane({
  target,
  roots,
  visibleDocs,
  reviewState,
  totalFoldersCount,
  onSelectRoot,
  onSelectFolder,
  onLocateDoc,
  tab,
  onTabChange,
  studyMode,
  onStudyModeChange,
  canGoBack,
  onBack,
  onCloseDoc,
  onNavigateDoc,
}: DirectoryInspectorPaneProps) {
  if (target.kind === 'doc') {
    return (
      <DocWorkbenchPanel
        docId={target.id}
        summary={target.doc}
        initialMastery={target.initialMastery}
        isFilteredOut={target.isFilteredOut}
        tab={tab}
        onTabChange={onTabChange}
        studyMode={studyMode}
        onStudyModeChange={onStudyModeChange}
        canGoBack={canGoBack}
        onBack={onBack}
        onClose={onCloseDoc}
        onNavigateDoc={onNavigateDoc}
      />
    );
  }

  if (target.kind === 'folder') {
    return (
      <FolderOverviewPanel
        folder={target.folder}
        reviewState={reviewState}
        onSelectRoot={onSelectRoot}
        onSelectFolder={onSelectFolder}
        onLocateDoc={onLocateDoc}
      />
    );
  }

  return (
    <RootOverviewPanel
      roots={roots}
      visibleDocs={visibleDocs}
      reviewState={reviewState}
      totalFoldersCount={totalFoldersCount}
      onSelectFolder={onSelectFolder}
      onLocateDoc={onLocateDoc}
    />
  );
}