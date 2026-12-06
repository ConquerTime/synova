'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FileText, MessageSquare, Search, ShieldAlert, X } from 'lucide-react';
import type {
  ChapterDoc,
  OralScript,
  ProvenanceEntry,
  ReviewCard,
} from '@/lib/interview/types';

export type InterviewPaletteTarget =
  | { kind: 'script'; scriptId: string }
  | { kind: 'card'; cardId: string }
  | { kind: 'chapter'; chapterId: string }
  | { kind: 'emergency'; projectSlug: string };

export function InterviewCommandPalette({
  open,
  onClose,
  scripts,
  cards,
  chapters,
  provenanceCatalog,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  scripts: OralScript[];
  cards: ReviewCard[];
  chapters: ChapterDoc[];
  provenanceCatalog: ProvenanceEntry[];
  onSelect: (target: InterviewPaletteTarget) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Array<{
      id: string;
      badge: string;
      badgeTone: string;
      title: string;
      subtitle: string;
      target: InterviewPaletteTarget;
    }> = [];

    if (!q) {
      for (const s of scripts.slice(0, 6)) {
        out.push({
          id: `s-${s.id}`,
          badge: '口述稿',
          badgeTone: 'bg-[var(--accent-soft)] text-[var(--accent-primary)]',
          title: `${s.projectTitle} · ${s.title}`,
          subtitle: `${s.targetSeconds}s · ${s.sourceFile}`,
          target: { kind: 'script', scriptId: s.id },
        });
      }
      return out;
    }

    for (const p of provenanceCatalog) {
      if (
        p.pattern.toLowerCase().includes(q) ||
        p.rule.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q)
      ) {
        out.push({
          id: `p-${p.id}`,
          badge: p.label,
          badgeTone:
            p.tier === 'D'
              ? 'bg-[#FEE2E2] text-[#B91C1C]'
              : p.tier === 'C'
                ? 'bg-[#FEF3C7] text-[#92400E]'
                : 'bg-[#E7F6EC] text-[#136C3E]',
          title: `数字口径「${p.pattern}」`,
          subtitle: p.rule,
          target: {
            kind: 'emergency',
            projectSlug: p.projectSlug === 'global' ? 'all' : p.projectSlug,
          },
        });
      }
    }

    for (const s of scripts) {
      const hay = `${s.projectTitle} ${s.title} ${s.segments.map((x) => x.plainText).join(' ')} ${s.hooks
        .map((h) => h.hook + h.coreAnswer)
        .join(' ')}`.toLowerCase();
      if (hay.includes(q)) {
        out.push({
          id: `s-${s.id}`,
          badge: '口述稿',
          badgeTone: 'bg-[var(--accent-soft)] text-[var(--accent-primary)]',
          title: `${s.projectTitle} · ${s.title}`,
          subtitle: s.subtitle || s.sourceFile,
          target: { kind: 'script', scriptId: s.id },
        });
      }
    }

    for (const c of cards) {
      if (out.length >= 24) break;
      const hay = `${c.id} ${c.topic} ${c.question} ${c.answerMarkdown} ${c.tags.join(' ')}`.toLowerCase();
      if (hay.includes(q)) {
        out.push({
          id: `c-${c.id}`,
          badge: c.category === 'project-followup' ? '项目追问' : c.category,
          badgeTone: 'bg-[var(--bg-tint)] text-[var(--ink-primary)]',
          title: c.question.slice(0, 88),
          subtitle: `${c.topic} · ${c.sourceFile}`,
          target: { kind: 'card', cardId: c.id },
        });
      }
    }

    for (const ch of chapters) {
      if (out.length >= 28) break;
      if (`${ch.title} ${ch.sourceFile}`.toLowerCase().includes(q)) {
        out.push({
          id: `ch-${ch.id}`,
          badge: '章节原文',
          badgeTone: 'bg-[var(--bg-tint)] text-[var(--ink-secondary)]',
          title: ch.title,
          subtitle: ch.sourceFile,
          target: { kind: 'chapter', chapterId: ch.id },
        });
      }
    }

    return out.slice(0, 24);
  }, [query, scripts, cards, chapters, provenanceCatalog]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/35 px-4 pt-16 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--line-hairline)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--ink-secondary)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((prev) =>
                  results.length > 0 ? (prev - 1 + results.length) % results.length : 0
                );
              } else if (e.key === 'Enter' && results[activeIdx]) {
                e.preventDefault();
                onSelect(results[activeIdx].target);
                onClose();
              }
            }}
            placeholder="搜面试稿、数字口径、追问或八股..."
            className="w-full bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[420px] divide-y divide-[var(--line-hairline)] overflow-y-auto">
          {results.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[var(--ink-secondary)]">
              未找到匹配「{query}」的讲稿、口径或题库条目
            </div>
          ) : (
            results.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  onSelect(item.target);
                  onClose();
                }}
                className={`flex w-full items-start gap-3 px-4 py-2.5 text-left ${
                  idx === activeIdx ? 'bg-blue-50/75' : 'hover:bg-[var(--bg-canvas)]'
                }`}
              >
                <span className="mt-0.5 text-[var(--ink-secondary)]">
                  {item.target.kind === 'script' ? (
                    <FileText className="h-4 w-4" />
                  ) : item.target.kind === 'emergency' ? (
                    <ShieldAlert className="h-4 w-4" />
                  ) : item.target.kind === 'chapter' ? (
                    <BookOpen className="h-4 w-4" />
                  ) : (
                    <MessageSquare className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${item.badgeTone}`}>
                      {item.badge}
                    </span>
                    <span className="truncate text-sm font-medium text-[var(--ink-primary)]">
                      {item.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--ink-secondary)]">
                    {item.subtitle}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
