'use client';

import { useEffect, useRef } from 'react';
import { ListTree } from 'lucide-react';
import type { DocOutlineItem } from '@/lib/kb/doc-outline';

/**
 * 原文阅读右栏的大纲卡片：H2/H3 导航 + 当前章节高亮。
 * 列表自身限高滚动，避免长文档把下方「脉络 / AI 抽测」挤出首屏。
 */
export function DocOutlineCard({
  items,
  activeId,
  onJump,
}: {
  items: DocOutlineItem[];
  activeId: string | null;
  onJump: (id: string) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  // 高亮项自动滚入卡片自身可视区：只调整列表 scrollTop，不带动整页。
  useEffect(() => {
    const list = listRef.current;
    if (!list || !activeId) return;
    const activeItem = Array.from(
      list.querySelectorAll<HTMLElement>('[data-outline-id]')
    ).find((element) => element.dataset.outlineId === activeId);
    if (!activeItem) return;
    const top = activeItem.offsetTop;
    const bottom = top + activeItem.offsetHeight;
    if (top < list.scrollTop) {
      list.scrollTop = top;
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight;
    }
  }, [activeId]);

  return (
    <section
      id="doc-outline-panel"
      aria-label="文档大纲"
      className="mb-3 overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center gap-1.5 border-b border-[var(--line-hairline)] px-4 py-2.5 text-xs font-semibold text-[var(--ink-primary)]">
        <ListTree className="h-3.5 w-3.5 text-blue-600" />
        <span>大纲</span>
      </div>
      {items.length === 0 ? (
        <div className="px-4 py-3 text-xs text-slate-400">暂无标题</div>
      ) : (
        <ul
          ref={listRef}
          className="max-h-[40vh] overflow-y-auto px-2 py-1.5"
        >
          {items.map((item) => {
            const active = item.id === activeId;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  data-outline-id={item.id}
                  onClick={() => onJump(item.id)}
                  aria-current={active ? 'location' : undefined}
                  title={item.text}
                  className={`block w-full truncate rounded-md py-1 pr-2 text-left text-xs transition ${
                    item.level === 3 ? 'pl-6' : 'pl-2'
                  } ${
                    active
                      ? 'bg-blue-50 font-semibold text-blue-700'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {item.text}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}