import { resolveClientRelativeDocId } from './markdown-link';

export interface SplitMermaidResult {
  /** Markdown up to (and excluding) any trailing unclosed ```mermaid fence. */
  closedMarkdown: string;
  /** Accumulated source lines of a trailing unclosed ```mermaid fence, or null. */
  pendingMermaid: string | null;
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/;

/**
 * Splits a trailing unclosed ```mermaid (or ~~~mermaid) fence out of streaming
 * Markdown so ReactMarkdown never hands incomplete Mermaid syntax to mermaid.js.
 * Closed mermaid fences, non-mermaid fences, and nested fences inside longer
 * outer fences are left untouched.
 */
export function splitUnclosedMermaidFence(markdown: string): SplitMermaidResult {
  if (!markdown) {
    return { closedMarkdown: markdown, pendingMermaid: null };
  }

  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  let activeFence: {
    char: '`' | '~';
    length: number;
    isMermaid: boolean;
    startLine: number;
  } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (!activeFence) {
      const openMatch = line.match(FENCE_OPEN_RE);
      if (!openMatch) continue;
      const marker = openMatch[1];
      const info = openMatch[2].trim();
      // Backtick fences cannot contain backticks in the info string per CommonMark
      if (marker[0] === '`' && info.includes('`')) continue;
      const lang = info.split(/\s+/)[0]?.toLowerCase() ?? '';
      activeFence = {
        char: marker[0] as '`' | '~',
        length: marker.length,
        isMermaid: lang === 'mermaid',
        startLine: i,
      };
      continue;
    }

    const closePattern = new RegExp(
      `^ {0,3}${activeFence.char}{${activeFence.length},}[ \\t]*$`
    );
    if (closePattern.test(line)) {
      activeFence = null;
    }
  }

  if (!activeFence || !activeFence.isMermaid) {
    return { closedMarkdown: markdown, pendingMermaid: null };
  }

  const closedMarkdown = lines
    .slice(0, activeFence.startLine)
    .join('\n')
    .trimEnd();
  const pendingMermaid = lines.slice(activeFence.startLine + 1).join('\n');

  return { closedMarkdown, pendingMermaid };
}

export type ChatLinkTarget =
  | { kind: 'external'; href: string }
  | { kind: 'hash'; href: string }
  | { kind: 'kb'; docId: string }
  | { kind: 'unresolved' };

/**
 * Classifies links inside AI chat bubbles and quiz cards.
 * - External URLs open in a new tab.
 * - Valid KB docs (either relative to currentRelPath or KB-root-relative) navigate in-app.
 * - Unresolved/hallucinated relative paths degrade quietly to plain text.
 */
export function classifyChatLink(
  currentRelPath: string,
  rawHref: string,
  existingDocIds: ReadonlySet<string>
): ChatLinkTarget {
  const clean = rawHref.trim();
  if (!clean) return { kind: 'unresolved' };

  if (/^(https?:|mailto:|tel:)/i.test(clean)) {
    return { kind: 'external', href: clean };
  }
  if (clean.startsWith('#')) {
    return { kind: 'hash', href: clean };
  }

  const relativeId = resolveClientRelativeDocId(currentRelPath, clean);
  if (relativeId && existingDocIds.has(relativeId)) {
    return { kind: 'kb', docId: relativeId };
  }

  // AI responses often emit KB-root-relative paths (e.g. `self/projects/demo`)
  // without leading `/` or `../`.
  const rootRelativeId = resolveClientRelativeDocId('', clean);
  if (rootRelativeId && existingDocIds.has(rootRelativeId)) {
    return { kind: 'kb', docId: rootRelativeId };
  }

  return { kind: 'unresolved' };
}
