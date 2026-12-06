'use client';

import { useState } from 'react';
import type { ProvenanceEntry, ProvenanceTier } from '@/lib/interview/types';

const TIER_STYLES: Record<ProvenanceTier, string> = {
  A: 'bg-[#E7F6EC] text-[#136C3E] border-[#B7E4C7]',
  B: 'bg-[#E8F0FE] text-[#1D4ED8] border-[#BFDBFE]',
  C: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  D: 'bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]',
};

export function ProvenanceBadge({
  entry,
  displayText,
  compact = false,
}: {
  entry: ProvenanceEntry;
  displayText?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const style = TIER_STYLES[entry.tier];

  return (
    <span className="relative inline-block align-baseline">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title={`${entry.label}：${entry.rule}`}
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[0.84em] font-medium leading-tight transition-colors ${style}`}
      >
        <span>{displayText ?? entry.pattern}</span>
        {!compact && <span className="text-[11px] opacity-80">[{entry.tier}]</span>}
      </button>
      {open && (
        <span
          role="dialog"
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full z-40 mt-1.5 block w-72 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-3 text-left text-xs leading-relaxed text-[var(--ink-primary)] shadow-md"
        >
          <span className="mb-1 flex items-center justify-between gap-2">
            <span className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${style}`}>
              {entry.label}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              关闭
            </button>
          </span>
          <span className="block text-[var(--ink-primary)]">{entry.rule}</span>
        </span>
      )}
    </span>
  );
}
