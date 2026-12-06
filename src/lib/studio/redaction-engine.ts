import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { stripMarkdownFormatting } from '@/lib/kb/parser';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import type { KbLayer } from '@/lib/kb/types';
import type {
  Gate1Hit,
  Gate1RuleKind,
  ProjectPolicyKind,
  ProjectPolicyRule,
  RedactionConfig,
  RedactionConfigStatus,
  RedactionConfigStatusInfo,
  RedactionProfile,
  SensitivePatternRule,
  StudioPackAppliedAlias,
  StudioPackDocSummary,
  StudioPackPolicyCheck,
  StudioPackResponse,
  StudioPacketSummary,
  StudioScanRegion,
  StudioScannedDocument,
  StudioTrack,
} from './types';
import { extractH1Title, isPlainObject } from './utils';

export const REDACTION_LOCAL_CONFIG_REL_PATH = '.kb/studio-redaction.local.json';

export const PACKET_ALL_FILE_NAMES = [
  '00-brief.md',
  '01-article.md',
  '02-video-script.md',
  '03-derivatives.md',
] as const;

export const PACKET_SCAN_FILE_NAMES = PACKET_ALL_FILE_NAMES;

interface CompiledPattern {
  id: string;
  label: string;
  regex: RegExp;
  rawPattern: string;
  ruleKind: Gate1RuleKind;
  severity: 'block' | 'warn';
}

