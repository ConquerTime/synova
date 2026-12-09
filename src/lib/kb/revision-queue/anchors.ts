import type { RevisionAnchor } from './types';

export interface AnchorHeading {
  id: string;
  text: string;
}

export interface AnchorResolution {
  mode: 'document' | 'section' | 'selection';
  headingId?: string;
  headingText?: string;
  drifted: boolean;
  reason?: 'quote-missed' | 'heading-missed';
}

/** Markdown doc ids drop only the `.md` suffix; HTML keeps its extension. */
export function docIdForRevision(relPath: string): string {
  return relPath.replace(/\.md$/i, '');
}

export function isRevisionDocMissing(
  relPath: string,
  existingDocIds: Iterable<string>
): boolean {
  const target = docIdForRevision(relPath);
  for (const id of existingDocIds) {
    if (id === target) return false;
  }
  return true;
}

/** Whitespace/NFKC-insensitive text used for anchor drift matching only. */
export function normalizeAnchorMatchText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function findHeading(
  headings: AnchorHeading[],
  anchor: RevisionAnchor
): AnchorHeading | null {
  if (anchor.headingId) {
    const byId = headings.find((heading) => heading.id === anchor.headingId);
    if (byId) return byId;
  }
  if (anchor.heading) {
    const target = normalizeAnchorMatchText(anchor.heading);
    const byText = headings.find((heading) => normalizeAnchorMatchText(heading.text) === target);
    if (byText) return byText;
  }
  return null;
}

/**
 * Decides where a revision anchor should land without touching the DOM.
 *
 * - selection: exact quote in the rendered text wins; otherwise degrade to the
 *   nearest H2, then to the document top, and mark `drifted`.
 * - section: H2 id/text must still exist; otherwise fall back to the top.
 * - document: always the top.
 */
export function resolveAnchorLocation(
  anchor: RevisionAnchor,
  headings: AnchorHeading[],
  plainText: string
): AnchorResolution {
  if (!anchor || anchor.kind === 'document') {
    return { mode: 'document', drifted: false };
  }
  const heading = findHeading(headings, anchor);

  if (anchor.kind === 'section') {
    if (heading) {
      return {
        mode: 'section',
        headingId: heading.id,
        headingText: heading.text,
        drifted: false,
      };
    }
    return { mode: 'document', drifted: true, reason: 'heading-missed' };
  }

  const quote = anchor.quote ?? '';
  const normalizedQuote = normalizeAnchorMatchText(quote);
  const normalizedText = normalizeAnchorMatchText(plainText);
  if (normalizedQuote && normalizedText.includes(normalizedQuote)) {
    return {
      mode: 'selection',
      ...(heading ? { headingId: heading.id, headingText: heading.text } : {}),
      drifted: false,
    };
  }
  if (heading) {
    return {
      mode: 'section',
      headingId: heading.id,
      headingText: heading.text,
      drifted: true,
      reason: 'quote-missed',
    };
  }
  return { mode: 'document', drifted: true, reason: 'quote-missed' };
}

/** Short client-side anchor label for capture previews. */
export function describeAnchor(anchor: RevisionAnchor): string {
  if (!anchor || anchor.kind === 'document') return '整篇文档';
  if (anchor.kind === 'section') {
    return `小节「${anchor.heading ?? ''}」${anchor.headingId ? `（#${anchor.headingId}）` : ''}`;
  }
  const quote =
    anchor.quote && anchor.quote.length > 80 ? `${anchor.quote.slice(0, 80)}…` : anchor.quote ?? '';
  return `正文选区摘录「${quote}」${anchor.heading ? `（最近小节「${anchor.heading}」）` : ''}${
    anchor.headingId ? `（#${anchor.headingId}）` : ''
  }`;
}

/** Collapses whitespace and optionally drops inline capture-control labels. */
export function normalizeSelectionQuote(
  quote: string,
  stripCaptureControl = false
): string {
  const raw = stripCaptureControl ? quote.split('记录修订项').join(' ') : quote;
  return raw.replace(/\s+/g, ' ').trim();
}

/** Builds a selection anchor with the context that prompt/CLI surfaces rely on. */
export function buildSelectionAnchor(input: {
  quote: string;
  heading?: string;
  headingId?: string;
  plainText: string;
  radius?: number;
}): RevisionAnchor {
  const quote = input.quote.trim();
  const { contextBefore, contextAfter } = extractSelectionContext(
    input.plainText,
    quote,
    input.radius
  );
  return {
    kind: 'selection',
    quote,
    ...(input.heading ? { heading: input.heading } : {}),
    ...(input.headingId ? { headingId: input.headingId } : {}),
    ...(contextBefore ? { contextBefore } : {}),
    ...(contextAfter ? { contextAfter } : {}),
  };
}

/** Captures a little context around a selected quote for the handoff prompt. */
export function extractSelectionContext(
  fullText: string,
  quote: string,
  radius = 60
): { contextBefore: string; contextAfter: string } {
  const raw = fullText.indexOf(quote);
  if (raw < 0) {
    const normalized = normalizeAnchorMatchText(fullText);
    const target = normalizeAnchorMatchText(quote);
    const idx = target ? normalized.indexOf(target) : -1;
    if (idx < 0) return { contextBefore: '', contextAfter: '' };
    return {
      contextBefore: normalized.slice(Math.max(0, idx - radius), idx).trim(),
      contextAfter: normalized.slice(idx + target.length, idx + target.length + radius).trim(),
    };
  }
  return {
    contextBefore: fullText.slice(Math.max(0, raw - radius), raw).trim(),
    contextAfter: fullText.slice(raw + quote.length, raw + quote.length + radius).trim(),
  };
}