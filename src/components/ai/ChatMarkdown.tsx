'use client';

import { memo, useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Loader2 } from 'lucide-react';
import { rehypePlugins, remarkPlugins } from '@/lib/markdown-plugins';
import { classifyChatLink, splitUnclosedMermaidFence } from '@/lib/kb/chat-markdown';
import { markdownImageSrc } from '@/lib/kb/markdown-asset';
import { docHref } from '@/lib/kb/ui-meta';
import { MermaidDiagram } from '../MermaidDiagram';
import {
  ImageLinkProvider,
  ImageZoomButton,
  useImageLinkHref,
  useReadingLightbox,
} from '../doc/ReadingLightbox';

function isMermaidPreNode(node: unknown): boolean {
  const children = (
    node as {
      children?: Array<{
        type?: string;
        tagName?: string;
        properties?: { className?: unknown };
      }>;
    }
  )?.children;
  if (!Array.isArray(children)) return false;
  return children.some((child) => {
    if (child.type !== 'element' || child.tagName !== 'code') return false;
    const cls = child.properties?.className;
    if (Array.isArray(cls)) {
      return cls.some(
        (c) => typeof c === 'string' && c.toLowerCase() === 'language-mermaid'
      );
    }
    if (typeof cls === 'string') {
      return /\blanguage-mermaid\b/i.test(cls);
    }
    return false;
  });
}

function isImageOnlyLink(node: unknown): boolean {
  const children = (
    node as {
      children?: Array<{ type?: string; tagName?: string; value?: string }>;
    }
  )?.children;
  if (!Array.isArray(children)) return false;
  const meaningful = children.filter(
    (child) => !(child.type === 'text' && (child.value ?? '').trim() === '')
  );
  return (
    meaningful.length === 1 &&
    meaningful[0].type === 'element' &&
    meaningful[0].tagName === 'img'
  );
}

/** Module-level stable pre renderer: unwraps mermaid fences so MermaidDiagram owns its card chrome. */
function ChatPre({
  node,
  children,
}: {
  node?: unknown;
  children?: ReactNode;
}) {
  if (isMermaidPreNode(node)) {
    return <div className="chat-md-mermaid-host">{children}</div>;
  }
  return <pre>{children}</pre>;
}

/** Module-level stable code renderer: avoids remounting MermaidDiagram across parent renders. */
function ChatCode({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const lightbox = useReadingLightbox();
  const match = /language-([\w-]+)/.exec(className || '');
  const language = match?.[1]?.toLowerCase();
  if (language === 'mermaid') {
    return (
      <MermaidDiagram
        code={String(children).replace(/\n$/, '')}
        onEnlarge={
          lightbox
            ? (svg) => lightbox.open({ kind: 'mermaid', svg })
            : undefined
        }
      />
    );
  }
  return <code className={className}>{children}</code>;
}

/** Module-level stable table wrapper for internal horizontal scrolling in narrow panels. */
function ChatTable({ children }: { children?: ReactNode }) {
  return (
    <div className="chat-md-table-wrap">
      <table>{children}</table>
    </div>
  );
}

function ChatMarkdownImage({
  src,
  alt,
  title,
  currentRelPath,
}: {
  src?: string | Blob;
  alt?: string;
  title?: string;
  currentRelPath: string;
}) {
  const lightbox = useReadingLightbox();
  const linkHref = useImageLinkHref();
  const resolvedSrc = markdownImageSrc(
    currentRelPath,
    typeof src === 'string' ? src : undefined
  );
  const altText = typeof alt === 'string' ? alt : '';
  const titleText = typeof title === 'string' ? title : '';

  if (!lightbox || !resolvedSrc) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={resolvedSrc}
        alt={altText}
        className="my-2 h-auto max-w-full rounded-md border border-[var(--line-hairline)]"
      />
    );
  }

  const open = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    event.preventDefault();
    event.stopPropagation();
    lightbox.open({
      kind: 'image',
      src: resolvedSrc,
      alt: altText,
      title: titleText,
      linkHref,
    });
  };

  return (
    <span className="group relative my-2 inline-block max-w-full align-top">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={resolvedSrc}
        alt={altText}
        title={titleText || undefined}
        onClick={open}
        className="block h-auto max-w-full cursor-zoom-in rounded-md border border-[var(--line-hairline)]"
      />
      <ImageZoomButton onClick={open} />
    </span>
  );
}

export const ChatMarkdown = memo(function ChatMarkdown({
  content,
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
  streaming = false,
  variant = 'default',
  className,
}: {
  content: string;
  currentRelPath: string;
  existingDocIds: ReadonlySet<string>;
  onNavigateDoc?: (docId: string) => void;
  streaming?: boolean;
  variant?: 'default' | 'user' | 'inline';
  className?: string;
}) {
  const { closedMarkdown, pendingMermaid } = useMemo(
    () => splitUnclosedMermaidFence(content),
    [content]
  );

  const components = useMemo<Components>(
    () => ({
      pre: ChatPre,
      code: ChatCode,
      table: ChatTable,
      a({ href, children, node }) {
        const raw = href ?? '';
        if (isImageOnlyLink(node)) {
          return <ImageLinkProvider href={raw}>{children}</ImageLinkProvider>;
        }
        const target = classifyChatLink(currentRelPath, raw, existingDocIds);
        if (target.kind === 'external') {
          return (
            <a
              href={target.href}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[var(--accent-primary)] underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
            >
              {children}
            </a>
          );
        }
        if (target.kind === 'hash') {
          return (
            <a
              href={target.href}
              className="font-medium text-[var(--accent-primary)] underline decoration-blue-300 underline-offset-2"
            >
              {children}
            </a>
          );
        }
        if (target.kind === 'kb') {
          if (onNavigateDoc) {
            return (
              <a
                href={docHref(target.docId)}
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
                  onNavigateDoc(target.docId);
                }}
                className="font-medium text-[var(--accent-primary)] underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
              >
                {children}
              </a>
            );
          }
          return (
            <Link
              href={docHref(target.docId)}
              className="font-medium text-[var(--accent-primary)] underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
            >
              {children}
            </Link>
          );
        }
        // Unresolved/hallucinated relative links degrade quietly to plain text (no Link2Off badge).
        return <span>{children}</span>;
      },
      img({ src, alt, title }) {
        return (
          <ChatMarkdownImage
            src={src}
            alt={alt}
            title={title}
            currentRelPath={currentRelPath}
          />
        );
      },
    }),
    [currentRelPath, existingDocIds, onNavigateDoc]
  );

  const rootClass = [
    'chat-md',
    variant === 'user' ? 'chat-md-user' : '',
    variant === 'inline' ? 'chat-md-inline' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootClass}>
      {closedMarkdown ? (
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={rehypePlugins}
          components={components}
        >
          {closedMarkdown}
        </ReactMarkdown>
      ) : null}

      {pendingMermaid !== null && (
        <div
          data-mermaid-streaming="1"
          className="my-2 rounded-lg border border-dashed border-blue-300 bg-[var(--accent-soft)] p-2 text-[11px]"
        >
          <div className="mb-1 flex items-center gap-1.5 font-medium text-[var(--accent-primary)]">
            {streaming ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            <span>
              {streaming
                ? '正在生成 Mermaid 图表（围栏闭合后渲染）…'
                : 'Mermaid 围栏未闭合（已保留源码）'}
            </span>
          </div>
          <pre className="m-0 overflow-x-auto rounded-md bg-slate-900 px-2 py-1.5 font-mono text-[11px] text-slate-200">
            <code>{pendingMermaid || 'mermaid'}</code>
          </pre>
        </div>
      )}
    </div>
  );
});