const BUILTIN_PATTERNS: ReadonlyArray<{
  id: string;
  label: string;
  regex: RegExp;
  ruleKind: Gate1RuleKind;
  severity: 'block' | 'warn';
}> = [
  {
    id: 'builtin-api-key',
    label: '内置红线：API Key / Secret 前缀',
    regex: /\b(?:sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_-]{10,}|xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16})\b/g,
    ruleKind: 'builtin_pattern',
    severity: 'block',
  },
  {
    id: 'builtin-internal-url',
    label: '内置红线：内网域名或私有地址 URL',
    regex: /https?:\/\/[a-z0-9.-]+\.(?:internal|corp|local|intranet|lan)\b(?::\d+)?(?:[^\s"'`<>)\]]*)?/gi,
    ruleKind: 'builtin_pattern',
    severity: 'block',
  },
  {
    id: 'builtin-private-host-url',
    label: '内置红线：本地或私网 IP URL',
    regex: /https?:\/\/(?:localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})(?::\d+)?(?:[^\s"'`<>)\]]*)?/gi,
    ruleKind: 'builtin_pattern',
    severity: 'block',
  },
  {
    id: 'builtin-internal-domain',
    label: '内置红线：裸内网域名',
    regex: /(?<!\.env)\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\.(?:internal|corp|intranet|local)\b(?!\.(?:json|ts|tsx|js|jsx|md|yaml|yml|toml|txt)\b)/gi,
    ruleKind: 'builtin_pattern',
    severity: 'block',
  },
  {
    id: 'builtin-private-ip',
    label: '内置红线：RFC1918 内网 IPv4 地址',
    regex: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g,
    ruleKind: 'builtin_pattern',
    severity: 'block',
  },
  {
    id: 'builtin-local-abs-path',
    label: '内置红线：本机绝对路径（禁止入仓）',
    regex: /(?:\/Users\/|\/home\/|[A-Za-z]:\\)[^\s"'`<>|)\]]+/g,
    ruleKind: 'absolute_path',
    severity: 'block',
  },
];

export interface LoadedRedactionConfig {
  config: RedactionConfig;
  statusInfo: RedactionConfigStatusInfo;
  compiledCustomPatterns: CompiledPattern[];
}

function emptyConfig(): RedactionConfig {
  return {
    version: 1,
    blocked_terms: [],
    alias_map: {},
    sensitive_patterns: [],
    project_policies: {},
  };
}

function ensureGlobalFlags(flags: string | undefined): string {
  const safe = (flags ?? '').replace(/[^imsu]/g, '');
  return Array.from(new Set([...safe.split(''), 'g'])).join('');
}

/**
 * Loads `<kbRoot>/.kb/studio-redaction.local.json` cleanly with graceful fallback when
 * missing or malformed. Never throws and never touches `.kb/review-state.json`.
 */
export function loadRedactionConfig(kbRoot: string): LoadedRedactionConfig {
  const absPath = path.join(/*turbopackIgnore: true*/ kbRoot, '.kb', 'studio-redaction.local.json');
  const builtInPatternCount = BUILTIN_PATTERNS.length;

  if (!fs.existsSync(absPath)) {
    return {
      config: emptyConfig(),
      compiledCustomPatterns: [],
      statusInfo: {
        status: 'missing',
        configPath: REDACTION_LOCAL_CONFIG_REL_PATH,
        guidance:
          '未检测到本机私有脱敏配置 .kb/studio-redaction.local.json。可执行 `cp .kb/studio-redaction.example.json .kb/studio-redaction.local.json` 并填入真实禁用词、代号映射与正则红线（受 .gitignore 隔离，绝不入库）。当前已自动降级启用内置密钥/内网/绝对路径扫描与 Gate 2 口径溯源。',
        loadedTermCount: 0,
        loadedPatternCount: 0,
        builtInPatternCount,
      },
    };
  }

  let rawText = '';
  try {
    rawText = fs.readFileSync(absPath, 'utf8');
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return {
      config: emptyConfig(),
      compiledCustomPatterns: [],
      statusInfo: {
        status: 'invalid',
        configPath: REDACTION_LOCAL_CONFIG_REL_PATH,
        error,
        guidance:
          '无法读取 .kb/studio-redaction.local.json，已降级启用内置安全正则与 Gate 2 溯源。请检查文件权限或对照 .kb/studio-redaction.example.json 修复。',
        loadedTermCount: 0,
        loadedPatternCount: 0,
        builtInPatternCount,
      },
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawText);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return {
      config: emptyConfig(),
      compiledCustomPatterns: [],
      statusInfo: {
        status: 'invalid',
        configPath: REDACTION_LOCAL_CONFIG_REL_PATH,
        error,
        guidance: `本机私有脱敏配置 .kb/studio-redaction.local.json JSON 格式解析失败（${error}）。已降级启用内置安全正则与 Gate 2 溯源，请对照 .kb/studio-redaction.example.json 修复语法。`,
        loadedTermCount: 0,
        loadedPatternCount: 0,
        builtInPatternCount,
      },
    };
  }

  if (!isPlainObject(parsedRaw)) {
    return {
      config: emptyConfig(),
      compiledCustomPatterns: [],
      statusInfo: {
        status: 'invalid',
        configPath: REDACTION_LOCAL_CONFIG_REL_PATH,
        error: '配置根节点必须为 JSON 对象',
        guidance:
          '本机私有脱敏配置 .kb/studio-redaction.local.json 结构非法（根节点需为对象）。已降级启用内置安全正则与 Gate 2 溯源，请参考 .kb/studio-redaction.example.json。',
        loadedTermCount: 0,
        loadedPatternCount: 0,
        builtInPatternCount,
      },
    };
  }

  const blockedTerms: string[] = Array.isArray(parsedRaw.blocked_terms)
    ? Array.from(
        new Set(
          parsedRaw.blocked_terms
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim())
            .filter(Boolean)
        )
      )
    : [];

  const aliasMap: Record<string, string> = {};
  if (isPlainObject(parsedRaw.alias_map)) {
    for (const [k, v] of Object.entries(parsedRaw.alias_map)) {
      const key = k.trim();
      if (key && typeof v === 'string' && v.trim()) {
        aliasMap[key] = v.trim();
      }
    }
  }

  const sensitivePatterns: SensitivePatternRule[] = [];
  const compiledCustomPatterns: CompiledPattern[] = [];
  const patternErrors: string[] = [];

  if (Array.isArray(parsedRaw.sensitive_patterns)) {
    parsedRaw.sensitive_patterns.forEach((item, idx) => {
      if (!isPlainObject(item) || typeof item.pattern !== 'string' || !item.pattern.trim()) {
        return;
      }
      const id =
        typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `custom-${idx + 1}`;
      const label =
        typeof item.label === 'string' && item.label.trim() ? item.label.trim() : id;
      const flags = typeof item.flags === 'string' ? item.flags : '';
      const severity: 'block' | 'warn' = item.severity === 'warn' ? 'warn' : 'block';
      const rule: SensitivePatternRule = {
        id,
        label,
        pattern: item.pattern,
        flags,
        severity,
      };
      sensitivePatterns.push(rule);
      try {
        const regex = new RegExp(item.pattern, ensureGlobalFlags(flags));
        compiledCustomPatterns.push({
          id,
          label,
          regex,
          rawPattern: item.pattern,
          ruleKind: 'sensitive_pattern',
          severity,
        });
      } catch (err) {
        patternErrors.push(
          `${id}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    });
  }

  const projectPolicies: Record<string, ProjectPolicyRule> = {};
  if (isPlainObject(parsedRaw.project_policies)) {
    for (const [k, v] of Object.entries(parsedRaw.project_policies)) {
      const key = k.trim();
      if (!key || !isPlainObject(v) || typeof v.policy !== 'string') continue;
      const pol = v.policy.trim();
      if (pol === 'forbid' || pol === 'abstract_only' || pol === 'public') {
        projectPolicies[key] = {
          policy: pol,
          reason: typeof v.reason === 'string' ? v.reason.trim() : undefined,
        };
      }
    }
  }

  const status: RedactionConfigStatus = patternErrors.length > 0 ? 'invalid' : 'loaded';
  const guidance =
    patternErrors.length > 0
      ? `已加载 .kb/studio-redaction.local.json，但部分正则编译失败（${patternErrors.join('；')}），已跳过异常条目并保留其余规则与内置安全正则。`
      : `已加载本机私有脱敏配置（${blockedTerms.length} 条禁用词，${compiledCustomPatterns.length} 条自定义正则，${builtInPatternCount} 条内置安全红线）。`;

  return {
    config: {
      version: typeof parsedRaw.version === 'number' ? parsedRaw.version : 1,
      blocked_terms: blockedTerms,
      alias_map: aliasMap,
      sensitive_patterns: sensitivePatterns,
      project_policies: projectPolicies,
    },
    compiledCustomPatterns,
    statusInfo: {
      status,
      configPath: REDACTION_LOCAL_CONFIG_REL_PATH,
      guidance,
      error: patternErrors.length > 0 ? patternErrors.join('；') : undefined,
      loadedTermCount: blockedTerms.length,
      loadedPatternCount: compiledCustomPatterns.length,
      builtInPatternCount,
    },
  };
}

/**
 * Classifies every 1-based line of a Markdown/script document into one of 4 semantic
 * Gate 1 regions: `prose`, `code` (fenced blocks & comments), `mermaid`, or `yaml-visual`.
 */
export function parseDocumentRegions(rawContent: string): Array<{
  lineNumber: number;
  text: string;
  region: StudioScanRegion;
}> {
  const lines = rawContent.replace(/\r\n/g, '\n').split('\n');
  const out: Array<{ lineNumber: number; text: string; region: StudioScanRegion }> = [];

  let activeFence: { char: '`' | '~'; length: number; region: StudioScanRegion } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    if (!activeFence) {
      const openMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (openMatch) {
        const fenceSeq = openMatch[1];
        const fenceChar = fenceSeq[0] as '`' | '~';
        const rest = openMatch[2];
        // Guard against single-line inline code spans like ```` ```mermaid ````
        const isInlineSpan = rest.includes(fenceSeq);
        if (!isInlineSpan) {
          const info = rest.trim().toLowerCase();
          let region: StudioScanRegion = 'code';
          if (/^mermaid\b/.test(info)) {
            region = 'mermaid';
          } else if (/^(?:ya?ml\s+visual|visual\s+ya?ml)\b/.test(info)) {
            region = 'yaml-visual';
          }
          activeFence = { char: fenceChar, length: fenceSeq.length, region };
          out.push({ lineNumber, text: line, region });
          continue;
        }
      }
      out.push({ lineNumber, text: line, region: 'prose' });
    } else {
      const region = activeFence.region;
      const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === activeFence.char &&
        closeMatch[1].length >= activeFence.length
      ) {
        activeFence = null;
      }
      out.push({ lineNumber, text: line, region });
    }
  }

  return out;
}

export function buildSnippet(lineText: string, startIdx: number, matchLen: number): string {
  const trimmed = lineText.trim();
  if (trimmed.length <= 120) return trimmed;
  const start = Math.max(0, startIdx - 36);
  const end = Math.min(lineText.length, startIdx + matchLen + 48);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < lineText.length ? '…' : '';
  return `${prefix}${lineText.slice(start, end).trim()}${suffix}`;
}

export function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTermRegex(term: string): RegExp {
  const escaped = escapeRegExp(term);
  // For very short pure ASCII terms (<= 3 chars), require word boundaries to avoid false positives
  if (/^[A-Za-z0-9]{1,3}$/.test(term)) {
    return new RegExp(`\\b${escaped}\\b`, 'gi');
  }
  return new RegExp(escaped, 'gi');
}

function lookupAliasSuggestion(
  termOrMatched: string,
  aliasMap: Record<string, string>
): string | undefined {
  if (aliasMap[termOrMatched]) {
    return `建议替换为泛化代号「${aliasMap[termOrMatched]}」`;
  }
  const lower = termOrMatched.toLowerCase();
  for (const [k, v] of Object.entries(aliasMap)) {
    if (k.toLowerCase() === lower) {
      return `建议替换为泛化代号「${v}」`;
    }
  }
  return undefined;
}

const RULE_PRIORITY: Record<Gate1RuleKind, number> = {
  blocked_term: 5,
  sensitive_pattern: 4,
  builtin_pattern: 3,
  absolute_path: 2,
  project_policy: 1,
};

interface CandidateHit extends Gate1Hit {
  endColumn: number;
}

function normalizePolicyLookupKey(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^(?:\.\.\/)+/, '')
    .replace(/^\.\//, '')
    .replace(/\.md$/i, '')
    .toLowerCase();
}

export function findMatchingProjectPolicy(
  docIdOrPath: string,
  policies: Record<string, ProjectPolicyRule>
): { key: string; rule: ProjectPolicyRule } | null {
  const normalizedTarget = normalizePolicyLookupKey(docIdOrPath);
  for (const [key, rule] of Object.entries(policies)) {
    const normalizedKey = normalizePolicyLookupKey(key);
    if (
      normalizedKey === normalizedTarget ||
      normalizedTarget.endsWith(`/${normalizedKey}`)
    ) {
      return { key, rule };
    }
  }
  return null;
}

export function readPacketDocumentsSafe(
  kbRoot: string,
  packet: StudioPacketSummary
): StudioScannedDocument[] {
  return PACKET_ALL_FILE_NAMES.map((fileName) => {
    const fileRelPath = `${packet.dirRelPath}/${fileName}`;
    const safeAbs = resolveSafeKbFile(kbRoot, fileRelPath);
    if (!safeAbs) {
      return {
        fileName,
        fileRelPath,
        exists: false,
        content: '',
        lines: [],
      };
    }
    try {
      const content = fs.readFileSync(safeAbs, 'utf8');
      return {
        fileName,
        fileRelPath,
        exists: true,
        content,
        lines: parseDocumentRegions(content),
      };
    } catch {
      return {
        fileName,
        fileRelPath,
        exists: false,
        content: '',
        lines: [],
      };
    }
  });
}

/**
 * Gate 1 zero-latency deterministic scanner across 00-brief.md, 01-article.md, 02-video-script.md,
 * and 03-derivatives.md (all 4 regions: prose, code, mermaid, yaml-visual) plus project policies
 * declared in 00-brief.md's `based_on`.
 */
export function scanPacketGate1(
  kbRoot: string,
  packet: StudioPacketSummary,
  loadedConfig: LoadedRedactionConfig,
  preloadedDocs?: StudioScannedDocument[]
): Gate1Hit[] {
  const docs = preloadedDocs ?? readPacketDocumentsSafe(kbRoot, packet);
  const { config, compiledCustomPatterns } = loadedConfig;
  const allHits: Gate1Hit[] = [];

  // 1. Check project_policies against packet.basedOn
  const briefDoc = docs.find((d) => d.fileName === '00-brief.md');
  for (const edge of packet.basedOn) {
    const targetForMatch = edge.resolvedDocId ?? edge.rawTarget;
    const matched = findMatchingProjectPolicy(targetForMatch, config.project_policies);
    if (!matched) continue;

    const briefLineEntry = briefDoc?.lines.find((l) => l.text.includes(edge.rawTarget));
    const briefLine = briefLineEntry?.lineNumber ?? 1;
    const briefIdx = briefLineEntry ? briefLineEntry.text.indexOf(edge.rawTarget) : -1;
    const briefCol = briefIdx >= 0 ? briefIdx + 1 : 1;

    if (matched.rule.policy === 'forbid') {
      allHits.push({
        id: `g1:${packet.briefRelPath}:${briefLine}:${briefCol}:project_policy`,
        fileRelPath: packet.briefRelPath,
        line: briefLine,
        column: briefCol,
        region: 'prose',
        ruleKind: 'project_policy',
        matchedText: edge.rawTarget,
        patternOrTerm: `project_policies:${matched.key}=forbid`,
        snippet: matched.rule.reason || `引用了禁止对外发布的项目：${matched.key}`,
        severity: 'block',
        label: '项目公开策略禁止发布 (forbid)',
        suggestion: '请从 based_on 中移除该禁止公开项目或完成脱敏评审后再引用',
      });
    } else if (
      matched.rule.policy === 'abstract_only' &&
      packet.redactionProfile === 'public'
    ) {
      allHits.push({
        id: `g1:${packet.briefRelPath}:${briefLine}:${briefCol}:project_policy_warn`,
        fileRelPath: packet.briefRelPath,
        line: briefLine,
        column: briefCol,
        region: 'prose',
        ruleKind: 'project_policy',
        matchedText: edge.rawTarget,
        patternOrTerm: `project_policies:${matched.key}=abstract_only`,
        snippet:
          matched.rule.reason ||
          `引用项目 ${matched.key} 策略为 abstract_only，但制作包 redaction_profile 为 public`,
        severity: 'warn',
        label: '项目策略与脱敏档位冲突',
        suggestion: '建议将 00-brief.md 中的 redaction_profile 调整为 strict 或 generalized',
      });
    }
  }

  // Build deduplicated term scanners from blocked_terms + alias_map keys
  const termScanners: Array<{
    term: string;
    regex: RegExp;
    label: string;
    suggestion?: string;
  }> = [];
  const seenTermsLower = new Set<string>();

  for (const term of config.blocked_terms) {
    const lower = term.toLowerCase();
    if (seenTermsLower.has(lower)) continue;
    seenTermsLower.add(lower);
    termScanners.push({
      term,
      regex: buildTermRegex(term),
      label: '本地禁用词 (blocked_terms)',
      suggestion: lookupAliasSuggestion(term, config.alias_map),
    });
  }

  for (const [aliasKey, aliasVal] of Object.entries(config.alias_map)) {
    const lower = aliasKey.toLowerCase();
    if (seenTermsLower.has(lower)) continue;
    if (aliasKey.length < 3 || aliasVal.toLowerCase().includes(lower)) continue;
    seenTermsLower.add(lower);
    termScanners.push({
      term: aliasKey,
      regex: buildTermRegex(aliasKey),
      label: '未替换的敏感映射原词 (alias_map)',
      suggestion: `建议替换为泛化代号「${aliasVal}」`,
    });
  }

  // 2. Scan 00-brief.md, 01-article.md, 02-video-script.md, 03-derivatives.md across all 4 regions
  const scanFileSet = new Set<string>(PACKET_SCAN_FILE_NAMES);
  const patternScanners: CompiledPattern[] = [
    ...compiledCustomPatterns,
    ...BUILTIN_PATTERNS.map((p) => ({
      id: p.id,
      label: p.label,
      regex: p.regex,
      rawPattern: p.regex.source,
      ruleKind: p.ruleKind,
      severity: p.severity,
    })),
  ];

  for (const doc of docs) {
    if (!doc.exists || !scanFileSet.has(doc.fileName)) continue;

    for (const lineEntry of doc.lines) {
      const lineCandidates: CandidateHit[] = [];

      // Term matches
      for (const ts of termScanners) {
        ts.regex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = ts.regex.exec(lineEntry.text)) !== null) {
          if (!m[0]) break;
          const startCol = m.index + 1;
          lineCandidates.push({
            id: '',
            fileRelPath: doc.fileRelPath,
            line: lineEntry.lineNumber,
            column: startCol,
            endColumn: startCol + m[0].length,
            region: lineEntry.region,
            ruleKind: 'blocked_term',
            matchedText: m[0],
            patternOrTerm: ts.term,
            snippet: buildSnippet(lineEntry.text, m.index, m[0].length),
            severity: 'block',
            label: ts.label,
            suggestion: ts.suggestion,
          });
        }
      }

      // Custom + built-in regex matches
      for (const pat of patternScanners) {
        const regex = new RegExp(pat.regex.source, ensureGlobalFlags(pat.regex.flags));
        let m: RegExpExecArray | null;
        while ((m = regex.exec(lineEntry.text)) !== null) {
          if (!m[0]) break;
          const startCol = m.index + 1;
          lineCandidates.push({
            id: '',
            fileRelPath: doc.fileRelPath,
            line: lineEntry.lineNumber,
            column: startCol,
            endColumn: startCol + m[0].length,
            region: lineEntry.region,
            ruleKind: pat.ruleKind,
            matchedText: m[0],
            patternOrTerm: pat.id,
            snippet: buildSnippet(lineEntry.text, m.index, m[0].length),
            severity: pat.severity,
            label: pat.label,
            suggestion: lookupAliasSuggestion(m[0], config.alias_map),
          });
        }
      }

      // Deduplicate overlapping spans on the same line, preferring higher rule priority & longer match
      lineCandidates.sort((a, b) => {
        const priDiff = RULE_PRIORITY[b.ruleKind] - RULE_PRIORITY[a.ruleKind];
        if (priDiff !== 0) return priDiff;
        const lenDiff = b.matchedText.length - a.matchedText.length;
        if (lenDiff !== 0) return lenDiff;
        return a.column - b.column;
      });

      const accepted: CandidateHit[] = [];
      for (const cand of lineCandidates) {
        const overlaps = accepted.some(
          (prev) => !(cand.endColumn <= prev.column || cand.column >= prev.endColumn)
        );
        if (!overlaps) {
          accepted.push(cand);
        }
      }

      accepted.sort((a, b) => a.column - b.column);
      accepted.forEach((cand, idx) => {
        const { endColumn: _end, ...hit } = cand;
        void _end;
        hit.id = `g1:${hit.fileRelPath}:${hit.line}:${hit.column}:${hit.ruleKind}:${idx}`;
        allHits.push(hit);
      });
    }
  }

  return allHits;
}

// ── Gate 0 Pre-Redaction Context Packer (Ticket #10) ──

const ALLOWED_PACK_LAYERS = new Set<KbLayer>(['wiki', 'self', 'sources']);
const VALID_STUDIO_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;

export type StudioPackErrorCode =
  | 'INVALID_INPUT'
  | 'PATH_ESCAPE'
  | 'POLICY_BLOCKED'
  | 'PACKET_EXISTS';

export class StudioPackError extends Error {
  readonly code: StudioPackErrorCode;
  readonly statusCode: 400 | 403 | 409;

  constructor(code: StudioPackErrorCode, statusCode: 400 | 403 | 409, message: string) {
    super(message);
    this.name = 'StudioPackError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function isValidStudioSlug(slug: string): boolean {
  if (typeof slug !== 'string') return false;
  const trimmed = slug.trim();
  if (!trimmed || trimmed !== slug) return false;
  if (
    trimmed.includes('\0') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..')
  ) {
    return false;
  }
  return VALID_STUDIO_SLUG_RE.test(trimmed);
}

/**
 * Inspects headings, fenced code blocks, and Mermaid blocks in Markdown content.
 */
export function inspectMarkdownStructure(markdown: string): {
  headings: string[];
  codeBlockCount: number;
  mermaidCount: number;
} {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const headings: string[] = [];
  let codeBlockCount = 0;
  let mermaidCount = 0;
  let inFence: 'none' | 'mermaid' | 'code' = 'none';

  for (const line of lines) {
    const trimmed = line.trim();
    if (inFence === 'none') {
      if (/^(?:```|~~~)\s*mermaid\b/i.test(trimmed)) {
        inFence = 'mermaid';
        mermaidCount++;
        continue;
      }
      if (/^(?:```|~~~)/.test(trimmed)) {
        inFence = 'code';
        codeBlockCount++;
        continue;
      }
      const h = line.match(/^#{2,3}\s+(.+)$/);
      if (h) {
        headings.push(h[1].replace(/\*\*/g, '').trim());
      }
    } else if (/^(?:```|~~~)\s*$/.test(trimmed)) {
      inFence = 'none';
    }
  }

  return { headings, codeBlockCount, mermaidCount };
}

interface ParsedPackSourceDoc {
  docId: string;
  relPath: string;
  layer: KbLayer;
  title: string;
  body: string;
  wordCount: number;
  mermaidCount: number;
  codeBlockCount: number;
}

function resolveSafePackSourceDoc(kbRoot: string, rawDocId: string): ParsedPackSourceDoc {
  const trimmed = rawDocId.trim();
  if (!trimmed || trimmed.includes('\0')) {
    throw new StudioPackError('INVALID_INPUT', 400, '存在空的或包含非法空字符的文档 ID');
  }
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('\\') ||
    trimmed.startsWith('~') ||
    /^[A-Za-z]:/.test(trimmed) ||
    trimmed.split(/[\\/]/).some((seg) => seg === '..')
  ) {
    throw new StudioPackError(
      'PATH_ESCAPE',
      403,
      `拒绝越界文档路径：${trimmed}`
    );
  }

  const normalizedRel = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  const docId = normalizedRel.replace(/\.md$/i, '');
  const layer = docId.split('/')[0] as KbLayer;
  if (!ALLOWED_PACK_LAYERS.has(layer) || !docId.includes('/')) {
    throw new StudioPackError(
      'INVALID_INPUT',
      400,
      `仅允许打包 wiki/、self/、sources/ 知识文档，非法文档 ID：${rawDocId}`
    );
  }

  const relPath = `${docId}.md`;
  const safeAbs = resolveSafeKbFile(kbRoot, relPath);
  if (!safeAbs) {
    const rawCandidate = path.join(/*turbopackIgnore: true*/ path.resolve(kbRoot), relPath);
    try {
      const lstat = fs.lstatSync(rawCandidate);
      if (lstat.isSymbolicLink()) {
        throw new StudioPackError(
          'PATH_ESCAPE',
          403,
          `禁止读取指向知识库目录外部的软链接文档：${relPath}`
        );
      }
    } catch (err) {
      if (err instanceof StudioPackError) throw err;
    }
    throw new StudioPackError('INVALID_INPUT', 400, `未找到知识库文档：${docId}`);
  }

  const raw = fs.readFileSync(safeAbs, 'utf8');
  let data: Record<string, unknown> = {};
  let body = raw.replace(/\r\n/g, '\n');
  try {
    const parsed = matter(body);
    data = (parsed.data ?? {}) as Record<string, unknown>;
    body = parsed.content.replace(/^\n+/, '');
  } catch {
    // fallback if malformed YAML frontmatter
  }

  const title =
    (typeof data.title === 'string' && data.title.trim()) ||
    extractH1Title(body) ||
    path.posix.basename(docId);

  const { codeBlockCount, mermaidCount } = inspectMarkdownStructure(body);
  const plain = stripMarkdownFormatting(body);
  const wordCount = plain.replace(/\s+/g, '').length;

  return {
    docId,
    relPath,
    layer,
    title,
    body,
    wordCount,
    mermaidCount,
    codeBlockCount,
  };
}

function isPrivateHeadingText(rawHeading: string): boolean {
  const clean = rawHeading.replace(/\*\*/g, '').trim();
  if (
    /\[(private|internal|confidential|私有|内部|保密|仅内部|仅限内网|禁止公开|脱敏前)\]/i.test(
      clean
    )
  ) {
    return true;
  }
  if (
    /[（(]\s*(?:仅限?内部|仅内网|私有|保密|internal|private|confidential)\s*[）)]/i.test(
      clean
    )
  ) {
    return true;
  }
  if (
    /^(?:私有|内部敏感|内部细节|内部口径|内部数据|内部指标|保密信息|仅限?内部|仅内网|private(?:\s+(?:notes?|details?|section))?|internal(?:\s+(?:only|notes?|details?))?)\b/i.test(
      clean
    )
  ) {
    return true;
  }
  if (/(?:私有(?:段落|章节|细节|数据|指标)|内部(?:敏感|受限|私有|保密)(?:段落|章节|细节|数据|指标))/.test(clean)) {
    return true;
  }
  return false;
}

function stripPrivateMarkersAndSections(
  markdown: string,
  stripTaggedSections: boolean
): { text: string; strippedCount: number } {
  let strippedCount = 0;
  let text = markdown.replace(/\r\n/g, '\n');

  const markerRegexes: RegExp[] = [
    /<!--\s*(?:studio:)?private:start\s*-->[\s\S]*?<!--\s*(?:studio:)?private:end\s*-->/gi,
    /<!--\s*studio:private\s*-->[\s\S]*?<!--\s*\/studio:private\s*-->/gi,
    /<!--\s*(?:studio:)?private:start\s*-->[\s\S]*$/gi,
  ];

  for (const rx of markerRegexes) {
    text = text.replace(rx, () => {
      strippedCount++;
      return '\n> [已剥离私有受限段落]\n';
    });
  }

  if (!stripTaggedSections) {
    return { text, strippedCount };
  }

  const lines = text.split('\n');
  const out: string[] = [];
  let inFence = false;
  let skipLevel: number | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(?:```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      if (skipLevel === null) {
        out.push(line);
      }
      continue;
    }

    if (!inFence) {
      const hMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        if (skipLevel !== null && level <= skipLevel) {
          skipLevel = null;
        }
        if (skipLevel === null && isPrivateHeadingText(hMatch[2])) {
          skipLevel = level;
          strippedCount++;
          out.push('> [已剥离私有受限章节]');
          continue;
        }
      }
    }

    if (skipLevel === null) {
      out.push(line);
    }
  }

  return { text: out.join('\n'), strippedCount };
}

function buildCombinedTermPattern(terms: string[]): RegExp | null {
  const unique = Array.from(new Set(terms.map((t) => t.trim()).filter(Boolean))).sort(
    (a, b) => b.length - a.length
  );
  if (unique.length === 0) return null;
  const parts = unique.map((term) => {
    const escaped = escapeRegExp(term);
    return /^[A-Za-z0-9]{1,3}$/.test(term) ? `\\b${escaped}\\b` : escaped;
  });
  return new RegExp(parts.join('|'), 'gi');
}

function applyRedactionPipeline(params: {
  text: string;
  profile: RedactionProfile;
  docPolicy: ProjectPolicyKind;
  config: RedactionConfig;
  compiledCustomPatterns: CompiledPattern[];
  appliedAliasMap: Map<string, StudioPackAppliedAlias>;
  unaliasedBlockedHits: Set<string>;
}): {
  text: string;
  strippedPrivateBlocks: number;
  maskedTermsCount: number;
  appliedAliasCount: number;
} {
  const {
    profile,
    docPolicy,
    config,
    compiledCustomPatterns,
    appliedAliasMap,
    unaliasedBlockedHits,
  } = params;

  const stripTaggedSections = profile !== 'public' || docPolicy === 'abstract_only';
  const stripped = stripPrivateMarkersAndSections(params.text, stripTaggedSections);
  let text = stripped.text;
  let maskedTermsCount = 0;
  let appliedAliasCount = 0;

  const shouldApplyAliases = profile !== 'public' || docPolicy === 'abstract_only';
  if (shouldApplyAliases) {
    const aliasEntries = Object.entries(config.alias_map);
    const aliasRegex = buildCombinedTermPattern(aliasEntries.map(([k]) => k));
    if (aliasRegex) {
      const lowerLookup = new Map<string, { original: string; replacement: string }>();
      for (const [k, v] of aliasEntries) {
        lowerLookup.set(k.toLowerCase(), { original: k, replacement: v });
      }
      text = text.replace(aliasRegex, (matched) => {
        const found = lowerLookup.get(matched.toLowerCase());
        if (!found) return matched;
        appliedAliasCount++;
        const prev = appliedAliasMap.get(found.original);
        if (prev) {
          prev.count++;
        } else {
          appliedAliasMap.set(found.original, {
            original: found.original,
            replacement: found.replacement,
            count: 1,
          });
        }
        return found.replacement;
      });
    }
  }

  // Mask remaining blocked_terms under strict/generalized (and abstract_only under public)
  const blockedRegex = buildCombinedTermPattern(config.blocked_terms);
  if (blockedRegex) {
    if (profile !== 'public' || docPolicy === 'abstract_only') {
      const lowerToTerm = new Map(config.blocked_terms.map((t) => [t.toLowerCase(), t]));
      text = text.replace(blockedRegex, (matched) => {
        maskedTermsCount++;
        const canonical = lowerToTerm.get(matched.toLowerCase()) ?? matched;
        unaliasedBlockedHits.add(canonical);
        return '[已脱敏]';
      });
    } else {
      let m: RegExpExecArray | null;
      while ((m = blockedRegex.exec(text)) !== null) {
        if (!m[0]) break;
        unaliasedBlockedHits.add(m[0]);
      }
    }
  }

  // Mask custom sensitive_patterns
  if (profile !== 'public' || docPolicy === 'abstract_only') {
    for (const pat of compiledCustomPatterns) {
      if (profile === 'generalized' && pat.severity === 'warn') continue;
      const rx = new RegExp(pat.regex.source, ensureGlobalFlags(pat.regex.flags));
      text = text.replace(rx, () => {
        maskedTermsCount++;
        return '[已脱敏]';
      });
    }
  }

  // Always mask built-in secret/internal/abs-path patterns regardless of profile
  for (const pat of BUILTIN_PATTERNS) {
    const rx = new RegExp(pat.regex.source, ensureGlobalFlags(pat.regex.flags));
    text = text.replace(rx, () => {
      maskedTermsCount++;
      return '[已脱敏]';
    });
  }

  return {
    text,
    strippedPrivateBlocks: stripped.strippedCount,
    maskedTermsCount,
    appliedAliasCount,
  };
}

/**
 * Reuses the Gate 0 redaction pipeline to sanitize KB reference excerpts before
 * sending them to an external LLM in Gate 3 semantic audit prompts.
 */
export function redactMarkdownWithConfig(params: {
  text: string;
  profile: RedactionProfile;
  docPolicy: ProjectPolicyKind;
  loadedConfig: LoadedRedactionConfig;
}): string {
  return applyRedactionPipeline({
    text: params.text,
    profile: params.profile,
    docPolicy: params.docPolicy,
    config: params.loadedConfig.config,
    compiledCustomPatterns: params.loadedConfig.compiledCustomPatterns,
    appliedAliasMap: new Map(),
    unaliasedBlockedHits: new Set(),
  }).text;
}

function collectScrubTerms(config: RedactionConfig): string[] {
  const terms: string[] = [...config.blocked_terms];
  for (const [aliasKey, aliasVal] of Object.entries(config.alias_map)) {
    const lower = aliasKey.toLowerCase();
    if (aliasKey.length < 3 || aliasVal.toLowerCase().includes(lower)) continue;
    terms.push(aliasKey);
  }
  return terms;
}

/**
 * Deterministically masks blocked_terms, unreplaced alias keys, custom sensitive_patterns,
 * and built-in secret/internal/abs-path patterns regardless of redaction_profile.
 */
export function scrubSensitiveMatches(
  text: string,
  loadedConfig: LoadedRedactionConfig,
  replacement = '[REDACTED]'
): string {
  if (!text) return text;
  let scrubbed = text;

  const termPattern = buildCombinedTermPattern(collectScrubTerms(loadedConfig.config));
  if (termPattern) {
    scrubbed = scrubbed.replace(termPattern, () => replacement);
  }

  for (const pat of loadedConfig.compiledCustomPatterns) {
    const rx = new RegExp(pat.regex.source, ensureGlobalFlags(pat.regex.flags));
    scrubbed = scrubbed.replace(rx, () => replacement);
  }

  for (const pat of BUILTIN_PATTERNS) {
    const rx = new RegExp(pat.regex.source, ensureGlobalFlags(pat.regex.flags));
    scrubbed = scrubbed.replace(rx, () => replacement);
  }

  return scrubbed;
}

/**
 * Sanitizes packet draft markdown before sending to external LLMs (Gate 3):
 * scrubs all blocked_terms, sensitive_patterns, and built-in patterns with `[REDACTED]`
 * and applies `redactMarkdownWithConfig` to strip private markers/sections.
 */
export function sanitizeDraftForExternalLlm(params: {
  text: string;
  profile: RedactionProfile;
  loadedConfig: LoadedRedactionConfig;
}): string {
  if (!params.text) return '';
  const preScrubbed = scrubSensitiveMatches(params.text, params.loadedConfig, '[REDACTED]');
  const redacted = redactMarkdownWithConfig({
    text: preScrubbed,
    profile: params.profile,
    docPolicy: 'public',
    loadedConfig: params.loadedConfig,
  });
  return scrubSensitiveMatches(redacted, params.loadedConfig, '[REDACTED]');
}

function buildBriefMarkdownSkeleton(params: {
  slug: string;
  title: string;
  redactionProfile: RedactionProfile;
  tracks: StudioTrack[];
  basedOnRelPaths: string[];
  policyNotes: string[];
}): string {
  const { slug, title, redactionProfile, tracks, basedOnRelPaths, policyNotes } = params;
  const createdDate = new Date().toISOString().slice(0, 10);
  const basedOnBlock =
    basedOnRelPaths.length > 0
      ? basedOnRelPaths.map((p) => `  - ${p}`).join('\n')
      : '  []';
  const tracksInline = `[${tracks.join(', ')}]`;
  const profileDesc =
    redactionProfile === 'strict'
      ? '`strict`（对外仅保留抽象架构与泛化趋势，禁止出现真实公司名、内部代号、内网地址与精确业务埋点）'
      : redactionProfile === 'generalized'
        ? '`generalized`（已应用泛化代号映射，仅保留脱敏量级与工程取舍）'
        : '`public`（公开可引用技术内容，仍严禁包含密钥、内网地址或未脱敏个人隐私）';

  const refsSection =
    basedOnRelPaths.length > 0
      ? basedOnRelPaths.map((p) => `  - \`${p}\``).join('\n')
      : '  - （暂无可公开引用来源，请补充脱敏后关联）';

  const policySection =
    policyNotes.length > 0
      ? `\n- **策略提示**：\n${policyNotes.map((n) => `  - ${n}`).join('\n')}`
      : '';

  return `---
title: ${JSON.stringify(title)}
slug: ${slug}
stage: brief
redaction_profile: ${redactionProfile}
based_on:
${basedOnBlock}
workspace:
  subpath: ${slug}
  tracks: ${tracksInline}
external_urls:
  demo_repo: ""
  wechat: ""
  bilibili: ""
---
# 【选题简报】${title}

创建日期：${createdDate}。
用途：由 Gate 0 预脱敏组包台初始化生成。严禁在此文件写入本机绝对路径、二进制媒体文件或未经脱敏的内部敏感实体。

> **口径提示**：所有引用 \`self/\` 的数据必须先核实或按 \`redaction_profile\` 泛化；未落盘的设想标明「推演/泛化趋势」，绝不编造线上埋点。

---

## 一、选题定位与受众钩子

- **目标受众**：[待补充]
- **反共识切入点**：[待补充]
- **一句话结论**：[待补充]

---

## 二、脱敏档位与安全边界

- **当前档位**：${profileDesc}
- **允许引用的公开依据**：
${refsSection}${policySection}

---

## 三、交付物与制作节奏

- [ ] \`01-article.md\`：完成长文母稿（包含 Mermaid 架构图与关键策略代码）
- [ ] \`02-video-script.md\`：完成双轨分镜脚本（绑定 \`article_ref\` 与 \`source_asset\`）
- [ ] \`03-derivatives.md\`：整理多平台摘要并在发布后记录评论区回流问题
- [ ] 通过 Gate 1 / Gate 2 / Gate 3 安检后，再同步 \`.studio-handoff/storyboard.json\` 至外部工作区
`;
}

function assertNotSymlinkOutside(targetPath: string, expectedRealParent: string, label: string): void {
  try {
    const lstat = fs.lstatSync(targetPath);
    if (lstat.isSymbolicLink()) {
      throw new StudioPackError('PATH_ESCAPE', 403, `禁止写入或穿越软链接目录/文件：${label}`);
    }
    const real = fs.realpathSync(targetPath);
    if (real !== expectedRealParent && !real.startsWith(expectedRealParent + path.sep)) {
      throw new StudioPackError('PATH_ESCAPE', 403, `目标路径逃逸出允许边界：${label}`);
    }
  } catch (err) {
    if (err instanceof StudioPackError) throw err;
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr?.code !== 'ENOENT') {
      throw new StudioPackError('PATH_ESCAPE', 403, `无法校验目标路径安全性：${label}`);
    }
  }
}

function writeStudioBriefAtomically(
  kbRoot: string,
  slug: string,
  briefMarkdown: string
): string {
  let realKbRoot: string;
  try {
    realKbRoot = fs.realpathSync(path.resolve(kbRoot));
  } catch {
    throw new StudioPackError('INVALID_INPUT', 400, '知识库根目录不存在');
  }

  const studioDir = path.join(/*turbopackIgnore: true*/ realKbRoot, 'studio');
  assertNotSymlinkOutside(studioDir, realKbRoot, 'studio/');
  if (fs.existsSync(studioDir) && !fs.statSync(studioDir).isDirectory()) {
    throw new StudioPackError('PATH_ESCAPE', 403, 'studio 路径不是目录');
  }

  const packetDir = path.join(studioDir, slug);
  if (fs.existsSync(studioDir)) {
    const realStudioDir = fs.realpathSync(studioDir);
    assertNotSymlinkOutside(packetDir, realStudioDir, `studio/${slug}/`);
    if (fs.existsSync(packetDir) && !fs.statSync(packetDir).isDirectory()) {
      throw new StudioPackError('PATH_ESCAPE', 403, `studio/${slug} 不是目录`);
    }
  }

  const briefAbs = path.join(packetDir, '00-brief.md');
  try {
    const briefLstat = fs.lstatSync(briefAbs);
    if (briefLstat.isSymbolicLink()) {
      throw new StudioPackError(
        'PATH_ESCAPE',
        403,
        `禁止覆盖软链接文件：studio/${slug}/00-brief.md`
      );
    }
    throw new StudioPackError(
      'PACKET_EXISTS',
      409,
      `studio/${slug}/00-brief.md 已存在，为防止覆盖已有制作包已拒绝写入`
    );
  } catch (err) {
    if (err instanceof StudioPackError) throw err;
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr?.code !== 'ENOENT') {
      throw err;
    }
  }

  fs.mkdirSync(packetDir, { recursive: true });
  const realStudioDir = fs.realpathSync(studioDir);
  const realPacketDir = fs.realpathSync(packetDir);
  if (
    realStudioDir !== path.join(/*turbopackIgnore: true*/ realKbRoot, 'studio') ||
    !realPacketDir.startsWith(realStudioDir + path.sep)
  ) {
    throw new StudioPackError('PATH_ESCAPE', 403, '创建制作包目录未通过真实路径包含校验');
  }

  const tmpPath = path.join(realPacketDir, `.00-brief.md.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmpPath, briefMarkdown, 'utf8');
    fs.renameSync(tmpPath, path.join(realPacketDir, '00-brief.md'));
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  return `studio/${slug}/00-brief.md`;
}

/**
 * Gate 0 pre-redaction context packer:
 * - Reads selected wiki/self/sources docs strictly via resolveSafeKbFile
 * - Evaluates project_policies (forbid blocks unless stripForbidden=true; abstract_only strips private sections)
 * - Strips private markers & applies alias_map / blocked_terms / built-in patterns per redactionProfile
 * - Builds redacted context pack + 00-brief.md skeleton with ../../ relative based_on paths
 * - Optionally writes studio/<slug>/00-brief.md atomically inside kbRoot/studio/
 */
export function packStudioContext(params: {
  kbRoot: string;
  docIds: string[];
  slug: string;
  title?: string;
  redactionProfile: RedactionProfile;
  tracks?: StudioTrack[];
  allowAbstractOnly?: boolean;
  stripForbidden?: boolean;
  createPacket?: boolean;
}): StudioPackResponse {
  const slug = (params.slug ?? '').trim();
  if (!isValidStudioSlug(slug)) {
    throw new StudioPackError(
      'INVALID_INPUT',
      400,
      '非法的制作包 slug（仅允许小写字母、数字和连字符 -，且不能包含路径分隔符或 ..）'
    );
  }

  const uniqueDocIds = Array.from(
    new Set((params.docIds ?? []).map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueDocIds.length === 0) {
    throw new StudioPackError('INVALID_INPUT', 400, '请至少选择 1 篇知识库文档');
  }

  const tracks: StudioTrack[] = Array.from(
    new Set(
      (params.tracks ?? ['video']).filter(
        (t): t is StudioTrack => t === 'video' || t === 'demo'
      )
    )
  );
  if (tracks.length === 0) tracks.push('video');

  const allowAbstractOnly = params.allowAbstractOnly ?? true;
  const stripForbidden = params.stripForbidden ?? false;
  const redactionProfile = params.redactionProfile;

  const loaded = loadRedactionConfig(params.kbRoot);
  const { config, compiledCustomPatterns, statusInfo } = loaded;
  const warnings: string[] = [];

  if (statusInfo.status === 'missing') {
    warnings.push(
      '未检测到 .kb/studio-redaction.local.json，已降级仅执行内置敏感模式与私有标记剥离。'
    );
  } else if (statusInfo.status === 'invalid') {
    warnings.push(
      `私有脱敏配置解析异常（${statusInfo.error ?? '格式错误'}），已保留可用规则与内置安全红线。`
    );
  }

  const parsedDocs = uniqueDocIds.map((id) => resolveSafePackSourceDoc(params.kbRoot, id));

  const policyChecks: StudioPackPolicyCheck[] = [];
  const blockedDocs: StudioPackPolicyCheck[] = [];
  const docActions = new Map<string, 'included' | 'stripped' | 'blocked'>();
  const docPolicies = new Map<string, { policy: ProjectPolicyKind; reason?: string }>();

  for (const doc of parsedDocs) {
    const matched =
      findMatchingProjectPolicy(doc.relPath, config.project_policies) ??
      findMatchingProjectPolicy(doc.docId, config.project_policies);
    const policy: ProjectPolicyKind = matched?.rule.policy ?? 'public';
    const reason = matched?.rule.reason;
    docPolicies.set(doc.docId, { policy, reason });

    if (policy === 'forbid' && !stripForbidden) {
      const check: StudioPackPolicyCheck = {
        docId: doc.docId,
        relPath: doc.relPath,
        title: doc.title,
        policy,
        matchedKey: matched?.key,
        reason: reason || 'project_policies 标记为 forbid（禁止对外发布）',
        action: 'blocked',
      };
      policyChecks.push(check);
      blockedDocs.push(check);
      docActions.set(doc.docId, 'blocked');
      warnings.push(
        `文档 ${doc.relPath} 受 project_policies=forbid 保护，已阻断导出（${check.reason}）。`
      );
    } else if (policy === 'abstract_only' && !allowAbstractOnly && !stripForbidden) {
      const check: StudioPackPolicyCheck = {
        docId: doc.docId,
        relPath: doc.relPath,
        title: doc.title,
        policy,
        matchedKey: matched?.key,
        reason: reason || 'project_policies 标记为 abstract_only（当前调用不允许打包）',
        action: 'blocked',
      };
      policyChecks.push(check);
      blockedDocs.push(check);
      docActions.set(doc.docId, 'blocked');
      warnings.push(`文档 ${doc.relPath} 策略为 abstract_only，已按参数阻断导出。`);
    } else if (policy === 'forbid' && stripForbidden) {
      const check: StudioPackPolicyCheck = {
        docId: doc.docId,
        relPath: doc.relPath,
        title: doc.title,
        policy,
        matchedKey: matched?.key,
        reason: reason || 'project_policies 标记为 forbid（已剥离内容与引用）',
        action: 'stripped',
      };
      policyChecks.push(check);
      docActions.set(doc.docId, 'stripped');
      warnings.push(
        `已按 stripForbidden=true 剥离禁止公开文档 ${doc.relPath} 的全部原文，且未写入 00-brief.md 的 based_on。`
      );
    } else {
      const check: StudioPackPolicyCheck = {
        docId: doc.docId,
        relPath: doc.relPath,
        title: doc.title,
        policy,
        matchedKey: matched?.key,
        reason,
        action: 'included',
      };
      policyChecks.push(check);
      docActions.set(doc.docId, 'included');
      if (policy === 'abstract_only') {
        if (redactionProfile === 'public') {
          warnings.push(
            `文档 ${doc.relPath} 策略为 abstract_only，当前脱敏档位为 public，仍已自动执行私有段落剥离与代号替换，建议改为 strict 或 generalized。`
          );
        } else {
          warnings.push(
            `文档 ${doc.relPath} 策略为 abstract_only（${reason || '仅限抽象架构与泛化趋势'}），已自动剥离私有受限段落。`
          );
        }
      }
    }
  }

  const rawDraftTitle =
    params.title?.trim() ||
    parsedDocs.find((d) => docActions.get(d.docId) === 'included')?.title ||
    slug;

  if (blockedDocs.length > 0) {
    return {
      slug,
      title: rawDraftTitle,
      redactionProfile,
      tracks,
      blocked: true,
      contextPackMarkdown: '',
      briefMarkdown: '',
      warnings,
      policyChecks,
      appliedAliases: [],
      blockedDocs,
      docs: parsedDocs.map((doc) => ({
        docId: doc.docId,
        relPath: doc.relPath,
        title: doc.title,
        layer: doc.layer,
        wordCount: doc.wordCount,
        mermaidCount: doc.mermaidCount,
        codeBlockCount: doc.codeBlockCount,
        policy: docPolicies.get(doc.docId)?.policy ?? 'public',
        action: docActions.get(doc.docId) ?? 'blocked',
        strippedPrivateBlocks: 0,
        maskedTermsCount: 0,
        appliedAliasCount: 0,
      })),
    };
  }

  const appliedAliasMap = new Map<string, StudioPackAppliedAlias>();
  const unaliasedBlockedHits = new Set<string>();
  const docSummaries: StudioPackDocSummary[] = [];
  const renderedSections: string[] = [];
  const basedOnRelPaths: string[] = [];
  const policyNotes: string[] = [];

  for (const doc of parsedDocs) {
    const action = docActions.get(doc.docId) ?? 'included';
    const polInfo = docPolicies.get(doc.docId) ?? { policy: 'public' as ProjectPolicyKind };

    if (action === 'stripped') {
      const redactedTitleRes = applyRedactionPipeline({
        text: doc.title,
        profile: 'strict',
        docPolicy: 'forbid',
        config,
        compiledCustomPatterns,
        appliedAliasMap,
        unaliasedBlockedHits,
      });
      docSummaries.push({
        docId: doc.docId,
        relPath: doc.relPath,
        title: redactedTitleRes.text,
        layer: doc.layer,
        wordCount: doc.wordCount,
        mermaidCount: doc.mermaidCount,
        codeBlockCount: doc.codeBlockCount,
        policy: polInfo.policy,
        action: 'stripped',
        strippedPrivateBlocks: 1,
        maskedTermsCount: 0,
        appliedAliasCount: redactedTitleRes.appliedAliasCount,
      });
      renderedSections.push(
        `## [已剥离禁止公开文档] ${doc.relPath}\n\n> [已按 project_policies=forbid 策略剥离全部原文内容，禁止向外发送${polInfo.reason ? `：${polInfo.reason}` : ''}]`
      );
      continue;
    }

    const titleRedacted = applyRedactionPipeline({
      text: doc.title,
      profile: redactionProfile,
      docPolicy: polInfo.policy,
      config,
      compiledCustomPatterns,
      appliedAliasMap,
      unaliasedBlockedHits,
    });

    const bodyRedacted = applyRedactionPipeline({
      text: doc.body,
      profile: redactionProfile,
      docPolicy: polInfo.policy,
      config,
      compiledCustomPatterns,
      appliedAliasMap,
      unaliasedBlockedHits,
    });

    const basedOnRel = path.posix.relative(`studio/${slug}`, doc.relPath);
    basedOnRelPaths.push(basedOnRel);
    if (polInfo.policy === 'abstract_only') {
      policyNotes.push(
        `\`${basedOnRel}\`：仅限抽象架构与泛化趋势（${polInfo.reason || 'abstract_only'}）`
      );
    }

    docSummaries.push({
      docId: doc.docId,
      relPath: doc.relPath,
      title: titleRedacted.text,
      layer: doc.layer,
      wordCount: doc.wordCount,
      mermaidCount: doc.mermaidCount,
      codeBlockCount: doc.codeBlockCount,
      policy: polInfo.policy,
      action: 'included',
      strippedPrivateBlocks: bodyRedacted.strippedPrivateBlocks,
      maskedTermsCount: titleRedacted.maskedTermsCount + bodyRedacted.maskedTermsCount,
      appliedAliasCount: titleRedacted.appliedAliasCount + bodyRedacted.appliedAliasCount,
    });

    const policyLabel =
      polInfo.policy === 'abstract_only' ? '仅限抽象架构 (abstract_only)' : '可公开 (public)';
    renderedSections.push(
      [
        `## [${doc.layer}] ${titleRedacted.text}`,
        `- 来源路径：\`${doc.relPath}\`（\`based_on\`: \`${basedOnRel}\`）`,
        `- 结构资产：${doc.mermaidCount} 个 Mermaid 图 · ${doc.codeBlockCount} 个代码块 · 公开策略：${policyLabel}`,
        '',
        bodyRedacted.text.trim(),
      ].join('\n')
    );
  }

  const finalTitleRedacted = applyRedactionPipeline({
    text: rawDraftTitle,
    profile: redactionProfile,
    docPolicy: 'public',
    config,
    compiledCustomPatterns,
    appliedAliasMap,
    unaliasedBlockedHits,
  });
  const finalTitle = finalTitleRedacted.text.trim() || slug;

  if (unaliasedBlockedHits.size > 0) {
    if (redactionProfile === 'public') {
      warnings.push(
        `当前处于 public 档位，正文仍命中 ${unaliasedBlockedHits.size} 个本地禁用词未做全局改写，请确认该内容确实可公开。`
      );
    } else if (redactionProfile === 'generalized') {
      warnings.push(
        `有 ${unaliasedBlockedHits.size} 个本地禁用词未配置 alias_map 映射，已自动兜底脱敏为 [已脱敏]。`
      );
    }
  }

  const appliedAliases = Array.from(appliedAliasMap.values());
  const includedCount = docSummaries.filter((d) => d.action === 'included').length;
  const strippedDocsCount = docSummaries.filter((d) => d.action === 'stripped').length;

  const packHeader = [
    `# Gate 0 预脱敏上下文包：${finalTitle}`,
    '',
    `- 目标制作包：\`studio/${slug}/\``,
    `- 脱敏档位：\`${redactionProfile}\``,
    `- 输出轨道：\`${tracks.join(', ')}\``,
    `- 纳入素材：${includedCount} 篇${strippedDocsCount > 0 ? `（已剥离 ${strippedDocsCount} 篇禁止公开文档）` : ''}`,
    `- 脱敏统计：已替换 ${appliedAliases.length} 类泛化代号`,
    `- 写作约束：仅允许引用 \`based_on\` 中声明的依据；所有 \`self/\` 实战指标必须使用已核实数据或泛化趋势，严禁编造线上埋点或重新引入内部真名。`,
    '',
    '---',
  ].join('\n');

  const contextPackMarkdown = `${packHeader}\n\n${renderedSections.join('\n\n---\n\n')}\n`;

  const briefMarkdown = buildBriefMarkdownSkeleton({
    slug,
    title: finalTitle,
    redactionProfile,
    tracks,
    basedOnRelPaths,
    policyNotes,
  });

  let createdRelPath: string | undefined;
  if (params.createPacket) {
    createdRelPath = writeStudioBriefAtomically(params.kbRoot, slug, briefMarkdown);
  }

  return {
    slug,
    title: finalTitle,
    redactionProfile,
    tracks,
    blocked: false,
    contextPackMarkdown,
    briefMarkdown,
    createdRelPath,
    warnings,
    policyChecks,
    appliedAliases,
    blockedDocs: [],
    docs: docSummaries,
  };
}
