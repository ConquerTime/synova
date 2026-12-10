'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Clock, Trash2 } from 'lucide-react';

export interface AiHistoryItemView {
  id: string;
  title: string;
  updatedLabel: string;
  metaLabel: string;
  isLatest: boolean;
  isFocused?: boolean;
}

export function AiHistoryBar({
  items,
  activeId,
  loading,
  disabled,
  disabledReason,
  rightSlot,
  contextStrip,
  emptyPopoverText,
  deleteConfirmPrompt,
  popoverAriaLabel,
  onSelect,
  onDelete,
}: {
  items: AiHistoryItemView[];
  activeId: string | null;
  loading: boolean;
  disabled: boolean;
  disabledReason?: string;
  rightSlot: ReactNode;
  contextStrip: ReactNode;
  emptyPopoverText: string;
  deleteConfirmPrompt: string;
  popoverAriaLabel: string;
  onSelect: (id: string) => void;
  onDelete: (id: string) => Promise<boolean | void> | boolean | void;
}) {
  const [open, setOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
      setConfirmDeleteId(null);
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setConfirmDeleteId(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        setConfirmDeleteId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleConfirmDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    try {
      const outcome = await onDelete(id);
      if (outcome !== false) {
        setConfirmDeleteId(null);
      }
    } catch {
      // Caller surfaces the error; keep row interactive without unhandled rejections.
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div ref={rootRef} className="relative mb-2 shrink-0 min-w-0">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <button
          type="button"
          disabled={disabled || loading}
          aria-expanded={open}
          title={disabled && disabledReason ? disabledReason : '查看本模式历史记录'}
          onClick={() => {
            setOpen((prev) => !prev);
            setConfirmDeleteId(null);
          }}
          className="inline-flex max-w-[64%] items-center gap-1.5 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-tint)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Clock className="h-3 w-3 shrink-0 text-[var(--ink-secondary)]" />
          <span className="truncate">历史记录 ({items.length})</span>
          {open ? (
            <ChevronUp className="h-3 w-3 shrink-0 text-[var(--ink-secondary)]" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0 text-[var(--ink-secondary)]" />
          )}
        </button>

        <div className="shrink-0">{rightSlot}</div>
      </div>

      <div className="mt-1.5 min-w-0">{contextStrip}</div>

      {open && (
        <div
          role="region"
          aria-label={popoverAriaLabel}
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-1 shadow-lg"
        >
          {items.length === 0 ? (
            <div className="px-2.5 py-3.5 text-center text-[11px] text-[var(--ink-secondary)]">
              {emptyPopoverText}
            </div>
          ) : (
            items.map((item) => {
              const isSelected = item.id === activeId;
              const confirming = confirmDeleteId === item.id;
              const isDeleting = deletingId === item.id;
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (confirming || isDeleting) return;
                    onSelect(item.id);
                    setOpen(false);
                    setConfirmDeleteId(null);
                  }}
                  onKeyDown={(event) => {
                    if (confirming || isDeleting) return;
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelect(item.id);
                      setOpen(false);
                      setConfirmDeleteId(null);
                    }
                  }}
                  className={`flex cursor-pointer flex-col gap-1 rounded-md border-l-[3px] px-2 py-1.5 transition ${
                    isSelected
                      ? 'border-l-[var(--accent-primary)] bg-[var(--accent-soft)]'
                      : 'border-l-transparent hover:bg-[var(--bg-canvas)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center justify-between gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--ink-primary)]">
                      {item.title}
                    </span>
                    {item.isLatest && (
                      <span className="shrink-0 rounded bg-blue-100 px-1 py-px text-[10px] font-semibold text-blue-800">
                        最近
                      </span>
                    )}
                    {item.isFocused && (
                      <span className="shrink-0 rounded bg-amber-100 px-1 py-px text-[10px] font-medium text-amber-800">
                        弱点聚焦
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--ink-secondary)]">
                    <span className="truncate">
                      {item.updatedLabel} · {item.metaLabel}
                    </span>
                    {!confirming && (
                      <button
                        type="button"
                        title="删除这条记录"
                        onClick={(event) => {
                          event.stopPropagation();
                          setConfirmDeleteId(item.id);
                        }}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10.5px] text-[var(--ink-secondary)] transition hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>删除</span>
                      </button>
                    )}
                  </div>

                  {confirming && (
                    <div
                      onClick={(event) => event.stopPropagation()}
                      className="mt-0.5 flex items-center justify-between gap-1.5 border-t border-dashed border-red-200 pt-1 text-[10.5px] text-red-800"
                    >
                      <span className="min-w-0 truncate">{deleteConfirmPrompt}</span>
                      <span className="inline-flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] disabled:opacity-50"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleConfirmDelete(item.id)}
                          className="rounded border border-red-300 bg-red-600 px-1.5 py-0.5 text-[10.5px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {isDeleting ? '删除中…' : '确认删除'}
                        </button>
                      </span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
