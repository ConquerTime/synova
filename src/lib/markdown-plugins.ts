import type { Root as HastRoot, Element as HastElement } from 'hast';
import type { Root as MdastRoot, Parent, Paragraph } from 'mdast';
import type { Math as MathNode } from 'mdast-util-math';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import { common, createLowlight } from 'lowlight';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type { PluggableList } from 'unified';
import { rehypeHeadingIds } from './kb/heading-anchors';

/**
 * 主阅读器与面试模块渲染器共用的 Markdown 插件配置。
 * 任何公式/高亮行为调整都应只改这里，避免两个入口漂移。
 */

// lowlight 默认 common 语言集不含 Dockerfile，这里显式补注册以覆盖知识库现有围栏语言。
const highlightLanguages = { ...common, dockerfile };
const highlightRegistry = createLowlight(highlightLanguages);

/**
 * remark-math 会把「整段只有一个单行 $$...$$」解析为 inlineMath。
 * 在 mdast 层把这类段落提升为块级 math 节点，保证 KaTeX 输出 katex-display。
 * 仅处理段落唯一内容是同一行 $$...$$ 的情况，不影响行内 $...$、代码围栏与句中 $$。
 */
function remarkSingleLineDisplayMath() {
  return (tree: MdastRoot, file: { value?: unknown }) => {
    const source = typeof file.value === 'string' ? file.value : '';
    if (!source) return;

    const promote = (paragraph: Paragraph, index: number, parent: Parent) => {
      const meaningful = paragraph.children.filter(
        (child) => !(child.type === 'text' && child.value.trim() === '')
      );
      if (meaningful.length !== 1) return;

      const inlineMath = meaningful[0];
      if (inlineMath.type !== 'inlineMath') return;

      const start = inlineMath.position?.start.offset;
      const end = inlineMath.position?.end.offset;
      if (typeof start !== 'number' || typeof end !== 'number') return;

      const raw = source.slice(start, end);
      if (!raw.startsWith('$$') || !raw.endsWith('$$') || /[\r\n]/.test(raw)) {
        return;
      }

      const value = raw.slice(2, -2).trim();
      const mathNode: MathNode = {
        type: 'math',
        value,
        data: {
          hName: 'pre',
          hChildren: [
            {
              type: 'element',
              tagName: 'code',
              properties: { className: ['language-math', 'math-display'] },
              children: [{ type: 'text', value }],
            },
          ],
        },
        position: paragraph.position,
      };
      parent.children[index] = mathNode;
    };

    const visit = (node: MdastRoot | Parent) => {
      node.children.forEach((child, index) => {
        if (child.type === 'paragraph') {
          promote(child, index, node as Parent);
        }
        if ('children' in child) {
          visit(child as Parent);
        }
      });
    };

    visit(tree);
  };
}

/**
 * rehype-highlight v7 没有 ignoreMissing：未知语言会在内部 catch 后保持文字，
 * 但会先给 <code> 加上 hljs 基类。这里在着色前把未注册语言（含 Plain、mermaid）
 * 标记为 no-highlight，使其保持纯文本且不出现 hljs 类。
 */
function rehypeSkipUnsupportedCode() {
  return (tree: HastRoot) => {
    const visit = (node: HastRoot | HastElement) => {
      for (const child of node.children) {
        if (child.type !== 'element') continue;

        if (child.tagName === 'code') {
          const classNames = child.properties.className;
          if (Array.isArray(classNames)) {
            const langClass = classNames.find(
              (name): name is string =>
                typeof name === 'string' && name.startsWith('language-')
            );
            const lang = langClass?.slice('language-'.length);
            if (lang && !highlightRegistry.registered(lang)) {
              classNames.push('no-highlight');
            }
          }
        }

        visit(child);
      }
    };

    visit(tree);
  };
}

export const remarkPlugins: PluggableList = [
  remarkGfm,
  remarkMath,
  remarkSingleLineDisplayMath,
];

export const rehypePlugins: PluggableList = [
  // 标题 id 必须在 katex 之前生成：保证 id 基于 Markdown 原始文本，
  // 与阅读进度运行时读到的 title id 一致。
  rehypeHeadingIds,
  // throwOnError: false —— 非法 LaTeX 降级为 KaTeX 红字错误，不中断整页渲染。
  // 默认输出 htmlAndMathml，且不启用 trust。
  [rehypeKatex, { throwOnError: false }],
  rehypeSkipUnsupportedCode,
  // detect: false —— 未标注语言不猜测；未注册语言由 rehypeSkipUnsupportedCode 提前跳过。
  [rehypeHighlight, { detect: false, languages: highlightLanguages }],
];
