import type { Element as HastElement, Root as HastRoot } from 'hast';

/**
 * 原文阅读器的标题锚点。
 *
 * 索引器的章节 id 是顺序 sec-N，无法跨编辑稳定引用；这里用「标题文本 + 同名序号」
 * 生成确定性 id，同时供阅读进度持久化与 #标题 链接使用。
 */
export function slugifyHeading(text: string): string {
  const slug = text
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\-_]/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'section';
}

export function headingId(text: string, occurrence: number): string {
  const base = slugifyHeading(text);
  return occurrence > 0 ? `${base}-${occurrence}` : base;
}

function collectText(node: HastElement): string {
  let text = '';
  for (const child of node.children) {
    if (child.type === 'text') {
      text += child.value;
    } else if (child.type === 'element') {
      text += collectText(child);
    }
  }
  return text;
}

/**
 * 在 katex/highlight 之前给标题写入 id，确保 id 基于 Markdown 原始文本，
 * 与运行时从 title 元素读到的 id 保持一致。
 */
export function rehypeHeadingIds() {
  return (tree: HastRoot) => {
    const counts = new Map<string, number>();

    const visit = (node: HastRoot | HastElement) => {
      if (node.type === 'element' && /^h[1-6]$/.test(node.tagName)) {
        const text = collectText(node).trim();
        const base = slugifyHeading(text);
        const occurrence = counts.get(base) ?? 0;
        counts.set(base, occurrence + 1);
        node.properties = { ...node.properties, id: headingId(text, occurrence) };
      }
      if ('children' in node) {
        for (const child of node.children) {
          if (child.type === 'element') visit(child);
        }
      }
    };

    visit(tree);
  };
}