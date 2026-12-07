'use client';

import { useEffect, useRef } from 'react';
import { ListTree } from 'lucide-react';
import { DocOutlineCard } from './DocOutlineCard';
import type { DocOutlineItem } from '@/lib/kb/doc-outline';

interface RefLike<T> {
  readonly current: T | null;
}

/**
 * 全屏阅读与窄屏（< 1024px）下的右下角悬浮大纲：
 * 常驻 FAB 按钮 + 向上展开的大纲卡片，按需自动避让底部复习栏与顶部控件。
 */
export function DocFloatingOutline({
  open,
  items,
  activeId,
  bottomOffset,
  topReserve,
  autoClose,
  toggleButtonRef,
  onToggle,
  onClose,
  onJump,
}: {
  open: boolean;
  items: DocOutlineItem[];
  activeId: string | null;
  bottomOffset: number;
  /** 顶部预留高度，用于约束浮层最大高度，避免遮挡退出全屏或顶部路线栏 */
  topReserve: number;
  /** 窄屏（无论是否全屏）为 true：点击标题跳转与点击外部区域自动收起 */
  autoClose: boolean;
  /** 窄屏非全屏顶栏「大纲」按钮 ref，外部点击关闭时排除，避免双重切换 */
  toggleButtonRef?: RefLike<HTMLElement>;
  onToggle: () => void;
  onClose: () => void;
  onJump: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !autoClose) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (toggleButtonRef?.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open, autoClose, onClose, toggleButtonRef]);

  const handleJump = (id: string) => {
    onJump(id);
    if (autoClose) onClose();
  };

  return (
    <div
      ref={containerRef}
      style={{ bottom: `${bottomOffset}px` }}
      className="fixed right-4 z-[60] flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2"
    >
      {open && (
        <DocOutlineCard
          items={items}
          activeId={activeId}
          onJump={handleJump}
          onClose={onClose}
          className="w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]/95 shadow-lg backdrop-blur"
          listClassName="overflow-y-auto px-2 py-1.5"
          listStyle={{
            maxHeight: `min(50vh, max(120px, calc(100vh - ${bottomOffset + topReserve + 96}px)))`,
          }}
        />
      )}

      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={open ? 'doc-outline-panel' : undefined}
        aria-label={open ? '收起大纲' : '打开大纲'}
        title={open ? '收起大纲（Esc）' : '打开大纲'}
        className={`inline-flex h-10 w-10 items-center justify-center rounded-full border shadow-md backdrop-blur transition ${
          open
            ? 'border-blue-300 bg-blue-600 text-white hover:bg-blue-700'
            : 'border-[var(--line-hairline)] bg-[var(--bg-surface)]/95 text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
        }`}
      >
        <ListTree className="h-4 w-4" />
      </button>
    </div>
  );
}
