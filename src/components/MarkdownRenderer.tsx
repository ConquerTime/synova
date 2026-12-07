'use client';

import { memo } from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import { Link2Off } from 'lucide-react';
import { rehypePlugins, remarkPlugins } from '@/lib/markdown-plugins';
import { MermaidDiagram } from './MermaidDiagram';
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

export const MarkdownRenderer = memo(function MarkdownRenderer({
  markdown,
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
  weakAnchorIds,
}: {
  markdown: string;
  currentRelPath: string;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
  /** 原文阅读模式：仅在已标红卡壳的标题旁展示轻量只读红点。 */
  weakAnchorIds?: Set<string>;
}) {
  return (
    <div className="md-prose">
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          h2({ node, children, ...props }) {
            const id = headingNodeId(node);
            return (
              <h2 {...props}>
                {children}
                {id && weakAnchorIds?.has(id) ? <WeakSpotDot /> : null}
              </h2>
            );
          },
          h3({ node, children, ...props }) {
            const id = headingNodeId(node);
            return (
              <h3 {...props}>
                {children}
                {id && weakAnchorIds?.has(id) ? <WeakSpotDot /> : null}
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
          code({ className, children }) {
            const match = /language-(\w+)/.exec(className || '');
            if (match?.[1]?.toLowerCase() === 'mermaid') {
              return <MermaidDiagram code={String(children).replace(/\n$/, '')} />;
            }
            return <code className={className}>{children}</code>;
          },
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
});
