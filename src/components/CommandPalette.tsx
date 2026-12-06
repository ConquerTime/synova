'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X, CornerDownLeft } from 'lucide-react';
import { useKb } from './KbProvider';
import { docHref, LAYER_META } from '@/lib/kb/ui-meta';
import type { SearchHit } from '@/lib/kb/types';

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen } = useKb();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!paletteOpen) return;
    setQuery('');
    setActiveIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { hits: SearchHit[] };
        if (!cancelled) {
          setHits(data.hits);
          setActiveIdx(0);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, paletteOpen]);

  useEffect(() => {
    if (!paletteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPaletteOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((prev) => (hits.length > 0 ? (prev + 1) % hits.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((prev) =>
          hits.length > 0 ? (prev - 1 + hits.length) % hits.length : 0
        );
      } else if (e.key === 'Enter' && hits[activeIdx]) {
        e.preventDefault();
        const target = hits[activeIdx];
        setPaletteOpen(false);
        router.push(docHref(target.id));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen, hits, activeIdx, router, setPaletteOpen]);

  if (!paletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/35 px-4 pt-[12vh] backdrop-blur-[1px]"
      onClick={() => setPaletteOpen(false)}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--line-hairline)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--ink-secondary)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="检索知识库标题、小节、标签或中文关键词（如：记忆、流式、竞态、板书）…"
            className="flex-1 bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-slate-400 focus:outline-none"
          />
          {loading && (
            <span className="text-xs text-[var(--ink-secondary)]">检索中…</span>
          )}
          <button
            type="button"
            onClick={() => setPaletteOpen(false)}
            className="rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto divide-y divide-[var(--line-hairline)]">
          {hits.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-[var(--ink-secondary)]">
              没有匹配到相关文档，换个关键词试试。
            </div>
          ) : (
            hits.map((hit, idx) => {
              const layerMeta = LAYER_META[hit.layer];
              const active = idx === activeIdx;
              return (
                <button
                  key={hit.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    setPaletteOpen(false);
                    router.push(docHref(hit.id));
                  }}
                  className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition ${
                    active ? 'bg-blue-50/75' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${layerMeta.badgeClass}`}
                      >
                        {layerMeta.shortLabel}
                      </span>
                      {hit.kind === 'html' && (
                        <span className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                          HTML
                        </span>
                      )}
                      <span className="truncate text-sm font-medium text-[var(--ink-primary)]">
                        {hit.title}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                        {hit.domain}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                      {hit.snippet}
                    </p>
                  </div>
                  <div className="shrink-0 pt-1 text-slate-400">
                    {active && <CornerDownLeft className="h-3.5 w-3.5 text-blue-600" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--line-hairline)] bg-[var(--bg-tint)] px-4 py-2 text-[11px] text-[var(--ink-secondary)]">
          <span>↑ / ↓ 选择 · Enter 打开文档 · Esc 关闭</span>
          <span>共 {hits.length} 条结果</span>
        </div>
      </div>
    </div>
  );
}
