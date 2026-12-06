import { createHash } from 'node:crypto';
import matter from 'gray-matter';
import {
  extractBlockquotes,
  extractBoldAnchors,
  stripFrontmatter,
} from '@/lib/interview/parsers/markdown-utils';
import { stripMarkdownFormatting } from '@/lib/kb/parser';
import type {
  ArticleAsset,
  AssetClaimEntry,
  BrokenAssetRefEntry,
  PacketStoryboard,
  SceneAssetDrift,
  StudioSceneSpec,
  StudioSceneVisualSpec,
  StudioVisualStep,
} from './types';

const DEFAULT_ARTICLE_FILE = '01-article.md';

export interface ParsePacketStoryboardOptions {
  articleMarkdown?: string;
  videoScriptMarkdown?: string;
  recordedAssetHashes?: Record<string, string>;
  confirmedAssetHashes?: Record<string, string>;
  targetTotalSecFallback?: number;
}

export function sha256Hex(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export function slugifyHeadingAnchor(rawHeading: string): string {
  const plain = rawHeading
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
    .toLowerCase();

  return plain
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function normalizeAnchorLoose(anchor: string): string {
  return slugifyHeadingAnchor(anchor).replace(/-+/g, '-');
}

export function normalizeArticleAssetRef(rawRef: string): string {
  let clean = rawRef.trim();
  if (!clean) return '';
  if (clean.startsWith('./')) {
    clean = clean.slice(2);
  }
  const hashIdx = clean.indexOf('#');
  if (hashIdx === -1) {
    return `${DEFAULT_ARTICLE_FILE}#${clean}`;
  }
  const filePart = clean.slice(0, hashIdx).trim();
  const frag = clean.slice(hashIdx + 1).trim();
  if (!frag) return '';
  if (!filePart || filePart === DEFAULT_ARTICLE_FILE) {
    return `${DEFAULT_ARTICLE_FILE}#${frag}`;
  }
  return `${filePart}#${frag}`;
}

function parseHtmlAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrText)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = val.trim();
  }
  return attrs;
}

function findFrontmatterBodyStartIndex(lines: string[]): number {
  if (lines.length === 0 || lines[0].trim() !== '---') return 0;
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === '---' || trimmed === '...') {
      return i + 1;
    }
  }
  return 0;
}

function stripOuterQuotes(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function isNullishYamlValue(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return lower === '' || lower === 'null' || lower === '~';
}

function splitOutsideQuotesAndBrackets(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let quote: '"' | "'" | null = null;
  let bracketDepth = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === '\\' && i + 1 < input.length) {
        buf += ch + input[i + 1];
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      buf += ch;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === '[' || ch === '{') {
      bracketDepth++;
      buf += ch;
      continue;
    }
    if (ch === ']' || ch === '}') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      buf += ch;
      continue;
    }

    if (ch === delimiter && bracketDepth === 0) {
      parts.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }

  if (buf.trim() || parts.length > 0) {
    parts.push(buf.trim());
  }
  return parts;
}

function parseStepTargetValue(rawTarget: string): string | string[] {
  const trimmed = rawTarget.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(Boolean);
      }
    } catch {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return [];
      return splitOutsideQuotesAndBrackets(inner, ',')
        .map((item) => stripOuterQuotes(item))
        .filter(Boolean);
    }
  }
  return stripOuterQuotes(trimmed);
}

export function parseTimeOffsetSeconds(at: string): number | null {
  const clean = at.trim().toLowerCase();
  if (!clean) return null;

  const mmss = clean.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
  if (mmss) {
    return Number(mmss[1]) * 60 + Number(mmss[2]);
  }

  const minSec = clean.match(/^(?:(\d+(?:\.\d+)?)m)?\s*(\d+(?:\.\d+)?)s?$/);
  if (minSec && (minSec[1] !== undefined || minSec[2] !== undefined)) {
    const mins = minSec[1] ? Number(minSec[1]) : 0;
    const secs = minSec[2] ? Number(minSec[2]) : 0;
    if (Number.isFinite(mins) && Number.isFinite(secs)) {
      return mins * 60 + secs;
    }
  }

  return null;
}

