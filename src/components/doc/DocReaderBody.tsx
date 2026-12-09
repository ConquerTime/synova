'use client';

import { useMemo } from 'react';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { MermaidRecallMode } from '@/components/MermaidRecallMode';
import { OralClozeMode } from '@/components/OralClozeMode';
import { OutlineRecallMode } from '@/components/OutlineRecallMode';
import { PalaceMode, type PalaceRoomCaptureRequest } from '@/components/palace/PalaceMode';
import { reconcileWeakSpots } from '@/lib/kb/weak-spots';
import type { PalaceDrillSource, PalaceTargetStates } from '@/lib/kb/palace-domain';
import type {
  DocPalaceEntry,
  FsrsRatingKey,
  KbDocDetail,
  PalaceView,
  StudyMode,
  WeakSpotMarkInput,
  WeakSpotRecord,
} from '@/lib/kb/types';

export function DocReaderBody({
  doc,
  mode,
  existingDocIds,
  onNavigateDoc,
  onCaptureSection,
  fullscreen = false,
  weakSpots,
  onMarkWeakSpot,
  onResolveWeakSpot,
  onCleanupWeakSpots,
  onOpenPalace,
  palaceInitialId,
  palaceView = 'explore',
  onPalaceViewChange,
  onRate,
  ratingBusy = false,
  defaultOnlyWeak = false,
  palaceEntry = null,
  palaceTargetStates,
  palaceBreadcrumb = null,
  onOpenPalaceDoc,
  onDrillPalaceDoc,
  onCaptureRoom,
}: {
  doc: KbDocDetail;
  mode: StudyMode;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
  onCaptureSection?: (heading: string, headingId?: string) => void;
  /** 全屏阅读原文：卡片去圆角去边框、撑满视口高度，正文保留内边距。 */
  fullscreen?: boolean;
  weakSpots?: Record<string, WeakSpotRecord>;
  onMarkWeakSpot?: (input: WeakSpotMarkInput) => void;
  onResolveWeakSpot?: (key: string) => void;
  onCleanupWeakSpots?: (keys: string[]) => void;
  onOpenPalace?: (palaceId: string, view: PalaceView) => void;
  palaceInitialId?: string | null;
  palaceView?: PalaceView;
  onPalaceViewChange?: (view: PalaceView) => void;
  onRate?: (rating: FsrsRatingKey) => void;
  ratingBusy?: boolean;
  defaultOnlyWeak?: boolean;
  palaceEntry?: DocPalaceEntry | null;
  palaceTargetStates?: PalaceTargetStates;
  palaceBreadcrumb?: { href: string; label: string } | null;
  onOpenPalaceDoc?: (targetDocId: string) => void;
  onDrillPalaceDoc?: (targetDocId: string, source: PalaceDrillSource) => void;
  onCaptureRoom?: (request: PalaceRoomCaptureRequest) => void;
}) {
  // 按当前文档的锚点内容记住卡壳锚点集合：大纲高亮等阅读页状态重绘时
  // 不再每次新建一个 Set 而让原文 Markdown 渲染器整体失效。
  const weakAnchorIds = useMemo(
    () =>
      new Set(
        reconcileWeakSpots(doc.headingGroups, doc.mermaidBlocks, weakSpots)
          .matched.filter((item) => item.kind === 'h2')
          .map((item) => item.anchorId)
      ),
    [doc.headingGroups, doc.mermaidBlocks, weakSpots]
  );

  if (mode === 'outline') {
    return (
      <OutlineRecallMode
        groups={doc.headingGroups}
        weakSpots={weakSpots}
        currentRelPath={doc.relPath}
        existingDocIds={existingDocIds}
        onNavigateDoc={onNavigateDoc}
        defaultOnlyWeak={defaultOnlyWeak}
        onToggleWeakSpot={(group, activeMatch) => {
          if (activeMatch) {
            onResolveWeakSpot?.(activeMatch.key);
            return;
          }
          onMarkWeakSpot?.({
            key: group.key,
            kind: 'h2',
            anchorId: group.anchorId,
            titleSnapshot: group.heading,
          });
        }}
        onCleanupDrifted={
          onCleanupWeakSpots
            ? (keys) => onCleanupWeakSpots(keys)
            : undefined
        }
      />
    );
  }

  if (mode === 'mermaid') {
    return (
      <MermaidRecallMode
        blocks={doc.mermaidBlocks}
        sections={doc.sections}
        weakSpots={weakSpots}
        currentRelPath={doc.relPath}
        existingDocIds={existingDocIds}
        onNavigateDoc={onNavigateDoc}
        defaultOnlyWeak={defaultOnlyWeak}
        onToggleWeakSpot={(block, activeMatch) => {
          if (activeMatch) {
            onResolveWeakSpot?.(activeMatch.key);
            return;
          }
          onMarkWeakSpot?.({
            key: block.weakSpotKey,
            kind: 'mermaid',
            anchorId: block.parentH2AnchorId,
            titleSnapshot: block.heading,
            fingerprint: block.fingerprint,
          });
        }}
        onCleanupDrifted={
          onCleanupWeakSpots
            ? (keys) => onCleanupWeakSpots(keys)
            : undefined
        }
      />
    );
  }

  if (mode === 'oral') {
    return <OralClozeMode segments={doc.oralSegments} />;
  }

  if (mode === 'palace') {
    return (
      <PalaceMode
        key={doc.id}
        doc={doc}
        palaceView={palaceView}
        onPalaceViewChange={onPalaceViewChange ?? (() => undefined)}
        weakSpots={weakSpots}
        onMarkWeakSpot={onMarkWeakSpot}
        onResolveWeakSpot={onResolveWeakSpot}
        onRate={onRate}
        ratingBusy={ratingBusy}
        initialPalaceId={palaceInitialId}
        palaceEntry={palaceEntry}
        palaceTargetStates={palaceTargetStates}
        palaceBreadcrumb={palaceBreadcrumb}
        onOpenPalaceDoc={onOpenPalaceDoc}
        onDrillPalaceDoc={onDrillPalaceDoc}
        onCaptureRoom={onCaptureRoom}
      />
    );
  }

  return (
    <div
      className={
        fullscreen
          ? 'min-w-0 flex-1 bg-[var(--bg-surface)] px-6 py-6 sm:px-8'
          : 'rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-6 py-6 sm:px-8'
      }
    >
      <MarkdownRenderer
        markdown={doc.bodyMarkdown}
        currentRelPath={doc.relPath}
        existingDocIds={existingDocIds}
        onNavigateDoc={onNavigateDoc}
        onCaptureSection={onCaptureSection}
        weakAnchorIds={weakAnchorIds}
        palaceEntry={{ weakSpots, onOpenPalace }}
        enableReadingLightbox
      />
    </div>
  );
}