import fs from 'node:fs';
import { findProvenanceMatches } from '@/lib/interview/provenance-highlighter';
import { getInterviewProfile } from '@/lib/interview/profile';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import {
  buildSnippet,
  escapeRegExp,
  loadRedactionConfig,
  readPacketDocumentsSafe,
  scanPacketGate1,
  type LoadedRedactionConfig,
} from './redaction-engine';
import type {
  Gate1Hit,
  Gate2Classification,
  Gate2Finding,
  Gate3L3Status,
  PublishGateReport,
  StudioKbDocRef,
  StudioL3AuditRecord,
  StudioPacketSummary,
  StudioScanRegion,
  StudioScannedDocument,
  TrafficLightStatus,
} from './types';

interface BasedOnDocContent {
  docId: string;
  title: string;
  relPath: string;
  rawText: string;
  normalizedText: string;
}

interface MaskedSpan {
  start: number;
  end: number;
}

interface ExternalUrlMatch {
  url: string;
  label?: string;
  start: number;
  end: number;
}

const GENERALIZATION_QUALIFIER_RE =
  /(?:泛化趋势|泛化表达|泛化量级|推演|示例值|示例数据|假设场景|理论上限|架构设计口径|非线上埋点|定性对比|generalized)/i;

const GENERALIZED_MAGNITUDE_RE =
  /(?:(?:十万|百万|千万|亿|万|千|百)级(?:[日活用户并发请求规模]+)?|(?:数十万|数万|数千|数百|十余|数十)[个条家轮次倍名万规模]*|(?:人天|小时|分钟|亚秒|毫秒|秒)级|数量级(?:提升|下降|差距|增长)?|泛化(?:趋势|表达|量级))/g;

const UNIT_METRIC_RE =
  /(?:[+-≤≥<>≈~]?\s*\d+(?:[.,]\d+)?(?:\s*[–—\-~至到]\s*\d+(?:[.,]\d+)?)?\s*(?:%|％|ms|μs|us|ns|KB|MB|GB|TB|PB|QPS|TPS|RPS|RPM|TPM|tokens?|毫秒|微秒|秒|分钟|小时|人天|天|倍|万|千|亿)(?:\s*\+?\s*\d+)?)/gi;

const COUNT_METRIC_RE =
  /(?:[+-≤≥<>≈~]?\s*\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?(?:\s*[次条个轮])?|\b\d{2,}(?:\.\d+)?\+?\s*(?:条|次|轮|行|帧|个|家|名|人|篇|项|类|种|并发|核|台)|(?:\b\d+(?:\.\d+)?(?:x|X)\b)|(?:\b\d+(?:\.\d+)?(?:k|K|M)\s*(?:tokens?|req|qps|rps|users?|条|次)\b))/g;

const KEYWORD_VALUE_RE = /\b(?:QPS|TPS|RPS|P99|P95|P50)\s*[:：=]?\s*\d+(?:\.\d+)?(?:\s*(?:ms|s|k|K|M))?\b/gi;