function parsePipeStepExpression(expr: string): StudioVisualStep | null {
  const raw = expr.trim().replace(/^-\s*/, '').trim();
  if (!raw) return null;

  const segments = splitOutsideQuotesAndBrackets(raw, '|');
  const fields: Record<string, string> = {};
  for (const seg of segments) {
    const colonIdx = seg.indexOf(':');
    if (colonIdx === -1) continue;
    const key = seg.slice(0, colonIdx).trim().toLowerCase();
    const val = seg.slice(colonIdx + 1).trim();
    fields[key] = val;
  }

  if (!fields.at && !fields.action && !fields.target) {
    return null;
  }

  const at = stripOuterQuotes(fields.at ?? '0s');
  const action = stripOuterQuotes(fields.action ?? 'step');
  const target = fields.target !== undefined ? parseStepTargetValue(fields.target) : '';

  return {
    at,
    atSec: parseTimeOffsetSeconds(at),
    action,
    target,
    raw,
  };
}

function parseStandardYamlVisualFallback(rawYaml: string): {
  layout?: string | null;
  sourceAsset?: string | null;
  codeHighlight?: string | null;
  audioSfx?: string | null;
  steps?: StudioVisualStep[];
} {
  try {
    const parsed = matter(`---\n${rawYaml}\n---\n`).data as Record<string, unknown>;
    const toNullableStr = (val: unknown): string | null | undefined => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const str = String(val).trim();
      return str && !isNullishYamlValue(str) ? str : null;
    };

    const steps: StudioVisualStep[] = [];
    if (Array.isArray(parsed.steps)) {
      for (const item of parsed.steps) {
        if (typeof item === 'string') {
          const pipeStep = parsePipeStepExpression(item);
          if (pipeStep) steps.push(pipeStep);
        } else if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const at = obj.at !== undefined ? String(obj.at).trim() : '0s';
          const action = obj.action !== undefined ? String(obj.action).trim() : 'step';
          const target = Array.isArray(obj.target)
            ? obj.target.map((v) => String(v).trim()).filter(Boolean)
            : obj.target !== undefined && obj.target !== null
              ? String(obj.target).trim()
              : '';
          steps.push({
            at,
            atSec: parseTimeOffsetSeconds(at),
            action,
            target,
            raw: JSON.stringify(obj),
          });
        }
      }
    }

    return {
      layout: toNullableStr(parsed.layout),
      sourceAsset: toNullableStr(parsed.source_asset),
      codeHighlight: toNullableStr(parsed.code_highlight),
      audioSfx: toNullableStr(parsed.audio_sfx),
      steps,
    };
  } catch {
    return {};
  }
}

export function parseVisualYaml(rawYaml: string): StudioSceneVisualSpec {
  const normalized = rawYaml.replace(/\r\n/g, '\n').trim();
  const emptySpec: StudioSceneVisualSpec = {
    layout: null,
    sourceAsset: null,
    steps: [],
    codeHighlight: null,
    audioSfx: null,
    rawYaml: normalized,
  };
  if (!normalized) return emptySpec;

  const lines = normalized.split('\n');
  let layout: string | null = null;
  let sourceAsset: string | null = null;
  let codeHighlight: string | null = null;
  let audioSfx: string | null = null;
  const steps: StudioVisualStep[] = [];
  const standardStepLines: string[] = [];
  let inSteps = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const topMatch = line.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
    if (topMatch) {
      const key = topMatch[1].toLowerCase();
      const val = topMatch[2].trim();
      inSteps = key === 'steps';

      if (key === 'layout') {
        layout = isNullishYamlValue(val) ? null : stripOuterQuotes(val);
      } else if (key === 'source_asset') {
        sourceAsset = isNullishYamlValue(val) ? null : normalizeArticleAssetRef(stripOuterQuotes(val));
      } else if (key === 'code_highlight') {
        codeHighlight = isNullishYamlValue(val) ? null : stripOuterQuotes(val);
      } else if (key === 'audio_sfx') {
        audioSfx = isNullishYamlValue(val) ? null : stripOuterQuotes(val);
      }
      continue;
    }

    if (inSteps) {
      if (trimmed.startsWith('-') && trimmed.includes('|')) {
        const parsedStep = parsePipeStepExpression(trimmed);
        if (parsedStep) {
          steps.push(parsedStep);
          continue;
        }
      }
      standardStepLines.push(line);
    }
  }

  if (standardStepLines.length > 0) {
    const fallback = parseStandardYamlVisualFallback(`steps:\n${standardStepLines.join('\n')}`);
    if (fallback.steps && fallback.steps.length > 0 && steps.length === 0) {
      steps.push(...fallback.steps);
    }
  } else if (!layout && !sourceAsset && steps.length === 0) {
    const fallback = parseStandardYamlVisualFallback(normalized);
    return {
      layout: fallback.layout ?? null,
      sourceAsset: fallback.sourceAsset ? normalizeArticleAssetRef(fallback.sourceAsset) : null,
      steps: fallback.steps ?? [],
      codeHighlight: fallback.codeHighlight ?? null,
      audioSfx: fallback.audioSfx ?? null,
      rawYaml: normalized,
    };
  }

  return {
    layout,
    sourceAsset,
    steps,
    codeHighlight,
    audioSfx,
    rawYaml: normalized,
  };
}

