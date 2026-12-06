import type { ReactNode } from 'react';

export interface RenderNarrationOptions {
  splitParagraphs?: boolean;
  paragraphClassName?: string;
  anchorClassName?: string;
  emptyFallback?: ReactNode;
}

const DEFAULT_ANCHOR_CLASS =
  'mx-0.5 rounded bg-[var(--accent-soft)] px-1 py-0.5 font-semibold text-[#0b193d]';

function renderNarrationLines(
  block: string,
  anchorClassName: string
): ReactNode {
  const lines = block.split('\n');
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <span key={lineIdx} className="block">
        {parts.map((part, partIdx) => {
          if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
              <strong key={partIdx} className={anchorClassName}>
                {part.slice(2, -2)}
              </strong>
            );
          }
          return <span key={partIdx}>{part}</span>;
        })}
      </span>
    );
  });
}

/**
 * Renders Scene blockquote narration markdown with highlighted `**bold**` pacing anchors.
 */
export function renderNarrationWithBoldAnchors(
  markdown: string,
  options?: RenderNarrationOptions
): ReactNode {
  if (!markdown.trim()) {
    return (
      options?.emptyFallback ?? (
        <span className="italic text-[var(--ink-secondary)]">
          （该分镜暂无引用块口播逐字稿）
        </span>
      )
    );
  }

  const anchorClassName = options?.anchorClassName ?? DEFAULT_ANCHOR_CLASS;
  if (options?.splitParagraphs) {
    const paragraphs = markdown.split(/\n{2,}/);
    const paragraphClassName = options.paragraphClassName ?? 'mb-4 last:mb-0';
    return paragraphs.map((para, pIdx) => (
      <p key={pIdx} className={paragraphClassName}>
        {renderNarrationLines(para, anchorClassName)}
      </p>
    ));
  }

  return renderNarrationLines(markdown, anchorClassName);
}
