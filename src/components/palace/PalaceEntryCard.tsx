'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import { BookOpen, EyeOff, Landmark, TriangleAlert } from 'lucide-react';
import { parsePalaceFence } from '../../../cli/src/lib/palace/schema.js';
import { palaceEntrySummary } from '@/lib/kb/palace';
import type { Palace, PalaceView, WeakSpotRecord } from '@/lib/kb/types';

export interface PalaceEntryConfig {
  weakSpots?: Record<string, WeakSpotRecord>;
  onOpenPalace?: (palaceId: string, view: PalaceView) => void;
}

/** 原文阅读中的宫殿围栏共享当前弱点与跳转入口。 */
export const PalaceEntryContext = createContext<PalaceEntryConfig>({});

const RAW_TOGGLE =
  'inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]';

/**
 * 原文阅读里的「🏛️ 记忆宫殿」入口卡。
 * 合法宫殿显示摘要与三个动作；坏块显示可读诊断，且默认不铺开源码。
 */
export function PalaceEntryCard({ raw }: { raw: string }) {
  const { weakSpots, onOpenPalace } = useContext(PalaceEntryContext);
  const [showRaw, setShowRaw] = useState(false);
  const parsed = useMemo(() => parsePalaceFence(raw), [raw]);

  const rawBlock = showRaw ? (
    <pre className="mt-3 max-h-72 overflow-auto rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-[11px] leading-relaxed text-[var(--ink-secondary)]">
      {raw.trim()}
    </pre>
  ) : null;

  if (!parsed.ok || !parsed.palace) {
    return (
      <div className="my-5 rounded-xl border border-amber-300 bg-amber-50/80 p-4 text-xs text-amber-900">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <TriangleAlert className="h-4 w-4" />
          <span>记忆宫殿数据无法解析</span>
        </div>
        <p className="mt-1 text-[11px] text-amber-800">
          这篇笔记的正文与索引不受影响；修正下面这处围栏后即可打开宫殿。
        </p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5">
          {parsed.errors.map((error: string) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setShowRaw((value) => !value)}
          className={`mt-3 ${RAW_TOGGLE}`}
          aria-expanded={showRaw}
        >
          {showRaw ? '收起原始 JSON' : '查看原始 JSON'}
        </button>
        {rawBlock}
      </div>
    );
  }

  const palace = parsed.palace as Palace;
  const summary = palaceEntrySummary(palace, weakSpots);

  return (
    <div className="my-5 rounded-xl border border-indigo-200 border-l-4 border-l-indigo-600 bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-900">
          <Landmark className="h-4 w-4" />
          记忆宫殿
        </span>
        <span className="text-sm font-medium text-[var(--ink-primary)]">
          {summary.title}
        </span>
        <span className="rounded border border-indigo-200 bg-white/70 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
          {summary.layoutLabel}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--ink-secondary)]">
        <span>{summary.roomCount} 个房间</span>
        <span
          className={
            summary.activeFuzzyCount > 0
              ? 'font-medium text-red-700'
              : 'text-[var(--ink-secondary)]'
          }
        >
          {summary.activeFuzzyCount} 个模糊房间
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!onOpenPalace}
          onClick={() => onOpenPalace?.(palace.id, 'explore')}
          className="inline-flex items-center gap-1 rounded-md bg-indigo-700 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <BookOpen className="h-3 w-3" />
          打开蓝图
        </button>
        <button
          type="button"
          disabled={!onOpenPalace}
          onClick={() => onOpenPalace?.(palace.id, 'quiz')}
          className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-800 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <EyeOff className="h-3 w-3" />
          直接遮挡盲讲
        </button>
        <button
          type="button"
          onClick={() => setShowRaw((value) => !value)}
          className={RAW_TOGGLE}
          aria-expanded={showRaw}
        >
          {showRaw ? '收起原始 JSON' : '查看原始 JSON'}
        </button>
      </div>

      {rawBlock}
    </div>
  );
}