/**
 * Estimates spoken duration in seconds for mixed CJK + English narration text.
 * Uses 4.2 CJK chars/sec (~252 CPM) and 2.5 English words/sec (~150 WPM).
 */
export function estimateNarrationSeconds(text: string): number {
  const plain = stripMarkdownFormatting(text).trim();
  if (!plain) return 0;

  const cjkMatches = plain.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) ?? [];
  const withoutCjk = plain.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ');
  const enWords = withoutCjk.match(/[A-Za-z0-9]+(?:[-'.][A-Za-z0-9]+)*/g) ?? [];

  const rawSeconds = cjkMatches.length / 4.2 + enWords.length / 2.5;
  if (rawSeconds <= 0) return 0;
  return Math.max(1, Math.round(rawSeconds));
}

function collectExplicitArticleAssetIds(lines: string[], startIndex: number): Set<string> {
  const explicitIds = new Set<string>();
  let fence: { char: '`' | '~'; len: number } | null = null;

  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const char = marker[0] as '`' | '~';
      if (!fence) {
        fence = { char, len: marker.length };
        continue;
      }
      if (char === fence.char && marker.length >= fence.len && !fenceMatch[2].trim()) {
        fence = null;
        continue;
      }
    }
    if (fence) continue;

    const commentMatch = line.match(/<!--\s*studio:asset\b([^>]*)-->/i);
    if (commentMatch) {
      const attrs = parseHtmlAttributes(commentMatch[1]);
      if (attrs.id) {
        const cleanId = attrs.id.replace(/^01-article\.md#/i, '').replace(/^#/, '').trim();
        if (cleanId) explicitIds.add(cleanId);
      }
    }
  }
  return explicitIds;
}

export function parseArticleAssets(rawArticleMarkdown: string): ArticleAsset[] {
  if (!rawArticleMarkdown.trim()) return [];

  const lines = rawArticleMarkdown.replace(/\r\n/g, '\n').split('\n');
  const startIndex = findFrontmatterBodyStartIndex(lines);
  const reservedExplicitIds = collectExplicitArticleAssetIds(lines, startIndex);
  const usedLocalIds = new Set<string>();
  const slugCounts = new Map<string, number>();

  interface OpenSection {
    level: 2 | 3;
    localId: string;
    assetId: string;
    title: string;
    lineStart: number;
    lastContentLine: number;
    lines: string[];
  }

  const assets: ArticleAsset[] = [];
  let openH2: OpenSection | null = null;
  let openH3: OpenSection | null = null;
  let pendingAssetMeta: { id?: string; title?: string } | null = null;

  let fence: {
    char: '`' | '~';
    len: number;
    kind: 'code' | 'mermaid';
    language?: string;
    lineStart: number;
    lines: string[];
    meta: { id?: string; title?: string } | null;
    headingAnchor?: string;
    headingTitle?: string;
  } | null = null;

  let mermaidCounter = 0;
  let codeCounter = 0;

  const finalizeSection = (sec: OpenSection | null) => {
    if (!sec) return;
    const content = sec.lines.join('\n').trim();
    assets.push({
      kind: 'section',
      assetId: sec.assetId,
      localId: sec.localId,
      title: sec.title,
      level: sec.level,
      headingAnchor: sec.localId,
      content,
      lineStart: sec.lineStart,
      lineEnd: Math.max(sec.lineStart, sec.lastContentLine),
      hash: sha256Hex(content),
    });
  };

  const nextAutoId = (prefix: 'mermaid' | 'code'): string => {
    if (prefix === 'mermaid') {
      do {
        mermaidCounter++;
      } while (
        usedLocalIds.has(`mermaid-${mermaidCounter}`) ||
        reservedExplicitIds.has(`mermaid-${mermaidCounter}`)
      );
      const id = `mermaid-${mermaidCounter}`;
      usedLocalIds.add(id);
      return id;
    }
    do {
      codeCounter++;
    } while (
      usedLocalIds.has(`code-${codeCounter}`) ||
      reservedExplicitIds.has(`code-${codeCounter}`)
    );
    const id = `code-${codeCounter}`;
    usedLocalIds.add(id);
    return id;
  };

  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    if (fence) {
      if (openH2) {
        openH2.lines.push(line);
        openH2.lastContentLine = lineNo;
      }
      if (openH3) {
        openH3.lines.push(line);
        openH3.lastContentLine = lineNo;
      }

      const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (closeMatch) {
        const marker = closeMatch[1];
        if (marker[0] === fence.char && marker.length >= fence.len) {
          const content = fence.lines.join('\n').replace(/\r\n/g, '\n').trim();
          let localId = fence.meta?.id
            ? fence.meta.id.replace(/^01-article\.md#/i, '').replace(/^#/, '').trim()
            : '';

          if (!localId || usedLocalIds.has(localId)) {
            localId = nextAutoId(fence.kind);
          } else {
            usedLocalIds.add(localId);
          }

          const fallbackTitle = fence.headingTitle
            ? `${fence.headingTitle} · ${fence.kind === 'mermaid' ? 'Mermaid' : fence.language || 'code'}`
            : localId;

          assets.push({
            kind: fence.kind,
            assetId: `${DEFAULT_ARTICLE_FILE}#${localId}`,
            localId,
            title: fence.meta?.title?.trim() || fallbackTitle,
            language: fence.kind === 'mermaid' ? 'mermaid' : fence.language,
            headingAnchor: fence.headingAnchor,
            content,
            lineStart: fence.lineStart,
            lineEnd: lineNo,
            hash: sha256Hex(content),
          });
          fence = null;
          continue;
        }
      }

      fence.lines.push(line);
      continue;
    }

    const fenceOpenMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fenceOpenMatch) {
      if (openH2) {
        openH2.lines.push(line);
        openH2.lastContentLine = lineNo;
      }
      if (openH3) {
        openH3.lines.push(line);
        openH3.lastContentLine = lineNo;
      }

      const marker = fenceOpenMatch[1];
      const info = fenceOpenMatch[2].trim();
      const isMermaid = /^mermaid(?:\s|$)/i.test(info);
      const lang = info ? info.split(/\s+/)[0].toLowerCase() : undefined;
      const enclosing = openH3 ?? openH2;

      fence = {
        char: marker[0] as '`' | '~',
        len: marker.length,
        kind: isMermaid ? 'mermaid' : 'code',
        language: isMermaid ? 'mermaid' : lang,
        lineStart: lineNo,
        lines: [],
        meta: pendingAssetMeta,
        headingAnchor: enclosing?.localId,
        headingTitle: enclosing?.title,
      };
      pendingAssetMeta = null;
      continue;
    }

    const assetCommentMatch = line.match(/<!--\s*studio:asset\b([^>]*)-->/i);
    if (assetCommentMatch) {
      const attrs = parseHtmlAttributes(assetCommentMatch[1]);
      pendingAssetMeta = {
        id: attrs.id,
        title: attrs.title,
      };
      if (openH2) openH2.lines.push(line);
      if (openH3) openH3.lines.push(line);
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      pendingAssetMeta = null;
      const level = headingMatch[1].length;
      const rawTitle = headingMatch[2].replace(/\*\*/g, '').trim();

      if (level === 1) {
        finalizeSection(openH3);
        openH3 = null;
        finalizeSection(openH2);
        openH2 = null;
        continue;
      }

      if (level === 2) {
        finalizeSection(openH3);
        openH3 = null;
        finalizeSection(openH2);
        openH2 = null;
      } else if (level === 3) {
        finalizeSection(openH3);
        openH3 = null;
        if (openH2) {
          openH2.lines.push(line);
          openH2.lastContentLine = lineNo;
        }
      }

      let baseSlug = slugifyHeadingAnchor(rawTitle);
      if (!baseSlug) baseSlug = `section-${lineNo}`;
      const seenCount = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, seenCount + 1);
      const localId = seenCount === 0 ? baseSlug : `${baseSlug}-${seenCount}`;
      usedLocalIds.add(localId);

      const newSec: OpenSection = {
        level: level as 2 | 3,
        localId,
        assetId: `${DEFAULT_ARTICLE_FILE}#${localId}`,
        title: rawTitle,
        lineStart: lineNo,
        lastContentLine: lineNo,
        lines: [line],
      };
      if (level === 2) {
        openH2 = newSec;
      } else {
        openH3 = newSec;
      }
      continue;
    }

    if (line.trim() !== '' && !/^\s*<!--[\s\S]*-->\s*$/.test(line)) {
      pendingAssetMeta = null;
    }

    if (openH2) {
      openH2.lines.push(line);
      if (line.trim() !== '' && line.trim() !== '---') {
        openH2.lastContentLine = lineNo;
      }
    }
    if (openH3) {
      openH3.lines.push(line);
      if (line.trim() !== '' && line.trim() !== '---') {
        openH3.lastContentLine = lineNo;
      }
    }
  }

  finalizeSection(openH3);
  finalizeSection(openH2);

  assets.sort((a, b) => a.lineStart - b.lineStart);
  return assets;
}