const NON_CLAIM_MASK_PATTERNS: ReadonlyArray<RegExp> = [
  /https?:\/\/[^\s"'`<>)\]]+/gi,
  /\b20\d{2}[-/.年]\d{1,2}(?:[-/.月]\d{1,2}日?)?\b/g,
  /\b\d{2}-[a-z0-9-]+\.md(?:#[^\s)\]]+)?/gi,
  /\b(?:mermaid|code|scene|s)-?\d+\b/gi,
  /\b(?:HTTP\s*\d{3}|v\d+(?:\.\d+)*|L\d+(?:-L\d+)?|P[0-3]|[23]D|UTF-\d+|SHA-\d+|ES\d{4}|GPT-\d+(?:\.\d+)?|Claude\s*\d+(?:\.\d+)?|O\(\d+\))\b/gi,
  /^\s*#{1,6}\s+(?:[一二三四五六七八九十百]+|\d+(?:\.\d+)*)[、.\s]+/,
  /^\s*\d+[.、)]\s+/,
];

function normalizeForAlignment(text: string): string {
  return text
    .toLowerCase()
    .replace(/％/g, '%')
    .replace(/[–—~～]/g, '-')
    .replace(/毫秒/g, 'ms')
    .replace(/微秒/g, 'us')
    .replace(/秒钟?/g, 's')
    .replace(/\s+/g, '')
    .trim();
}

function loadBasedOnDocs(
  kbRoot: string,
  packet: StudioPacketSummary,
  kbDocsMap?: Map<string, StudioKbDocRef>
): BasedOnDocContent[] {
  const results: BasedOnDocContent[] = [];
  for (const docId of packet.basedOnDocIds) {
    const relPath = `${docId}.md`;
    const safeAbs = resolveSafeKbFile(kbRoot, relPath);
    if (!safeAbs) continue;
    try {
      const rawText = fs.readFileSync(safeAbs, 'utf8');
      const title = kbDocsMap?.get(docId)?.title ?? docId;
      results.push({
        docId,
        title,
        relPath,
        rawText,
        normalizedText: normalizeForAlignment(rawText),
      });
    } catch {
      // ignore transient read errors
    }
  }
  return results;
}

function findBackingBasedOnDoc(
  metricText: string,
  basedOnDocs: BasedOnDocContent[]
): BasedOnDocContent | null {
  if (basedOnDocs.length === 0) return null;
  const normMetric = normalizeForAlignment(metricText);
  if (!normMetric) return null;

  for (const doc of basedOnDocs) {
    if (doc.normalizedText.includes(normMetric)) {
      return doc;
    }
  }

  // Fallback: align numeric core + unit (e.g. "95%" in "召回 95%" vs "召回率 95%")
  const numUnitMatch = normMetric.match(/(\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?)(%|ms|us|ns|s|kb|mb|gb|tb|qps|tps|rps|倍|万|千|亿|条|轮|天|小时|分钟)?/);
  if (numUnitMatch) {
    const numPart = numUnitMatch[1];
    const unitPart = numUnitMatch[2] ?? '';
    const candidatePattern = unitPart
      ? new RegExp(`(?<!\\d)${escapeRegExp(numPart)}${escapeRegExp(unitPart)}`, 'i')
      : new RegExp(`(?<!\\d)${escapeRegExp(numPart)}(?!\\d)`, 'i');
    for (const doc of basedOnDocs) {
      if (candidatePattern.test(doc.normalizedText)) {
        return doc;
      }
    }
  }

  return null;
}

function computeMaskedSpans(text: string): MaskedSpan[] {
  const spans: MaskedSpan[] = [];
  for (const pat of NON_CLAIM_MASK_PATTERNS) {
    const regex = new RegExp(pat.source, pat.flags);
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      if (!m[0]) break;
      spans.push({ start: m.index, end: m.index + m[0].length });
      if (!regex.global) break;
    }
  }
  return spans;
}

function overlapsAny(start: number, end: number, spans: MaskedSpan[]): boolean {
  return spans.some((s) => !(end <= s.start || start >= s.end));
}

