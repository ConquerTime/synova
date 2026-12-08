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
import { resolveClientRelativeDocId } from '@/lib/kb/markdown-link';
import { docHref } from '@/lib/kb/ui-meta';
import {
  ImageLinkProvider,
  ImageZoomButton,
  ReadingLightboxProvider,
  useImageLinkHref,
  useReadingLightbox,
} from './doc/ReadingLightbox';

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
  if (language && isPalaceFenceLanguage(language)) {
    return <PalaceEntryCard raw={String(children)} />;
  }
  return <code className={className}>{children}</code>;
}

/** 图片独占链接时，把原始 href 传给图片，供放大弹窗里的“打开链接”使用。 */
function isImageOnlyLink(node: unknown): boolean {
  const children = (node as { children?: Array<{ type?: string; tagName?: string; value?: string }> })
    ?.children;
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

function MarkdownImage({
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
      // 本地配图走知识库只读接口；外链与 data URI 保持原样。
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={resolvedSrc}
        alt={altText}
        className="my-3 h-auto max-w-full rounded-md border border-[var(--line-hairline)]"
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
    <span className="group relative my-3 inline-block max-w-full align-top">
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

export interface MarkdownComponentOptions {
  currentRelPath: string;
  existingDocIds: Set<string>;
  onNavigateDoc?: (docId: string) => void;
  onCaptureSection?: (heading: string, headingId?: string) => void;
  weakAnchorIds?: Set<string>;
  /** 原文阅读专用：图片与已渲染 Mermaid 图可点击放大。 */
  enableReadingLightbox?: boolean;
}

export function buildMarkdownComponents({
  currentRelPath,
  existingDocIds,
  onNavigateDoc,
  onCaptureSection,
  weakAnchorIds,
  enableReadingLightbox = false,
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
    a({ href, children, node }) {
      const raw = href ?? '';
      if (enableReadingLightbox && isImageOnlyLink(node)) {
        return <ImageLinkProvider href={raw}>{children}</ImageLinkProvider>;
      }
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
    img({ src, alt, title }) {
      return (
        <MarkdownImage
          src={src}
          alt={alt}
          title={title}
          currentRelPath={currentRelPath}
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
  enableReadingLightbox = false,
}: {
  markdown: string;
  palaceEntry?: PalaceEntryConfig;
} & MarkdownComponentOptions) {
  const body = (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={buildMarkdownComponents({
        currentRelPath,
        existingDocIds,
        onNavigateDoc,
        onCaptureSection,
        weakAnchorIds,
        enableReadingLightbox,
      })}
    >
      {markdown}
    </ReactMarkdown>
  );

  const content = palaceEntry ? (
    <PalaceEntryContext.Provider value={palaceEntry}>
      {body}
    </PalaceEntryContext.Provider>
  ) : (
    body
  );

  if (!enableReadingLightbox) {
    return <div className="md-prose">{content}</div>;
  }

  return (
    <ReadingLightboxProvider
      currentRelPath={currentRelPath}
      existingDocIds={existingDocIds}
      onNavigateDoc={onNavigateDoc}
    >
      <div className="md-prose">{content}</div>
    </ReadingLightboxProvider>
  );
});
