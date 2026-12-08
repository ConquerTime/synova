'use client';

import { memo, type ReactNode } from 'react';
import Link from 'next/link';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Link2Off } from 'lucide-react';
import { rehypePlugins, remarkPlugins } from '@/lib/markdown-plugins';
import { MermaidDiagram } from './MermaidDiagram';
import {
  PalaceEntryCard,
  PalaceEntryContext,
  type PalaceEntryConfig,
} from './palace/PalaceEntryCard';
import { markdownImageSrc } from '@/lib/kb/markdown-asset';
import { isPalaceFenceLanguage } from '../../cli/src/lib/palace/schema.js';
import { docHref } from '@/lib/kb/ui-meta';

function resolveClientRelativeDocId(fromRelPath: string, rawHref: string): string | null {
  let clean = rawHref.trim();
  if (!clean) return null;
  if (/^(https?:|mailto:|tel:|data:|file:)/i.test(clean) || clean.startsWith('#')) {
    return null;
  }
  const hashIdx = clean.indexOf('#');
  if (hashIdx !== -1) clean = clean.slice(0, hashIdx);
  if (!clean) return null;
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // keep raw
  }

  const fromParts = fromRelPath.split('/');
  fromParts.pop(); // remove filename

  const segs = clean.startsWith('/') ? clean.slice(1).split('/') : [...fromParts, ...clean.split('/')];
  const stack: string[] = [];
  for (const s of segs) {
    if (!s || s === '.') continue;
    if (s === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(s);
    }
  }
  const normalized = stack.join('/');
  return normalized.replace(/\.md$/i, '');
}

function flattenText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return flattenText(props?.children);
  }
  return '';
}

function WeakSpotDot() {
  return (
    <span
      title="已标记卡壳（只读提示）"
      aria-label="已标记卡壳"
      className="ml-2 inline-block h-2 w-2 rounded-full bg-red-500 align-middle"
    />
  );
}

function headingNodeId(node: unknown): string | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const properties = (node as { properties?: Record<string, unknown> }).properties;
  const id = properties?.id;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

/**
 * 识别 mermaid 围栏的代码块组件。
 *
 * 必须保持模块级稳定引用：react-markdown 把 `components.code` 本身当作元素类型，
 * 父级重绘时若换成新函数，所有 mermaid 图都会被卸载再挂载，渲染随之重跑。
 */
function MermaidFenceCode({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const match = /language-([\w-]+)/.exec(className || '');
  const language = match?.[1]?.toLowerCase();
  if (language === 'mermaid') {
    return <MermaidDiagram code={String(children).replace(/\n$/, '')} />;
  }
  if (language && isPalaceFenceLanguage(language)) {
    return <PalaceEntryCard raw={String(children)} />;
  }
  return <code className={className}>{children}</code>;
}

export interface MarkdownComponentOptions {
  currentRelPath: string;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
  onCaptureSection?: (heading: string, headingId?: string) => void;
  weakAnchorIds?: Set<string>;
}

export function buildMarkdownComponents({
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
  onCaptureSection,
  weakAnchorIds,
}: MarkdownComponentOptions): Components {
  return {
    h2({ node, children, ...props }) {
      const headingId = headingNodeId(node);
      const headingText = flattenText(children).trim();
      return (
        <h2 {...props} id={headingId} className="group/md-h2">
          {children}
          {headingId && weakAnchorIds?.has(headingId) ? <WeakSpotDot /> : null}
          {onCaptureSection ? (
            <button
              type="button"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onCaptureSection(headingText, headingId);
              }}
              title="为这个小节记录修订项"
              className="ml-2 inline-flex translate-y-[-1px] select-none items-center rounded border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 align-middle text-[10px] font-normal text-[var(--ink-secondary)] opacity-0 transition hover:bg-[var(--bg-tint)] focus:opacity-100 group-hover/md-h2:opacity-100"
            >
              记录修订项
            </button>
          ) : null}
        </h2>
      );
    },
    h3({ node, children, ...props }) {
      const headingId = headingNodeId(node);
      return (
        <h3 {...props}>
          {children}
          {headingId && weakAnchorIds?.has(headingId) ? <WeakSpotDot /> : null}
        </h3>
      );
    },
    a({ href, children }) {
      const raw = href ?? '';
      if (/^(https?:|mailto:|tel:)/i.test(raw)) {
        return (
          <a
            href={raw}
            target="_blank"
            rel="noreferrer"
            className="text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900"
          >
            {children}
          </a>
        );
      }
      if (raw.startsWith('#')) {
        return (
          <a
            href={raw}
            className="text-blue-700 underline decoration-blue-300 underline-offset-3"
          >
            {children}
          </a>
        );
      }
      const resolvedId = resolveClientRelativeDocId(currentRelPath, raw);
      if (resolvedId && existingDocIds.has(resolvedId)) {
        if (onNavigateDoc) {
          return (
            <a
              href={docHref(resolvedId)}
              onClick={(event) => {
                if (
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                ) {
                  return;
                }
                event.preventDefault();
                onNavigateDoc(resolvedId);
              }}
              className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900"
            >
              {children}
            </a>
          );
        }
        return (
          <Link
            href={docHref(resolvedId)}
            className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900"
          >
            {children}
          </Link>
        );
      }
      return (
        <span
          title={`链接目标暂未存在于知识库：${raw}`}
          className="inline-flex items-center gap-1 rounded border border-dashed border-amber-300 bg-amber-50/70 px-1.5 py-0.5 text-amber-800"
        >
          <Link2Off className="h-3 w-3" />
          <span>{children}</span>
        </span>
      );
    },
    img({ src, alt }) {
      return (
        // 本地配图走知识库只读接口；外链与 data URI 保持原样。
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={markdownImageSrc(currentRelPath, typeof src === 'string' ? src : undefined)}
          alt={typeof alt === 'string' ? alt : ''}
          className="my-3 h-auto max-w-full rounded-md border border-[var(--line-hairline)]"
        />
      );
    },
    code: MermaidFenceCode,
  };
}

export const MarkdownRenderer = memo(function MarkdownRenderer({
  markdown,
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
  onCaptureSection,
  weakAnchorIds,
  palaceEntry,
}: {
  markdown: string;
  palaceEntry?: PalaceEntryConfig;
} & MarkdownComponentOptions) {
  const content = (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={buildMarkdownComponents({
        currentRelPath,
        existingDocIds,
        onNavigateDoc,
        onCaptureSection,
        weakAnchorIds,
      })}
    >
      {markdown}
    </ReactMarkdown>
  );

  return (
    <div className="md-prose">
      {palaceEntry ? (
        <PalaceEntryContext.Provider value={palaceEntry}>
          {content}
        </PalaceEntryContext.Provider>
      ) : (
        content
      )}
    </div>
  );
});
