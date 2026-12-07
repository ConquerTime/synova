import path from 'node:path';
import { pathToFileURL } from 'node:url';
import matter from 'gray-matter';
import type {
  ClozeToken,
  DocStatus,
  EdgeKind,
  HeadingSection,
  KbDocDetail,
  KbLayer,
  MermaidBlock,
  OralSegment,
  RawLinkRef,
  RouteLinkRef,
} from './types';

const VALID_LAYERS = new Set<KbLayer>(['sources', 'wiki', 'self', 'spaces']);
const VALID_STATUSES = new Set<DocStatus>(['inbox', 'digesting', 'evergreen', 'stale']);
const NON_DOC_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.pdf',
  '.mp4',
  '.mov',
  '.mp3',
  '.wav',
  '.zip',
  '.tar',
  '.gz',
  '.json',
  '.yml',
  '.yaml',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.py',
  '.sh',
  '.tsv',
  '.csv',
]);

export function toPosixPath(p: string): string {
  return p.split(path.sep).join('/');
}

export function normalizeDocId(relPathPosix: string): string {
  return relPathPosix.replace(/\.md$/i, '');
}

export function stripMarkdownFormatting(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target)
    .replace(/^>\s?/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractBoldAnchors(text: string): string[] {
  const withoutCode = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]+`/g, ' ');
  const anchors: string[] = [];
  const seen = new Set<string>();
  const regex = /\*\*([^*]+)\*\*/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(withoutCode)) !== null) {
    const clean = match[1].trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      anchors.push(clean);
    }
  }
  return anchors;
}

/**
 * Resolves a relative Markdown link target against the current file's POSIX path.
 * Returns null for external URLs, anchors, non-markdown asset files, or links escaping KB root.
 */
export function resolveRelativeDocId(fromRelPathPosix: string, rawTarget: string): {
  resolvedId: string | null;
  shouldTrack: boolean;
} {
  let clean = rawTarget.trim();
  if (!clean) return { resolvedId: null, shouldTrack: false };

  // Strip optional link title: foo.md "title"
  const spaceTitleMatch = clean.match(/^(\S+)\s+["'][\s\S]*["']$/);
  if (spaceTitleMatch) {
    clean = spaceTitleMatch[1];
  }
  if (clean.startsWith('<') && clean.endsWith('>')) {
    clean = clean.slice(1, -1).trim();
  }

  if (
    /^(https?:|mailto:|tel:|data:|file:|obsidian:|vscode:|cursor:)/i.test(clean) ||
    clean.startsWith('#')
  ) {
    return { resolvedId: null, shouldTrack: false };
  }

  const hashIdx = clean.indexOf('#');
  if (hashIdx !== -1) {
    clean = clean.slice(0, hashIdx);
  }
  if (!clean) return { resolvedId: null, shouldTrack: false };

  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Keep original if malformed URI sequence
  }

  const ext = path.posix.extname(clean).toLowerCase();
  if (ext && ext !== '.md') {
    if (NON_DOC_EXTENSIONS.has(ext)) {
      return { resolvedId: null, shouldTrack: false };
    }
  }

  const baseDir = path.posix.dirname(fromRelPathPosix);
  const joined = clean.startsWith('/')
    ? path.posix.normalize(clean.slice(1))
    : path.posix.normalize(path.posix.join(baseDir, clean));

  if (joined === '..' || joined.startsWith('../')) {
    return { resolvedId: null, shouldTrack: true };
  }

  return { resolvedId: normalizeDocId(joined), shouldTrack: true };
}

function stripCodeForLinkScan(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/~~~[\s\S]*?~~~/g, '\n')
    .replace(/`[^`\n]+`/g, ' ');
}

