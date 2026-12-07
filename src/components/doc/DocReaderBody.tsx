'use client';

import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { MermaidRecallMode } from '@/components/MermaidRecallMode';
import { OralClozeMode } from '@/components/OralClozeMode';
import { OutlineRecallMode } from '@/components/OutlineRecallMode';
import type { KbDocDetail, StudyMode } from '@/lib/kb/types';

export function DocReaderBody({
  doc,
  mode,
  existingDocIds,
  onNavigateDoc,
  onCaptureSection,
  fullscreen = false,
}: {
  doc: KbDocDetail;
  mode: StudyMode;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
  onCaptureSection?: (heading: string, headingId?: string) => void;
  /** 全屏阅读原文：卡片去圆角去边框、撑满视口高度，正文保留内边距。 */
  fullscreen?: boolean;
}) {
  if (mode === 'outline') {
    return (
      <OutlineRecallMode
        sections={doc.sections}
        currentRelPath={doc.relPath}
        existingDocIds={existingDocIds}
        onNavigateDoc={onNavigateDoc}
      />
    );
  }

  if (mode === 'mermaid') {
    return (
      <MermaidRecallMode
        blocks={doc.mermaidBlocks}
        sections={doc.sections}
        currentRelPath={doc.relPath}
        existingDocIds={existingDocIds}
        onNavigateDoc={onNavigateDoc}
      />
    );
  }

  if (mode === 'oral') {
    return <OralClozeMode segments={doc.oralSegments} />;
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
      />
    </div>
  );
}