function extractExternalUrls(text: string): ExternalUrlMatch[] {
  const out: ExternalUrlMatch[] = [];
  const mdLinkRe = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi;
  const occupied: MaskedSpan[] = [];

  let m: RegExpExecArray | null;
  while ((m = mdLinkRe.exec(text)) !== null) {
    const url = m[2];
    if (/\.(?:internal|corp|local|intranet|lan)(?:[:/]|$)/i.test(url)) continue;
    occupied.push({ start: m.index, end: m.index + m[0].length });
    out.push({
      url,
      label: m[1],
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  const bareUrlRe = /https?:\/\/[^\s"'`<>)\]]+/gi;
  while ((m = bareUrlRe.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsAny(start, end, occupied)) continue;
    if (/\.(?:internal|corp|local|intranet|lan)(?:[:/]|$)/i.test(m[0])) continue;
    out.push({
      url: m[0],
      start,
      end,
    });
  }

  return out.sort((a, b) => a.start - b.start);
}

function getFrontmatterEndLine(lines: Array<{ lineNumber: number; text: string }>): number {
  if (lines.length === 0 || lines[0].text.trim() !== '---') return 0;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].text.trim() === '---') {
      return lines[i].lineNumber;
    }
  }
  return 0;
}

function extractScannableTextForLine(
  text: string,
  region: StudioScanRegion
): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (/^<!--\s*studio:(?:scene|asset)\b/i.test(trimmed)) return null;
  if (/^\s*(?:```|~~~)/.test(trimmed)) return null;

  if (region === 'code') return null;

  if (region === 'yaml-visual') {
    const targetMatch = trimmed.match(/^target\s*:\s*(.+)$/i);
    if (targetMatch) return targetMatch[1].trim();
    const stepTargetMatch = trimmed.match(/\|\s*target\s*:\s*(.+)$/i);
    if (stepTargetMatch) return stepTargetMatch[1].trim();
    return null;
  }

  if (region === 'mermaid') {
    if (
      /^(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|subgraph|end|participant|note\s+over)\b/i.test(
        trimmed
      )
    ) {
      // Only scan text inside quoted/bracketed labels on declaration lines if any
      const labels = Array.from(trimmed.matchAll(/(?:\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\}|"([^"]+)")/g))
        .map((m) => m[1] || m[2] || m[3] || m[4])
        .filter(Boolean);
      return labels.length > 0 ? labels.join(' ') : null;
    }
    return text;
  }

  return text;
}

/**
 * Gate 2 fact/metric provenance verifier across 01-article.md & 02-video-script.md.
 * Reuses the KB Interview profile provenance catalog and aligns quantitative metrics against `based_on` docs
 * and external citation links.
 */
export function scanPacketGate2(
  kbRoot: string,
  packet: StudioPacketSummary,
  options?: {
    kbDocsMap?: Map<string, StudioKbDocRef>;
    preloadedDocs?: StudioScannedDocument[];
    provenanceCatalog?: import('@/lib/interview/types').ProvenanceEntry[];
  }
): Gate2Finding[] {
  const provenanceCatalog =
    options?.provenanceCatalog ?? getInterviewProfile(kbRoot).provenance;
  const docs = options?.preloadedDocs ?? readPacketDocumentsSafe(kbRoot, packet);
  const basedOnDocs = loadBasedOnDocs(kbRoot, packet, options?.kbDocsMap);
  const findings: Gate2Finding[] = [];
  const targetFiles = new Set(['01-article.md', '02-video-script.md']);

  for (const doc of docs) {
    if (!doc.exists || !targetFiles.has(doc.fileName)) continue;

    const fmEndLine = getFrontmatterEndLine(doc.lines);

    for (const lineEntry of doc.lines) {
      if (lineEntry.lineNumber <= fmEndLine) continue;

      const scanText = extractScannableTextForLine(lineEntry.text, lineEntry.region);
      if (!scanText) continue;

      const rawText = lineEntry.text;
      const offsetShift = rawText.indexOf(scanText);
      const baseOffset = offsetShift >= 0 ? offsetShift : 0;

      const externalUrls = extractExternalUrls(rawText);
      const lineHasExternal = externalUrls.length > 0;
      const lineHasGeneralization = GENERALIZATION_QUALIFIER_RE.test(rawText);
      const maskedSpans = computeMaskedSpans(scanText);
      const claimedSpans: MaskedSpan[] = [...maskedSpans];
      let emittedExternalOnLine = false;

      // Pass A: profile provenance catalog matches
      const catalogMatches = findProvenanceMatches(scanText, 'global', provenanceCatalog);
      for (const cm of catalogMatches) {
        if (overlapsAny(cm.start, cm.end, claimedSpans)) continue;
        claimedSpans.push({ start: cm.start, end: cm.end });

        const absStart = baseOffset + cm.start;
        const col = absStart + 1;
        let classification: Gate2Classification = 'unverified';
        let reason = '';
        let sourceDocId: string | undefined;
        let sourceDocTitle: string | undefined;
        let externalUrl: string | undefined;

        if (cm.entry.tier === 'D') {
          classification = 'unverified';
          reason = `命中旧版已删口径 [${cm.entry.projectSlug}] ${cm.entry.label}：${cm.entry.rule}`;
        } else if (cm.entry.tier === 'C') {
          const backed = findBackingBasedOnDoc(cm.text, basedOnDocs);
          if (lineHasGeneralization || backed) {
            classification = 'generalized';
            sourceDocId = backed?.docId;
            sourceDocTitle = backed?.title;
            reason = `命中架构设计口径 [${cm.entry.projectSlug}] ${cm.entry.label}（已按泛化/设计边界限定）：${cm.entry.rule}`;
          } else {
            classification = 'unverified';
            reason = `命中架构设计口径 [${cm.entry.projectSlug}] ${cm.entry.label}，但未附带「架构设计/泛化趋势」限定且未在 based_on 文档定位：${cm.entry.rule}`;
          }
        } else {
          // Tier A or Tier B
          const backed = findBackingBasedOnDoc(cm.text, basedOnDocs);
          const isGeneralizedPhrase = new RegExp(
            GENERALIZED_MAGNITUDE_RE.source,
            'i'
          ).test(cm.text);
          if (backed) {
            classification = 'verified';
            sourceDocId = backed.docId;
            sourceDocTitle = backed.title;
            reason = `实测已溯源至 ${backed.relPath}，且符合口径词典 [${cm.entry.projectSlug}] ${cm.entry.label}`;
          } else if (lineHasExternal) {
            classification = 'external';
            externalUrl = externalUrls[0].url;
            emittedExternalOnLine = true;
            reason = `标注为外部引用来源 (${externalUrl})`;
          } else if (lineHasGeneralization || isGeneralizedPhrase) {
            classification = 'generalized';
            reason = isGeneralizedPhrase
              ? '已脱敏泛化量级或趋势表达（不暴露精确内部业务绝对值）'
              : `句内已明确限定为泛化/推演表达（${cm.entry.label}）`;
          } else {
            classification = 'unverified';
            reason = `口径词典命中 [${cm.entry.projectSlug}] ${cm.entry.label}，但当前制作包 based_on 文档中未找到该数值，请确认是否张冠李戴或补齐溯源`;
          }
        }

        findings.push({
          id: `g2:${doc.fileRelPath}:${lineEntry.lineNumber}:${col}:cat`,
          fileRelPath: doc.fileRelPath,
          line: lineEntry.lineNumber,
          column: col,
          region: lineEntry.region,
          classification,
          matchedText: cm.text,
          snippet: buildSnippet(rawText, absStart, cm.text.length),
          reason,
          sourceDocId,
          sourceDocTitle,
          externalUrl,
          catalogRuleId: cm.entry.id,
          catalogTier: cm.entry.tier,
          catalogRule: cm.entry.rule,
        });
      }

      // Pass B: Generalized magnitude/trend expressions
      const genRe = new RegExp(GENERALIZED_MAGNITUDE_RE.source, GENERALIZED_MAGNITUDE_RE.flags);
      let gm: RegExpExecArray | null;
      while ((gm = genRe.exec(scanText)) !== null) {
        if (!gm[0]) break;
        const start = gm.index;
        const end = start + gm[0].length;
        if (overlapsAny(start, end, claimedSpans)) continue;
        claimedSpans.push({ start, end });

        const absStart = baseOffset + start;
        const col = absStart + 1;
        findings.push({
          id: `g2:${doc.fileRelPath}:${lineEntry.lineNumber}:${col}:gen`,
          fileRelPath: doc.fileRelPath,
          line: lineEntry.lineNumber,
          column: col,
          region: lineEntry.region,
          classification: 'generalized',
          matchedText: gm[0],
          snippet: buildSnippet(rawText, absStart, gm[0].length),
          reason: '已脱敏泛化量级或趋势表达（不暴露精确内部业务绝对值）',
        });
      }

      // Pass C: Quantitative metrics & numeric claims
      const metricCandidates: Array<{ start: number; end: number; text: string }> = [];
      for (const reTemplate of [UNIT_METRIC_RE, COUNT_METRIC_RE, KEYWORD_VALUE_RE]) {
        const re = new RegExp(reTemplate.source, reTemplate.flags);
        let mm: RegExpExecArray | null;
        while ((mm = re.exec(scanText)) !== null) {
          if (!mm[0]) break;
          const matched = mm[0].trim();
          const trimLead = mm[0].length - mm[0].trimStart().length;
          const start = mm.index + trimLead;
          const end = start + matched.length;
          metricCandidates.push({ start, end, text: matched });
        }
      }

      // Longest match first so `15x tokens` wins over `15x`
      metricCandidates.sort(
        (a, b) => b.text.length - a.text.length || a.start - b.start
      );

      for (const cand of metricCandidates) {
        if (overlapsAny(cand.start, cand.end, claimedSpans)) continue;
        claimedSpans.push({ start: cand.start, end: cand.end });

        const absStart = baseOffset + cand.start;
        const col = absStart + 1;

        let classification: Gate2Classification;
        let reason: string;
        let sourceDocId: string | undefined;
        let sourceDocTitle: string | undefined;
        let externalUrl: string | undefined;

        const backed = findBackingBasedOnDoc(cand.text, basedOnDocs);
        if (lineHasExternal) {
          classification = 'external';
          externalUrl = externalUrls[0].url;
          emittedExternalOnLine = true;
          reason = `引自外部公开资料 (${externalUrl})`;
        } else if (backed) {
          classification = 'verified';
          sourceDocId = backed.docId;
          sourceDocTitle = backed.title;
          reason = `实测已溯源：已在 based_on 文档 ${backed.relPath}（${backed.title}）中核验该量化指标`;
        } else if (lineHasGeneralization) {
          classification = 'generalized';
          reason = '句内已标明为泛化/推演/示例表达';
        } else {
          classification = 'unverified';
          reason =
            basedOnDocs.length > 0
              ? `悬空无出处：当前制作包已引用的 ${basedOnDocs.length} 篇 based_on 文档中均未检索到「${cand.text}」，请核实出处或改为泛化表达`
              : `悬空无出处：未关联有效 based_on 溯源文档且无外部引用链接，存在 AI 编造数据风险`;
        }

        findings.push({
          id: `g2:${doc.fileRelPath}:${lineEntry.lineNumber}:${col}:num`,
          fileRelPath: doc.fileRelPath,
          line: lineEntry.lineNumber,
          column: col,
          region: lineEntry.region,
          classification,
          matchedText: cand.text,
          snippet: buildSnippet(rawText, absStart, cand.text.length),
          reason,
          sourceDocId,
          sourceDocTitle,
          externalUrl,
        });
      }

      // Pass D: External citation link without inline metrics on the same line
      if (lineHasExternal && !emittedExternalOnLine) {
        const firstExt = externalUrls[0];
        const col = firstExt.start + 1;
        findings.push({
          id: `g2:${doc.fileRelPath}:${lineEntry.lineNumber}:${col}:ext`,
          fileRelPath: doc.fileRelPath,
          line: lineEntry.lineNumber,
          column: col,
          region: lineEntry.region,
          classification: 'external',
          matchedText: firstExt.label ? `[${firstExt.label}](${firstExt.url})` : firstExt.url,
          snippet: buildSnippet(rawText, firstExt.start, firstExt.end - firstExt.start),
          reason: `外部公开参考引用 (${firstExt.url})`,
          externalUrl: firstExt.url,
        });
      }
    }
  }

  return findings.sort(
    (a, b) =>
      a.fileRelPath.localeCompare(b.fileRelPath) ||
      a.line - b.line ||
      a.column - b.column
  );
}

export function resolveLatestL3Audit(l3Audits?: StudioL3AuditRecord[]): {
  l3Status: Gate3L3Status;
  latestL3Audit?: StudioL3AuditRecord;
  l3AuditCount: number;
} {
  if (!l3Audits || l3Audits.length === 0) {
    return { l3Status: 'not-run', latestL3Audit: undefined, l3AuditCount: 0 };
  }
  const latest = l3Audits.reduce((best, curr) =>
    curr.timestamp >= best.timestamp ? curr : best
  );
  return {
    l3Status: latest.passed ? 'passed' : 'flagged',
    latestL3Audit: latest,
    l3AuditCount: l3Audits.length,
  };
}

export function buildPublishGateReport(params: {
  packet: StudioPacketSummary;
  loadedConfig: LoadedRedactionConfig;
  gate1Hits: Gate1Hit[];
  gate2Findings: Gate2Finding[];
  l3Audits?: StudioL3AuditRecord[];
  hasUpstreamDrift?: boolean;
  auditedAt?: string;
}): PublishGateReport {
  const { packet, loadedConfig, gate1Hits, gate2Findings, l3Audits } = params;

  const gate1BlockCount = gate1Hits.filter((h) => h.severity === 'block').length;
  const gate1WarnCount = gate1Hits.filter((h) => h.severity === 'warn').length;
  const brokenBasedOnCount = packet.brokenBasedOn.length;
  const hasUpstreamDrift =
    params.hasUpstreamDrift ?? Boolean(packet.storyboard?.hasUpstreamDrift);
  const { l3Status, latestL3Audit, l3AuditCount } = resolveLatestL3Audit(l3Audits);

  const gate2Counts = {
    verified: 0,
    generalized: 0,
    external: 0,
    unverified: 0,
    total: gate2Findings.length,
  };
  for (const finding of gate2Findings) {
    gate2Counts[finding.classification]++;
  }

  let trafficLight: TrafficLightStatus = 'green';
  let headline =
    l3Status === 'passed'
      ? '绿灯放行：L1 脱敏、L2 事实口径与 L3 AI 语义审计全部通过'
      : '绿灯放行：L1 脱敏与 L2 事实口径安检全部通过';

  if (gate1BlockCount > 0) {
    trafficLight = 'red';
    headline = `红灯阻断：检测到 ${gate1BlockCount} 项 L1 脱敏违规，禁止导出分镜与对外发布`;
  } else if (
    gate2Counts.unverified > 0 ||
    gate1WarnCount > 0 ||
    brokenBasedOnCount > 0 ||
    hasUpstreamDrift ||
    l3Status === 'flagged'
  ) {
    trafficLight = 'yellow';
    const parts: string[] = [];
    if (gate2Counts.unverified > 0) parts.push(`${gate2Counts.unverified} 项悬空无出处口径`);
    if (gate1WarnCount > 0) parts.push(`${gate1WarnCount} 项 L1 告警`);
    if (brokenBasedOnCount > 0) parts.push(`${brokenBasedOnCount} 处 based_on 断链`);
    if (hasUpstreamDrift) parts.push('上游长文资产已变更待同步');
    if (l3Status === 'flagged') parts.push('Gate 3 AI 语义审计检出潜在风险');
    headline = `黄灯告警：L1 硬扫描已通过，但存在 ${parts.join('、')}，建议核验后再发布`;
  }

  return {
    slug: packet.slug,
    auditedAt: params.auditedAt ?? new Date().toISOString(),
    trafficLight,
    configStatus: loadedConfig.statusInfo.status,
    configGuidance: loadedConfig.statusInfo.guidance,
    configError: loadedConfig.statusInfo.error,
    gate1Hits,
    gate2Findings,
    l3Status,
    ...(latestL3Audit ? { latestL3Audit } : {}),
    summary: {
      gate1BlockCount,
      gate1WarnCount,
      gate2: gate2Counts,
      brokenBasedOnCount,
      hasUpstreamDrift,
      canExportHandoff: gate1BlockCount === 0,
      headline,
      l3Status,
      l3AuditCount,
    },
  };
}

export function auditStudioPacket(
  kbRoot: string,
  packet: StudioPacketSummary,
  options?: {
    loadedConfig?: LoadedRedactionConfig;
    kbDocsMap?: Map<string, StudioKbDocRef>;
    l3Audits?: StudioL3AuditRecord[];
    hasUpstreamDrift?: boolean;
  }
): {
  gate: PublishGateReport;
  documents: StudioScannedDocument[];
  loadedConfig: LoadedRedactionConfig;
} {
  const loadedConfig = options?.loadedConfig ?? loadRedactionConfig(kbRoot);
  const documents = readPacketDocumentsSafe(kbRoot, packet);
  const gate1Hits = scanPacketGate1(kbRoot, packet, loadedConfig, documents);
  const gate2Findings = scanPacketGate2(kbRoot, packet, {
    kbDocsMap: options?.kbDocsMap,
    preloadedDocs: documents,
  });
  const gate = buildPublishGateReport({
    packet,
    loadedConfig,
    gate1Hits,
    gate2Findings,
    l3Audits: options?.l3Audits,
    hasUpstreamDrift: options?.hasUpstreamDrift ?? Boolean(packet.storyboard?.hasUpstreamDrift),
  });
  return { gate, documents, loadedConfig };
}