/** First standard Markdown link to a relative `.md` file inside one route item. */
function findFirstRouteLink(text: string): { label: string; rawTarget: string } | null {
  const withoutCode = text.replace(/`[^`\n]+`/g, ' ');
  const regex = /(?<!!)\[([^\]]+)\]\(([^)\n]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(withoutCode)) !== null) {
    const label = match[1].trim();
    let rawTarget = match[2].trim();

    // Strip an optional Markdown link title: foo.md "title"
    const titleMatch = rawTarget.match(/^(\S+)\s+["'][\s\S]*["']$/);
    if (titleMatch) rawTarget = titleMatch[1];
    if (rawTarget.startsWith('<') && rawTarget.endsWith('>')) {
      rawTarget = rawTarget.slice(1, -1).trim();
    }

    const hashIdx = rawTarget.indexOf('#');
    const pathPart = hashIdx === -1 ? rawTarget : rawTarget.slice(0, hashIdx);
    if (!pathPart) continue;
    if (/^(https?:|mailto:|tel:|data:|file:|obsidian:|vscode:|cursor:)/i.test(pathPart)) {
      continue;
    }

    let decoded = pathPart;
    try {
      decoded = decodeURIComponent(pathPart);
    } catch {
      // Keep the original target if it is not valid URI encoding.
    }
    if (!/\.md$/i.test(decoded)) continue;

    return { label: label || rawTarget, rawTarget };
  }
  return null;
}

/**
 * Parses the ordered members of a map's `## 阅读路线` section.
 *
 * Contract (ADR-0002):
 * - only top-level ordered-list items under that H2 count;
 * - each item contributes its first relative `.md` link;
 * - the section ends at the next H1/H2;
 * - duplicates keep the first occurrence, and the map never includes itself;
 * - broken/unresolved targets are still returned so the route can show a placeholder.
 */
export function extractRouteLinks(
  markdown: string,
  fromRelPathPosix: string
): RouteLinkRef[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const mapId = normalizeDocId(fromRelPathPosix);
  const links: RouteLinkRef[] = [];
  const seen = new Set<string>();

  let inRouteSection = false;
  let inFence = false;
  let itemLines: string[] | null = null;

  const flushItem = () => {
    if (!itemLines) return;
    const text = itemLines.join('\n');
    itemLines = null;

    const link = findFirstRouteLink(text);
    if (!link) return;

    const { resolvedId, shouldTrack } = resolveRelativeDocId(
      fromRelPathPosix,
      link.rawTarget
    );
    if (!shouldTrack || resolvedId === mapId) return;

    const key = resolvedId ?? `raw:${link.rawTarget}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ label: link.label, rawTarget: link.rawTarget, resolvedId });
  };

  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const heading = line.match(/^ {0,3}(#{1,2})\s+(.+)$/);
    if (heading) {
      flushItem();
      if (inRouteSection) break;
      const title = heading[2].replace(/\*\*/g, '').trim();
      if (heading[1].length === 2 && title === '阅读路线') {
        inRouteSection = true;
      }
      continue;
    }

    if (!inRouteSection) continue;

    const orderedItem = line.match(/^ {0,3}(\d+)\.\s+(.*)$/);
    if (orderedItem) {
      flushItem();
      itemLines = [orderedItem[2]];
      continue;
    }

    if (itemLines) {
      if (/^\s+\S/.test(line) || line.trim() === '') {
        itemLines.push(line);
      } else {
        flushItem();
      }
    }
  }

  flushItem();
  return links;
}

function extractHeadingSections(markdown: string): HeadingSection[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: HeadingSection[] = [];
  let inFence = false;
  let current: { level: 2 | 3; heading: string; lines: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const bodyMarkdown = current.lines.join('\n').trim();
    if (!bodyMarkdown) return;
    // Skip pure link-footer section from outline blind-recall noise if desired? Keep if substantive,
    // or keep all non-empty H2/H3 except exact "关联知识" footer.
    if (current.heading === '关联知识') return;
    sections.push({
      id: `sec-${sections.length + 1}`,
      level: current.level,
      heading: current.heading,
      bodyMarkdown,
      anchors: extractBoldAnchors(bodyMarkdown),
    });
  };

  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
    }
    if (!inFence) {
      const m = line.match(/^(#{2,3})\s+(.+)$/);
      if (m) {
        flush();
        const level = m[1].length as 2 | 3;
        const heading = m[2].replace(/\*\*/g, '').trim();
        current = { level, heading, lines: [] };
        continue;
      }
    }
    if (current) {
      current.lines.push(line);
    }
  }
  flush();

  return sections;
}

function extractMermaidBlocksWithContext(markdown: string): MermaidBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MermaidBlock[] = [];
  let nearestHeading = '架构图';
  let inMermaid = false;
  let inOtherFence = false;
  let buf: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!inMermaid && !inOtherFence) {
      const h = line.match(/^#{1,4}\s+(.+)$/);
      if (h) {
        nearestHeading = h[1].replace(/\*\*/g, '').trim();
      }
      if (/^```mermaid\b/i.test(trimmed)) {
        inMermaid = true;
        buf = [];
        continue;
      }
      if (/^```/.test(trimmed)) {
        inOtherFence = true;
        continue;
      }
    } else if (inMermaid) {
      if (/^```\s*$/.test(trimmed)) {
        const code = buf.join('\n').trim();
        if (code) {
          blocks.push({
            id: `mermaid-${blocks.length + 1}`,
            heading: nearestHeading,
            code,
          });
        }
        inMermaid = false;
        buf = [];
      } else {
        buf.push(line);
      }
    } else if (inOtherFence) {
      if (/^```/.test(trimmed)) {
        inOtherFence = false;
      }
    }
  }

  return blocks;
}

function buildClozeTokens(rawParagraph: string): ClozeToken[] {
  const plain = stripMarkdownFormatting(rawParagraph);
  const tokens: ClozeToken[] = [];
  const seen = new Set<string>();

  const numRegex =
    /(?:[≤≥<>~]?\d+(?:\.\d+)?(?:\s*[+×÷/-]\s*\d+(?:\.\d+)?)?\s*(?:%|ms|s|KB|MB|px|次|条|个|类|层|天|秒|分钟|小时|种|路|份|步|余名|余个|万|千)?)/g;
  let numMatch: RegExpExecArray | null;
  while ((numMatch = numRegex.exec(plain)) !== null) {
    const val = numMatch[0].trim();
    if (val.length >= 2 && !/^\d+$/.test(val) && !seen.has(val)) {
      seen.add(val);
      tokens.push({ text: val, kind: 'metric' });
    }
  }

  const anchors = extractBoldAnchors(rawParagraph);
  for (const anchor of anchors) {
    const clean = anchor.replace(/[：:，。]+$/, '').trim();
    if (/^第[一二三四五六七八九十]+[，、：:\s]/.test(clean)) continue;
    if (clean.length >= 2 && clean.length <= 28 && !seen.has(clean)) {
      seen.add(clean);
      tokens.push({
        text: clean,
        kind: /不|非|宁可|只|避免|降级|取舍|分离|幂等|锁|抛异常/.test(clean)
          ? 'tradeoff'
          : 'keyword',
      });
    }
  }

  return tokens;
}

function inferOralCueLabel(plain: string, index: number): string {
  const firstMatch = plain.match(/^(第[一二三四五六七八九十]+[，、：:\s]*[^，。；：:]{2,18})/);
  if (firstMatch) {
    return firstMatch[1].replace(/[，、：:\s]+$/, '').slice(0, 20);
  }
  if (index === 0) return '开场定位';
  if (/^这[四三两]块|^总结|^最后/.test(plain)) return '收尾总结';
  return `口述段 ${index + 1}`;
}

function extractOralSegments(markdown: string): OralSegment[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const rawQuoteBlocks: string[] = [];
  let buf: string[] = [];
  let inFence = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }
    if (!inFence && /^\s*>\s?/.test(line)) {
      buf.push(line.replace(/^\s*>\s?/, ''));
    } else if (buf.length > 0) {
      rawQuoteBlocks.push(buf.join('\n').trim());
      buf = [];
    }
  }
  if (buf.length > 0) {
    rawQuoteBlocks.push(buf.join('\n').trim());
  }

  const segments: OralSegment[] = [];
  for (const block of rawQuoteBlocks) {
    // Split multi-paragraph blockquotes into separate cue paragraphs
    const paragraphs = block
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    for (const para of paragraphs) {
      const plain = stripMarkdownFormatting(para);
      if (plain.length < 40) continue;
      // Skip metadata / disclaimer callouts unless they carry substantial oral script content
      if (/^(20\d{2}-\d{2}-\d{2}\s*校准|口径声明|本页属于|飞书原文)/.test(plain)) continue;

      const anchors = extractBoldAnchors(para);
      const clozeTokens = buildClozeTokens(para);
      if (anchors.length === 0 && clozeTokens.length === 0) continue;

      segments.push({
        id: `oral-${segments.length + 1}`,
        cueLabel: inferOralCueLabel(plain, segments.length),
        rawMarkdown: para,
        plainText: plain,
        anchors,
        clozeTokens,
      });
    }
  }

  return segments;
}

function extractH1Title(markdown: string): string | null {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence) {
      const m = line.match(/^#\s+(.+)$/);
      if (m) return m[1].replace(/\*\*/g, '').trim();
    }
  }
  return null;
}

function inferLayer(relPathPosix: string): KbLayer {
  const first = relPathPosix.split('/')[0];
  if (VALID_LAYERS.has(first as KbLayer)) return first as KbLayer;
  return 'wiki';
}

function inferDomain(relPathPosix: string, frontmatterDomain: unknown): string {
  if (typeof frontmatterDomain === 'string' && frontmatterDomain.trim()) {
    return frontmatterDomain.trim();
  }
  const parts = relPathPosix.split('/');
  if (parts.length >= 3) {
    const second = parts[1];
    return second === '_maps' ? 'maps' : second;
  }
  return 'general';
}

function inferStatus(layer: KbLayer, frontmatterStatus: unknown): DocStatus {
  if (typeof frontmatterStatus === 'string' && VALID_STATUSES.has(frontmatterStatus as DocStatus)) {
    return frontmatterStatus as DocStatus;
  }
  return layer === 'sources' || layer === 'spaces' ? 'digesting' : 'evergreen';
}

function parseStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((s) => s.trim());
}

export function parseMarkdownDoc(
  absPath: string,
  kbRoot: string,
  rawContent: string,
  mtimeMs: number
): KbDocDetail {
  const relPath = toPosixPath(path.relative(kbRoot, absPath));
  const id = normalizeDocId(relPath);
  const layer = inferLayer(relPath);

  let data: Record<string, unknown> = {};
  let bodyMarkdown = rawContent.replace(/\r\n/g, '\n');

  try {
    const parsed = matter(bodyMarkdown);
    data = (parsed.data ?? {}) as Record<string, unknown>;
    bodyMarkdown = parsed.content.replace(/^\n+/, '');
  } catch {
    // Graceful fallback if frontmatter YAML has syntax issues
  }

  const fileBaseName = path.posix.basename(id);
  const title =
    (typeof data.title === 'string' && data.title.trim()) ||
    extractH1Title(bodyMarkdown) ||
    fileBaseName;

  const domain = inferDomain(relPath, data.domain);
  const status = inferStatus(layer, data.status);
  const tags = parseStringArray(data.tags);

  const rawLinks: RawLinkRef[] = [];
  const fmLinkGroups: Array<{ field: string; kind: EdgeKind }> = [
    { field: 'sources', kind: 'source' },
    { field: 'prereqs', kind: 'prereq' },
    { field: 'related', kind: 'related' },
  ];

  for (const group of fmLinkGroups) {
    for (const rawTarget of parseStringArray(data[group.field])) {
      const { resolvedId, shouldTrack } = resolveRelativeDocId(relPath, rawTarget);
      if (shouldTrack) {
        rawLinks.push({ rawTarget, resolvedId, kind: group.kind });
      }
    }
  }

  const scanBody = stripCodeForLinkScan(bodyMarkdown);
  const mdLinkRegex = /(?<!!)\[([^\]]+)\]\(([^)\n]+)\)/g;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = mdLinkRegex.exec(scanBody)) !== null) {
    const label = linkMatch[1].trim();
    const rawTarget = linkMatch[2].trim();
    const { resolvedId, shouldTrack } = resolveRelativeDocId(relPath, rawTarget);
    if (shouldTrack) {
      rawLinks.push({ rawTarget, resolvedId, kind: 'mention', label });
    }
  }

  const wikiLinkRegex = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g;
  let wikiMatch: RegExpExecArray | null;
  while ((wikiMatch = wikiLinkRegex.exec(scanBody)) !== null) {
    const target = wikiMatch[1].trim();
    const alias = wikiMatch[2]?.trim();
    if (target) {
      rawLinks.push({
        rawTarget: `[[${target}]]`,
        resolvedId: null,
        wikiTarget: target,
        kind: 'mention',
        label: alias || target,
      });
    }
  }

  const sections = extractHeadingSections(bodyMarkdown);
  const mermaidBlocks = extractMermaidBlocksWithContext(bodyMarkdown);
  const oralSegments = extractOralSegments(bodyMarkdown);
  const routeLinks = extractRouteLinks(bodyMarkdown, relPath);

  const plainBody = stripMarkdownFormatting(bodyMarkdown);
  const excerpt = plainBody.slice(0, 180) + (plainBody.length > 180 ? '…' : '');
  const wordCount = plainBody.replace(/\s+/g, '').length;

  return {
    id,
    relPath,
    fileUri: pathToFileURL(absPath).href,
    title,
    kind: 'md',
    layer,
    domain,
    status,
    tags,
    excerpt,
    mtimeMs,
    mtimeIso: new Date(mtimeMs).toISOString(),
    wordCount,
    sectionCount: sections.length,
    mermaidCount: mermaidBlocks.length,
    oralSegmentCount: oralSegments.length,
    outboundCount: 0,
    backlinkCount: 0,
    outboundIds: [],
    bodyMarkdown,
    frontmatter: data,
    sections,
    mermaidBlocks,
    oralSegments,
    rawLinks,
    routeLinks,
  };
}

/** Hard cap for indexed/previewed HTML raw materials. */
export const MAX_HTML_BYTES = 5 * 1024 * 1024;

const HTML_ENTITY_MAP: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    const lower = body.toLowerCase();
    if (lower.startsWith('#x')) {
      const codePoint = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match;
    }
    if (lower.startsWith('#')) {
      const codePoint = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match;
    }
    return HTML_ENTITY_MAP[lower] ?? match;
  });
}

function stripHtmlToText(rawHtml: string): string {
  const bodyMatch = rawHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : rawHtml;
  return decodeHtmlEntities(
    body
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<template\b[\s\S]*?<\/template>/gi, ' ')
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHtmlTitle(rawHtml: string): string | null {
  const match = rawHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return null;
  const title = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  return title || null;
}

export function parseHtmlDoc(
  absPath: string,
  kbRoot: string,
  rawContent: string,
  mtimeMs: number
): KbDocDetail {
  const relPath = toPosixPath(path.relative(kbRoot, absPath));
  const id = relPath;
  const layer = inferLayer(relPath);
  const plainBody = stripHtmlToText(rawContent);
  const fileBaseName = path.posix.basename(relPath).replace(/\.html?$/i, '');
  const title = extractHtmlTitle(rawContent) || fileBaseName;
  const domain = inferDomain(relPath, undefined);
  const excerpt = plainBody.slice(0, 180) + (plainBody.length > 180 ? '…' : '');
  const wordCount = plainBody.replace(/\s+/g, '').length;

  return {
    id,
    relPath,
    fileUri: pathToFileURL(absPath).href,
    title,
    kind: 'html',
    layer,
    domain,
    status: 'evergreen',
    tags: [],
    excerpt,
    mtimeMs,
    mtimeIso: new Date(mtimeMs).toISOString(),
    wordCount,
    sectionCount: 0,
    mermaidCount: 0,
    oralSegmentCount: 0,
    outboundCount: 0,
    backlinkCount: 0,
    outboundIds: [],
    bodyMarkdown: plainBody,
    frontmatter: {},
    sections: [],
    mermaidBlocks: [],
    oralSegments: [],
    rawLinks: [],
    routeLinks: [],
  };
}
