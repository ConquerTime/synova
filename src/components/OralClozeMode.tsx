'use client';

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { ClozeToken, OralSegment } from '@/lib/kb/types';

function renderClozeText(
  plainText: string,
  tokens: ClozeToken[],
  revealedKeys: Set<string>,
  segId: string,
  onReveal: (key: string) => void
) {
  if (tokens.length === 0) return <span>{plainText}</span>;

  const sorted = [...tokens].sort((a, b) => b.text.length - a.text.length);
  const escaped = sorted.map((t) => t.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'g');
  const tokenMap = new Map(sorted.map((t) => [t.text, t]));

  const parts = plainText.split(regex);
  return (
    <>
      {parts.map((part, idx) => {
        const tok = tokenMap.get(part);
        if (!tok) return <span key={idx}>{part}</span>;
        const key = `${segId}:${idx}:${part}`;
        const isShown = revealedKeys.has(key);
        if (isShown) {
          return (
            <button
              key={key}
              type="button"
              onClick={() => onReveal(key)}
              className="mx-0.5 inline rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-900"
            >
              {part}
            </button>
          );
        }
        return (
          <button
            key={key}
            type="button"
            onClick={() => onReveal(key)}
            className="mx-0.5 inline rounded border border-dashed border-blue-400 bg-blue-50 px-2 py-0.5 font-mono text-xs font-medium text-blue-700 hover:bg-blue-100"
          >
            {tok.kind === 'metric' ? '指标?' : tok.kind === 'tradeoff' ? '取舍?' : '关键词?'}
          </button>
        );
      })}
    </>
  );
}

export function OralClozeMode({ segments }: { segments: OralSegment[] }) {
  const [mode, setMode] = useState<'skeleton' | 'cloze'>('skeleton');
  const [revealedSegs, setRevealedSegs] = useState<Set<string>>(() => new Set());
  const [revealedTokens, setRevealedTokens] = useState<Set<string>>(() => new Set());

  if (segments.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--ink-secondary)]">
        当前文档不包含口述引用块（`&gt;`）。
      </div>
    );
  }

  const toggleSeg = (id: string) => {
    setRevealedSegs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleToken = (key: string) => {
    setRevealedTokens((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
        <span>
          <strong>口述训练模式</strong>：骨架模式只露加粗锚点词；挖空模式隐藏关键指标与工程取舍词，点击单个空位或段落即可核对。
        </span>
        <div className="inline-flex rounded-lg border border-emerald-200 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setMode('skeleton')}
            className={`rounded-md px-2.5 py-1 font-medium ${
              mode === 'skeleton' ? 'bg-emerald-700 text-white' : 'text-emerald-800'
            }`}
          >
            骨架模式
          </button>
          <button
            type="button"
            onClick={() => setMode('cloze')}
            className={`rounded-md px-2.5 py-1 font-medium ${
              mode === 'cloze' ? 'bg-emerald-700 text-white' : 'text-emerald-800'
            }`}
          >
            指标挖空
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {segments.map((seg, idx) => {
          const isOpen = revealedSegs.has(seg.id);
          return (
            <div
              key={seg.id}
              className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-slate-400">
                    #{idx + 1}
                  </span>
                  <span className="text-xs font-semibold text-[var(--ink-primary)]">
                    {seg.cueLabel}
                  </span>
                </div>
                {mode === 'skeleton' && (
                  <button
                    type="button"
                    onClick={() => toggleSeg(seg.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] px-2 py-1 text-xs text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
                  >
                    {isOpen ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>收起原句</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        <span>看原句</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {mode === 'skeleton' ? (
                <div className="mt-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {seg.anchors.map((a) => (
                      <span
                        key={a}
                        className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-900"
                      >
                        {a}
                      </span>
                    ))}
                  </div>
                  {isOpen && (
                    <p className="mt-3 border-t border-[var(--line-hairline)] pt-3 text-sm leading-relaxed text-[var(--ink-primary)]">
                      {seg.plainText}
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-2.5 text-[15px] leading-relaxed text-[var(--ink-primary)]">
                  {renderClozeText(
                    seg.plainText,
                    seg.clozeTokens,
                    revealedTokens,
                    seg.id,
                    toggleToken
                  )}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
