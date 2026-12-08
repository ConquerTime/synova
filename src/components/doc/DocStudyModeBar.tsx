'use client';

import { BookOpen, Castle, EyeOff, GitFork, MessageSquareText } from 'lucide-react';
import { supportsStudyMode } from '@/lib/kb/study-mode';
import type { KbDocDetail, StudyMode } from '@/lib/kb/types';

const ITEM_BASE =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 transition';
const ITEM_IDLE = 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]';

export function DocStudyModeBar({
  doc,
  mode,
  onChange,
  className = '',
}: {
  doc: KbDocDetail;
  mode: StudyMode;
  onChange: (mode: StudyMode) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="阅读模式"
      className={`inline-flex max-w-full flex-wrap rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-xs font-medium ${className}`}
    >
      <button
        type="button"
        aria-pressed={mode === 'read'}
        onClick={() => onChange('read')}
        className={`${ITEM_BASE} ${
          mode === 'read'
            ? 'bg-white text-[var(--ink-primary)] shadow-2xs'
            : ITEM_IDLE
        }`}
      >
        <BookOpen className="h-3.5 w-3.5" />
        <span>原文</span>
      </button>

      <button
        type="button"
        aria-pressed={mode === 'outline'}
        onClick={() => onChange('outline')}
        className={`${ITEM_BASE} ${
          mode === 'outline' ? 'bg-blue-600 text-white shadow-2xs' : ITEM_IDLE
        }`}
      >
        <EyeOff className="h-3.5 w-3.5" />
        <span>大纲盲讲</span>
      </button>

      {supportsStudyMode(doc, 'mermaid') && (
        <button
          type="button"
          aria-pressed={mode === 'mermaid'}
          onClick={() => onChange('mermaid')}
          className={`${ITEM_BASE} ${
            mode === 'mermaid' ? 'bg-blue-600 text-white shadow-2xs' : ITEM_IDLE
          }`}
        >
          <GitFork className="h-3.5 w-3.5" />
          <span>图表盲讲</span>
        </button>
      )}

      {supportsStudyMode(doc, 'palace') && (
        <button
          type="button"
          aria-pressed={mode === 'palace'}
          onClick={() => onChange('palace')}
          className={`${ITEM_BASE} ${
            mode === 'palace'
              ? 'bg-indigo-700 text-white shadow-2xs'
              : ITEM_IDLE
          }`}
        >
          <Castle className="h-3.5 w-3.5" />
          <span>记忆宫殿</span>
        </button>
      )}

      {supportsStudyMode(doc, 'oral') && (
        <button
          type="button"
          aria-pressed={mode === 'oral'}
          onClick={() => onChange('oral')}
          className={`${ITEM_BASE} ${
            mode === 'oral' ? 'bg-emerald-700 text-white shadow-2xs' : ITEM_IDLE
          }`}
        >
          <MessageSquareText className="h-3.5 w-3.5" />
          <span>口述挖空</span>
        </button>
      )}
    </div>
  );
}