interface RawSceneChunk {
  heading: string;
  lineStart: number;
  lineEnd: number;
  lines: string[];
  hasDirective: boolean;
}

function parseVideoScriptFile(rawScriptMarkdown: string): {
  declaredTotalSec: number;
  frontmatterAssetHashes: Record<string, string>;
  scenes: Array<{
    id: string;
    order: number;
    heading: string;
    type: string;
    articleRef: string | null;
    targetSec: number;
    estimatedSec: number;
    narrationMarkdown: string;
    narrationText: string;
    anchors: string[];
    visual: StudioSceneVisualSpec;
    inlineAssetHashes: {
      assetHash?: string;
      sourceHash?: string;
      articleHash?: string;
    };
    lineStart: number;
    lineEnd: number;
  }>;
} {
  if (!rawScriptMarkdown.trim()) {
    return { declaredTotalSec: 0, frontmatterAssetHashes: {}, scenes: [] };
  }

  const { data } = stripFrontmatter(rawScriptMarkdown);
  const declaredTotalSec =
    typeof data.target_total_sec === 'number' &&
    Number.isFinite(data.target_total_sec) &&
    data.target_total_sec > 0
      ? data.target_total_sec
      : 0;

  const frontmatterAssetHashes: Record<string, string> = {};
  if (data.asset_hashes && typeof data.asset_hashes === 'object' && !Array.isArray(data.asset_hashes)) {
    for (const [rawKey, rawVal] of Object.entries(data.asset_hashes as Record<string, unknown>)) {
      if (typeof rawVal === 'string' && rawVal.trim()) {
        const normKey = normalizeArticleAssetRef(rawKey);
        if (normKey) {
          frontmatterAssetHashes[normKey] = rawVal.trim();
        }
      }
    }
  }

  const lines = rawScriptMarkdown.replace(/\r\n/g, '\n').split('\n');
  const startIndex = findFrontmatterBodyStartIndex(lines);

  const chunks: RawSceneChunk[] = [];
  let current: RawSceneChunk | null = null;
  let fence: { char: '`' | '~'; len: number } | null = null;

  const flushCurrent = (endLine: number) => {
    if (!current) return;
    current.lineEnd = Math.max(current.lineStart, endLine);
    if (current.hasDirective || /^Scene\b/i.test(current.heading)) {
      chunks.push(current);
    }
    current = null;
  };

  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const char = marker[0] as '`' | '~';
      if (!fence) {
        fence = { char, len: marker.length };
      } else if (char === fence.char && marker.length >= fence.len && !fenceMatch[2].trim()) {
        fence = null;
      }
      if (current) current.lines.push(line);
      continue;
    }

    if (!fence) {
      const h2Match = line.match(/^##\s+(.+)$/);
      if (h2Match) {
        flushCurrent(lineNo - 1);
        current = {
          heading: h2Match[1].replace(/\*\*/g, '').trim(),
          lineStart: lineNo,
          lineEnd: lineNo,
          lines: [],
          hasDirective: false,
        };
        continue;
      }

      const directiveOnLine = /<!--\s*studio:scene\b[^>]*-->/i.test(
        line.replace(/`[^`]+`/g, ' ')
      );
      if (directiveOnLine) {
        if (!current) {
          current = {
            heading: `Scene ${chunks.length + 1}`,
            lineStart: lineNo,
            lineEnd: lineNo,
            lines: [line],
            hasDirective: true,
          };
          continue;
        }
        if (current.hasDirective) {
          flushCurrent(lineNo - 1);
          current = {
            heading: `Scene ${chunks.length + 1}`,
            lineStart: lineNo,
            lineEnd: lineNo,
            lines: [line],
            hasDirective: true,
          };
          continue;
        }
        current.hasDirective = true;
      }
    }

    if (current) {
      current.lines.push(line);
    }
  }
  flushCurrent(lines.length);

  const scenes = chunks.map((chunk, index) => {
    const order = index + 1;
    let directiveAttrs: Record<string, string> = {};
    const nonVisualLines: string[] = [];
    let visualYaml = '';

    let inFence: { char: '`' | '~'; len: number; isVisual: boolean; buf: string[] } | null = null;
    for (const line of chunk.lines) {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        const char = marker[0] as '`' | '~';
        const info = fenceMatch[2].trim();

        if (!inFence) {
          const isVisual = /^yaml\s+visual\b/i.test(info);
          inFence = { char, len: marker.length, isVisual, buf: [] };
          continue;
        }
        if (char === inFence.char && marker.length >= inFence.len && !info) {
          if (inFence.isVisual && !visualYaml) {
            visualYaml = inFence.buf.join('\n');
          }
          inFence = null;
          continue;
        }
      }

      if (inFence) {
        inFence.buf.push(line);
      } else {
        const cleanedLine = line.replace(/`[^`]+`/g, ' ');
        const dirMatch = cleanedLine.match(/<!--\s*studio:scene\b([^>]*)-->/i);
        if (dirMatch && Object.keys(directiveAttrs).length === 0) {
          directiveAttrs = parseHtmlAttributes(dirMatch[1]);
        }
        nonVisualLines.push(line);
      }
    }

    const bodyWithoutCode = nonVisualLines.join('\n');
    const quoteBlocks = extractBlockquotes(bodyWithoutCode);
    const narrationMarkdown = quoteBlocks.join('\n\n').trim();
    const narrationText = stripMarkdownFormatting(narrationMarkdown);
    const anchors = extractBoldAnchors(narrationMarkdown);
    const estimatedSec = estimateNarrationSeconds(narrationText);

    const visual = parseVisualYaml(visualYaml);
    const id = directiveAttrs.id || `scene-${String(order).padStart(2, '0')}`;
    const type = directiveAttrs.type || 'narration';
    const articleRef = directiveAttrs.article_ref
      ? normalizeArticleAssetRef(directiveAttrs.article_ref)
      : null;
    const parsedTarget = Number(directiveAttrs.target_sec);
    const targetSec = Number.isFinite(parsedTarget) && parsedTarget >= 0 ? parsedTarget : 0;

    return {
      id,
      order,
      heading: chunk.heading,
      type,
      articleRef,
      targetSec,
      estimatedSec,
      narrationMarkdown,
      narrationText,
      anchors,
      visual,
      inlineAssetHashes: {
        assetHash: directiveAttrs.asset_hash,
        sourceHash: directiveAttrs.source_hash,
        articleHash: directiveAttrs.article_hash,
      },
      lineStart: chunk.lineStart,
      lineEnd: chunk.lineEnd,
    };
  });

  return { declaredTotalSec, frontmatterAssetHashes, scenes };
}

function resolveAssetMatch(
  normalizedRef: string | null,
  assetsById: Map<string, ArticleAsset>,
  sectionsByLooseAnchor: Map<string, ArticleAsset>
): ArticleAsset | null {
  if (!normalizedRef) return null;
  const exact = assetsById.get(normalizedRef);
  if (exact) return exact;

  const hashIdx = normalizedRef.indexOf('#');
  if (hashIdx === -1) return null;
  const filePart = normalizedRef.slice(0, hashIdx);
  if (filePart !== DEFAULT_ARTICLE_FILE) return null;

  const frag = normalizedRef.slice(hashIdx + 1);
  return sectionsByLooseAnchor.get(normalizeAnchorLoose(frag)) ?? null;
}

export function parsePacketStoryboard(options: ParsePacketStoryboardOptions): PacketStoryboard {
  const articleAssets = parseArticleAssets(options.articleMarkdown ?? '');
  const parsedScript = parseVideoScriptFile(options.videoScriptMarkdown ?? '');

  const assetsById = new Map<string, ArticleAsset>();
  const sectionsByLooseAnchor = new Map<string, ArticleAsset>();
  const articleAssetHashes: Record<string, string> = {};

  for (const asset of articleAssets) {
    assetsById.set(asset.assetId, asset);
    articleAssetHashes[asset.assetId] = asset.hash;
    if (asset.kind === 'section') {
      const loose = normalizeAnchorLoose(asset.localId);
      if (!sectionsByLooseAnchor.has(loose)) {
        sectionsByLooseAnchor.set(loose, asset);
      }
    }
  }

  const externalBaseline = new Map<string, string>();
  for (const [rawKey, val] of Object.entries(options.recordedAssetHashes ?? {})) {
    if (typeof val === 'string' && val.trim()) {
      const norm = normalizeArticleAssetRef(rawKey);
      if (norm) externalBaseline.set(norm, val.trim());
    }
  }

  const scriptBaseline = new Map<string, string>(externalBaseline);
  for (const [normKey, val] of Object.entries(parsedScript.frontmatterAssetHashes)) {
    scriptBaseline.set(normKey, val);
  }

  const confirmedBaseline = new Map<string, string>();
  for (const [rawKey, val] of Object.entries(options.confirmedAssetHashes ?? {})) {
    if (typeof val === 'string' && val.trim()) {
      const norm = normalizeArticleAssetRef(rawKey);
      if (norm) confirmedBaseline.set(norm, val.trim());
    }
  }

  const lookupBaselineHash = (
    map: Map<string, string>,
    resolvedAssetId: string | null,
    rawNormRef: string | null
  ): string | undefined => {
    if (resolvedAssetId && map.has(resolvedAssetId)) {
      return map.get(resolvedAssetId);
    }
    if (rawNormRef && map.has(rawNormRef)) {
      return map.get(rawNormRef);
    }
    if (rawNormRef) {
      const hashIdx = rawNormRef.indexOf('#');
      if (hashIdx !== -1) {
        const looseTarget = normalizeAnchorLoose(rawNormRef.slice(hashIdx + 1));
        for (const [k, v] of map.entries()) {
          const kIdx = k.indexOf('#');
          if (kIdx !== -1 && normalizeAnchorLoose(k.slice(kIdx + 1)) === looseTarget) {
            return v;
          }
        }
      }
    }
    return undefined;
  };

  const claimedByMap = new Map<string, Set<string>>();
  for (const asset of articleAssets) {
    claimedByMap.set(asset.assetId, new Set());
  }

  const brokenAssetRefs: BrokenAssetRefEntry[] = [];
  const scenes: StudioSceneSpec[] = [];

  for (const rawScene of parsedScript.scenes) {
    const matchedArticleRef = resolveAssetMatch(
      rawScene.articleRef,
      assetsById,
      sectionsByLooseAnchor
    );
    const matchedSourceAsset = resolveAssetMatch(
      rawScene.visual.sourceAsset,
      assetsById,
      sectionsByLooseAnchor
    );

    const resolvedArticleRefId = matchedArticleRef?.assetId ?? null;
    const resolvedSourceAssetId = matchedSourceAsset?.assetId ?? null;

    if (matchedArticleRef) {
      claimedByMap.get(matchedArticleRef.assetId)?.add(rawScene.id);
    } else if (rawScene.articleRef) {
      brokenAssetRefs.push({
        sceneId: rawScene.id,
        refKind: 'article_ref',
        target: rawScene.articleRef,
      });
    }

    if (matchedSourceAsset) {
      claimedByMap.get(matchedSourceAsset.assetId)?.add(rawScene.id);
    } else if (rawScene.visual.sourceAsset) {
      brokenAssetRefs.push({
        sceneId: rawScene.id,
        refKind: 'source_asset',
        target: rawScene.visual.sourceAsset,
      });
    }

    const referencedAssetHashes: Record<string, string> = {};
    if (matchedArticleRef) {
      referencedAssetHashes[matchedArticleRef.assetId] = matchedArticleRef.hash;
    }
    if (matchedSourceAsset) {
      referencedAssetHashes[matchedSourceAsset.assetId] = matchedSourceAsset.hash;
    }

    const sceneBaseline = new Map<string, string>(scriptBaseline);
    const explicitSceneBaseline = new Map<string, string>();
    for (const [normKey, val] of Object.entries(parsedScript.frontmatterAssetHashes)) {
      explicitSceneBaseline.set(normKey, val);
    }
    const primaryTarget =
      resolvedSourceAssetId ?? rawScene.visual.sourceAsset ?? resolvedArticleRefId ?? rawScene.articleRef;
    const inlinePrimaryHash =
      rawScene.inlineAssetHashes.sourceHash ?? rawScene.inlineAssetHashes.assetHash;
    if (primaryTarget && inlinePrimaryHash) {
      sceneBaseline.set(primaryTarget, inlinePrimaryHash);
      explicitSceneBaseline.set(primaryTarget, inlinePrimaryHash);
    }
    const articleTarget = resolvedArticleRefId ?? rawScene.articleRef;
    if (articleTarget && rawScene.inlineAssetHashes.articleHash) {
      sceneBaseline.set(articleTarget, rawScene.inlineAssetHashes.articleHash);
      explicitSceneBaseline.set(articleTarget, rawScene.inlineAssetHashes.articleHash);
    }

    const driftedAssets: SceneAssetDrift[] = [];
    const seenDriftIds = new Set<string>();

    const checkRefDrift = (
      refKind: 'article_ref' | 'source_asset',
      rawNormRef: string | null,
      matchedAsset: ArticleAsset | null
    ) => {
      if (!rawNormRef) return;
      const canonicalId = matchedAsset?.assetId ?? rawNormRef;
      if (seenDriftIds.has(canonicalId)) return;

      const explicitHash = lookupBaselineHash(
        explicitSceneBaseline,
        matchedAsset?.assetId ?? null,
        rawNormRef
      );
      const confirmedHash = lookupBaselineHash(
        confirmedBaseline,
        matchedAsset?.assetId ?? null,
        rawNormRef
      );
      const baselineHash =
        matchedAsset && explicitHash === matchedAsset.hash
          ? explicitHash
          : (confirmedHash ?? lookupBaselineHash(sceneBaseline, matchedAsset?.assetId ?? null, rawNormRef));
      if (!baselineHash) return;

      seenDriftIds.add(canonicalId);
      if (!matchedAsset) {
        driftedAssets.push({
          refKind,
          assetId: canonicalId,
          status: 'missing',
          baselineHash,
          currentHash: null,
        });
      } else if (matchedAsset.hash !== baselineHash) {
        driftedAssets.push({
          refKind,
          assetId: canonicalId,
          status: 'modified',
          baselineHash,
          currentHash: matchedAsset.hash,
        });
      }
    };

    checkRefDrift('source_asset', rawScene.visual.sourceAsset, matchedSourceAsset);
    checkRefDrift('article_ref', rawScene.articleRef, matchedArticleRef);

    scenes.push({
      id: rawScene.id,
      order: rawScene.order,
      heading: rawScene.heading,
      type: rawScene.type,
      articleRef: rawScene.articleRef,
      resolvedArticleRefId,
      targetSec: rawScene.targetSec,
      estimatedSec: rawScene.estimatedSec,
      narrationMarkdown: rawScene.narrationMarkdown,
      narrationText: rawScene.narrationText,
      anchors: rawScene.anchors,
      visual: rawScene.visual,
      resolvedSourceAssetId,
      referencedAssetHashes,
      upstreamDrifted: driftedAssets.length > 0,
      driftedAssets,
      lineStart: rawScene.lineStart,
      lineEnd: rawScene.lineEnd,
    });
  }

  const assetClaims: AssetClaimEntry[] = articleAssets.map((asset) => {
    const claimedBySceneIds = Array.from(claimedByMap.get(asset.assetId) ?? []);
    return {
      assetId: asset.assetId,
      kind: asset.kind,
      title: asset.title,
      hash: asset.hash,
      claimedBySceneIds,
      claimed: claimedBySceneIds.length > 0,
    };
  });

  const unclaimedAssetIds = assetClaims.filter((c) => !c.claimed).map((c) => c.assetId);
  const driftedSceneIds = scenes.filter((s) => s.upstreamDrifted).map((s) => s.id);
  const summedTargetSec = scenes.reduce((acc, s) => acc + s.targetSec, 0);
  const fallbackTarget =
    typeof options.targetTotalSecFallback === 'number' &&
    Number.isFinite(options.targetTotalSecFallback) &&
    options.targetTotalSecFallback > 0
      ? options.targetTotalSecFallback
      : 0;
  const targetTotalSec = parsedScript.declaredTotalSec || fallbackTarget || summedTargetSec;
  const estimatedTotalSec = scenes.reduce((acc, s) => acc + s.estimatedSec, 0);

  const canonicalSourcePayload = {
    articleAssets: articleAssets.map((a) => ({
      assetId: a.assetId,
      kind: a.kind,
      title: a.title,
      language: a.language ?? null,
      hash: a.hash,
    })),
    scenes: scenes.map((s) => ({
      id: s.id,
      order: s.order,
      heading: s.heading,
      type: s.type,
      articleRef: s.articleRef,
      targetSec: s.targetSec,
      narrationMarkdown: s.narrationMarkdown,
      visual: {
        layout: s.visual.layout,
        sourceAsset: s.visual.sourceAsset,
        steps: s.visual.steps.map((st) => ({
          at: st.at,
          action: st.action,
          target: st.target,
        })),
        codeHighlight: s.visual.codeHighlight,
        audioSfx: s.visual.audioSfx,
      },
    })),
  };
  const scriptSourceHash = sha256Hex(JSON.stringify(canonicalSourcePayload));

  return {
    articleAssets,
    scenes,
    assetClaims,
    unclaimedAssetIds,
    brokenAssetRefs,
    driftedSceneIds,
    hasUpstreamDrift: driftedSceneIds.length > 0,
    targetTotalSec,
    estimatedTotalSec,
    scriptSourceHash,
    articleAssetHashes,
  };
}
