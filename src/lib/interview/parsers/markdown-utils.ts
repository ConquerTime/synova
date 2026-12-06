import matter from 'gray-matter';

export interface HeadingSection {
  level: number;
  heading: string;
  rawHeading: string;
  body: string;
  startLine: number;
}

export interface ParsedTable {
  headers: string[];
  rows: Array<Record<string, string>>;
}

/**
 * Strips leading YAML frontmatter from second-brain Markdown files while preserving body content.
 */
export function stripFrontmatter(raw: string): {
  content: string;
  data: Record<string, unknown>;
} {
  try {
    const parsed = matter(raw);
    return {
      content: parsed.content.replace(/^\r?\n+/, ''),
      data: (parsed.data as Record<string, unknown>) ?? {},
    };
  } catch {
    return { content: raw, data: {} };
  }
}

/**
 * Converts a relative POSIX markdown path (e.g. "self/projects/index.md") into a second-brain docId.
 */
export function relPathToDocId(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/\.md$/i, '');
}

/**
 * Normalizes Feishu/Lark-exported markdown quirks without mutating source files:
 * - Decodes &#x20; inline space entities
 * - Normalizes code fence language tags with spaces (e.g. ```Plain Text -> ```text)
 * - Unescapes harmless Feishu escapes inside fenced blocks where needed
 */
export function normalizeFeishuMarkdown(raw: string): string {
  const normalizedLineEndings = raw.replace(/\r\n/g, '\n');
  const lines = normalizedLineEndings.split('\n');
  let inFence = false;
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/&#x20;/g, ' ');
    const fenceMatch = line.match(/^(\s*)```(.*)$/);
    if (fenceMatch) {
      const indent = fenceMatch[1];
      const info = fenceMatch[2].trim();
      if (!inFence) {
        inFence = true;
        let lang = info;
        if (/^plain\s*text$/i.test(info)) {
          lang = 'text';
        } else if (/^python$/i.test(info)) {
          lang = 'python';
        } else if (/^typescript$/i.test(info)) {
          lang = 'ts';
        } else if (/^javascript$/i.test(info)) {
          lang = 'js';
        } else if (info.includes(' ')) {
          lang = info.split(/\s+/)[0].toLowerCase();
        }
        line = `${indent}\`\`\`${lang}`;
      } else {
        inFence = false;
        line = `${indent}\`\`\``;
      }
      out.push(line);
      continue;
    }

    if (inFence) {
      // Feishu frequently escapes brackets and underscores inside plain-text blocks
      line = line.replace(/\\([_[\]*])/g, '$1');
    }
    out.push(line);
  }

  return out.join('\n');
}

/**
 * Splits markdown content by a specific heading level (e.g., 2 for `## `, 3 for `### `),
 * ignoring `#` lines inside fenced code blocks.
 */
export function splitByHeading(md: string, level: 2 | 3 | 4): HeadingSection[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const prefix = '#'.repeat(level) + ' ';
  const sections: HeadingSection[] = [];
  let inFence = false;
  let current: { heading: string; rawHeading: string; startLine: number; lines: string[] } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }

    if (!inFence && line.startsWith(prefix) && !line.startsWith('#'.repeat(level + 1))) {
      if (current) {
        sections.push({
          level,
          heading: current.heading,
          rawHeading: current.rawHeading,
          body: current.lines.join('\n').trim(),
          startLine: current.startLine,
        });
      }
      const rawHeading = line.slice(prefix.length).trim();
      current = {
        heading: rawHeading.replace(/\*\*/g, '').trim(),
        rawHeading,
        startLine: i + 1,
        lines: [],
      };
      continue;
    }

    if (current) {
      current.lines.push(line);
    }
  }

  if (current) {
    sections.push({
      level,
      heading: current.heading,
      rawHeading: current.rawHeading,
      body: current.lines.join('\n').trim(),
      startLine: current.startLine,
    });
  }

  return sections;
}

/**
 * Splits a markdown table row while preserving escaped pipes `\|`.
 */
function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.startsWith('|') ? trimmed.slice(1) : trimmed;
  const cleaned = inner.endsWith('|') ? inner.slice(0, -1) : inner;

  const cells: string[] = [];
  let buf = '';
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '\\' && cleaned[i + 1] === '|') {
      buf += '|';
      i++;
      continue;
    }
    if (ch === '|') {
      cells.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  cells.push(buf.trim());
  return cells;
}

/**
 * Extracts all GFM pipe tables from a markdown section.
 */
export function parseMarkdownTables(sectionMd: string): ParsedTable[] {
  const lines = sectionMd.replace(/\r\n/g, '\n').split('\n');
  const tables: ParsedTable[] = [];
  let inFence = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      i++;
      continue;
    }
    if (
      !inFence &&
      line.trim().startsWith('|') &&
      i + 1 < lines.length &&
      /^\s*\|[\s:|-]+\|?\s*$/.test(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const rows: Array<Record<string, string>> = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const vals = splitTableRow(lines[i]);
        const row: Record<string, string> = {};
        headers.forEach((h, idx) => {
          row[h] = vals[idx] ?? '';
        });
        rows.push(row);
        i++;
      }
      tables.push({ headers, rows });
      continue;
    }
    i++;
  }

  return tables;
}

/**
 * Extracts all fenced mermaid diagram blocks from markdown text.
 */
export function extractMermaidBlocks(md: string): string[] {
  const blocks: string[] = [];
  const regex = /```mermaid\s*\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(md)) !== null) {
    const code = match[1].trim();
    if (code) blocks.push(code);
  }
  return blocks;
}

/**
 * Strips blockquote prefix `> ` from multi-line quote blocks.
 */
export function extractBlockquotes(md: string): string[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let buf: string[] = [];

  for (const line of lines) {
    if (/^\s*>\s?/.test(line)) {
      buf.push(line.replace(/^\s*>\s?/, ''));
    } else {
      if (buf.length > 0) {
        blocks.push(buf.join('\n').trim());
        buf = [];
      }
    }
  }
  if (buf.length > 0) {
    blocks.push(buf.join('\n').trim());
  }
  return blocks.filter(Boolean);
}

/**
 * Extracts **bold** anchor terms from a paragraph in order of appearance (deduped).
 */
export function extractBoldAnchors(text: string): string[] {
  const anchors: string[] = [];
  const seen = new Set<string>();
  const regex = /\*\*([^*]+)\*\*/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const clean = m[1].trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      anchors.push(clean);
    }
  }
  return anchors;
}

/**
 * Converts markdown string to readable plain text for length estimation & search.
 */
export function stripMarkdownFormatting(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}
