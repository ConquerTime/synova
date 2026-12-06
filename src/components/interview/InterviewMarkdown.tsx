'use client';

import { memo, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import { rehypePlugins, remarkPlugins } from '@/lib/markdown-plugins';
import { MermaidDiagram } from '@/components/MermaidDiagram';
import {
  findProvenanceMatches,
  getProvenanceCatalogVersion,
  subscribeProvenanceCatalog,
} from '@/lib/interview/provenance-highlighter';
import type { ProjectSlug } from '@/lib/interview/types';
import { ProvenanceBadge } from './ProvenanceBadge';

function renderTextWithProvenance(
  text: string,
  projectSlug: ProjectSlug
): ReactNode {
  const matches = findProvenanceMatches(text, projectSlug);
  if (matches.length === 0) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  matches.forEach((m, idx) => {
    if (m.start > cursor) {
      nodes.push(text.slice(cursor, m.start));
    }
    nodes.push(
      <ProvenanceBadge
        key={`${m.entry.id}-${idx}`}
        entry={m.entry}
        displayText={m.text}
      />
    );
    cursor = m.end;
  });
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return <>{nodes}</>;
}

export const InterviewMarkdown = memo(function InterviewMarkdown({
  content,
  projectSlug = 'global',
  highlightProvenance = true,
  className = 'interview-md',
}: {
  content: string;
  projectSlug?: ProjectSlug;
  highlightProvenance?: boolean;
  className?: string;
}) {
  // profile 的 catalog 可能在页面打开后重新加载；订阅版本号让 memo 组件同步刷新。
  useSyncExternalStore(
    subscribeProvenanceCatalog,
    getProvenanceCatalogVersion,
    getProvenanceCatalogVersion
  );

  const transformChildren = (children: ReactNode): ReactNode => {
    if (!highlightProvenance) return children;
    if (typeof children === 'string') {
      return renderTextWithProvenance(children, projectSlug);
    }
    if (Array.isArray(children)) {
      return children.map((child, idx) =>
        typeof child === 'string' ? (
          <span key={idx}>{renderTextWithProvenance(child, projectSlug)}</span>
        ) : (
          child
        )
      );
    }
    return children;
  };

  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          p: ({ children }) => <p>{transformChildren(children)}</p>,
          li: ({ children }) => <li>{transformChildren(children)}</li>,
          td: ({ children }) => <td>{transformChildren(children)}</td>,
          code: ({ className: codeClass, children }) => {
            const lang = /language-(\w+)/.exec(codeClass || '')?.[1]?.toLowerCase();
            if (lang === 'mermaid') {
              return <MermaidDiagram code={String(children).replace(/\n$/, '')} />;
            }
            return <code className={codeClass}>{children}</code>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
