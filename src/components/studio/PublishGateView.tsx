'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Code2,
  ExternalLink,
  FileCode,
  FileText,
  FolderOpen,
  GitBranch,
  History,
  Info,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { fetchStudioL3SessionArchive, runStudioAudit, streamStudioL3Audit } from '@/lib/studio/client-api';
import {
  REDACTION_PROFILE_META,
  type Gate1Hit,
  type Gate2Classification,
  type Gate2Finding,
  type Gate3L3Status,
  type PublishGateReport,
  type StudioAuditResponse,
  type StudioL3AuditRecord,
  type StudioL3RiskSeverity,
  type StudioPacketState,
  type StudioPacketSummary,
  type StudioScanRegion,
  type StudioScannedDocument,
  type TrafficLightStatus,
} from '@/lib/studio/types';

export interface PublishGateViewProps {
  packet: StudioPacketSummary | null;
  packetState?: StudioPacketState;
  corpusUpdatedAt: string;
  onAuditCompleted?: () => void | Promise<void>;
}

const L3_STATUS_META: Record<
  Gate3L3Status,
  { label: string; badgeClass: string }
> = {
  'not-run': {
    label: 'L3 AI 语义审计: 未运行',
    badgeClass: 'bg-white/75 text-slate-700',
  },
  passed: {
    label: 'L3 AI 语义审计: 通过',
    badgeClass: 'bg-white/85 text-[#136C3E]',
  },
  flagged: {
    label: 'L3 AI 语义审计: 检出风险',
    badgeClass: 'bg-white/85 text-[#B91C1C]',
  },
};

const L3_SEVERITY_META: Record<
  StudioL3RiskSeverity,
  { label: string; badgeClass: string; cardClass: string }
> = {
  high: {
    label: '高危',
    badgeClass: 'bg-[#DC2626] text-white',
    cardClass: 'border-[#FECACA] bg-[#FEF2F2]/75 text-[#7F1D1D]',
  },
  medium: {
    label: '中危',
    badgeClass: 'bg-[#D97706] text-white',
    cardClass: 'border-[#FDE68A] bg-[#FFFBEB]/80 text-[#78350F]',
  },
  low: {
    label: '提示',
    badgeClass: 'bg-sky-700 text-white',
    cardClass: 'border-sky-200 bg-sky-50/70 text-sky-900',
  },
};

type IssueFilter = 'all' | 'block' | 'warn' | 'passed';

interface LineInlineAnnotation {
  id: string;
  start: number;
  end: number;
  matchedText: string;
  tone: 'red' | 'yellow' | 'green' | 'sky' | 'indigo';
  badgeLabel: string;
  tooltip: string;
}

const REGION_META: Record<
  StudioScanRegion,
  { label: string; badgeClass: string; lineBgClass: string }
> = {
  prose: {
    label: '正文',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    lineBgClass: 'bg-white',
  },
  code: {
    label: '代码块/注释',
    badgeClass: 'bg-slate-800 text-slate-100 border-slate-700',
    lineBgClass: 'bg-slate-950 text-slate-100',
  },
  mermaid: {
    label: 'Mermaid',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    lineBgClass: 'bg-cyan-50/40 text-slate-900',
  },
  'yaml-visual': {
    label: 'YAML 分镜',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
    lineBgClass: 'bg-violet-50/45 text-slate-900',
  },
};

const TRAFFIC_LIGHT_META: Record<
  TrafficLightStatus,
  {
    label: string;
    containerClass: string;
    dotClass: string;
    badgeClass: string;
  }
> = {
  red: {
    label: '红灯阻断',
    containerClass: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
    dotClass: 'bg-[#DC2626] shadow-[0_0_0_4px_rgba(220,38,38,0.18)]',
    badgeClass: 'bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]',
  },
  yellow: {
    label: '黄灯告警',
    containerClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
    dotClass: 'bg-[#D97706] shadow-[0_0_0_4px_rgba(217,119,6,0.18)]',
    badgeClass: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  },
  green: {
    label: '绿灯放行',
    containerClass: 'border-[#B7E4C7] bg-[#ECFDF5] text-[#065F46]',
    dotClass: 'bg-[#16A34A] shadow-[0_0_0_4px_rgba(22,163,74,0.18)]',
    badgeClass: 'bg-[#E7F6EC] text-[#136C3E] border-[#B7E4C7]',
  },
};

const GATE2_CLASS_META: Record<
  Gate2Classification,
  { label: string; badgeClass: string; tone: 'green' | 'sky' | 'indigo' | 'yellow' }
> = {
  verified: {
    label: '实测已溯源',
    badgeClass: 'bg-[#E7F6EC] text-[#136C3E] border-[#B7E4C7]',
    tone: 'green',
  },
  generalized: {
    label: '泛化表达',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    tone: 'sky',
  },
  external: {
    label: '外部引用',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    tone: 'indigo',
  },
  unverified: {
    label: '悬空无出处',
    badgeClass: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
    tone: 'yellow',
  },
};

const TONE_PRIORITY: Record<LineInlineAnnotation['tone'], number> = {
  red: 5,
  yellow: 4,
  green: 3,
  indigo: 2,
  sky: 1,
};

const INLINE_HIGHLIGHT_STYLE: Record<
  LineInlineAnnotation['tone'],
  { spanClass: string; tagClass: string }
> = {
  red: {
    spanClass: 'bg-[#FEE2E2] text-[#991B1B] border-b-2 border-[#DC2626] rounded-xs px-0.5',
    tagClass: 'bg-[#DC2626] text-white',
  },
  yellow: {
    spanClass: 'bg-[#FEF3C7] text-[#92400E] border-b-2 border-[#D97706] rounded-xs px-0.5',
    tagClass: 'bg-[#D97706] text-white',
  },
  green: {
    spanClass: 'bg-[#E7F6EC] text-[#136C3E] border-b border-[#16A34A] rounded-xs px-0.5',
    tagClass: 'bg-[#136C3E] text-white',
  },
  sky: {
    spanClass: 'bg-sky-100 text-sky-900 border-b border-sky-400 rounded-xs px-0.5',
    tagClass: 'bg-sky-700 text-white',
  },
  indigo: {
    spanClass: 'bg-indigo-100 text-indigo-900 border-b border-indigo-400 rounded-xs px-0.5',
    tagClass: 'bg-indigo-700 text-white',
  },
};

function renderLineWithAnnotations(
  lineText: string,
  annotations: LineInlineAnnotation[],
  isDarkCodeLine: boolean
) {
  if (!lineText) return <span>&nbsp;</span>;
  if (annotations.length === 0) return <span>{lineText}</span>;

  const valid = annotations
    .map((ann) => {
      let start = Math.max(0, Math.min(lineText.length, ann.start));
      let end = Math.max(start, Math.min(lineText.length, ann.end));
      if (lineText.slice(start, end) !== ann.matchedText) {
        const foundIdx = lineText.indexOf(ann.matchedText);
        if (foundIdx !== -1) {
          start = foundIdx;
          end = foundIdx + ann.matchedText.length;
        }
      }
      return { ...ann, start, end };
    })
    .filter((a) => a.end > a.start)
    .sort((a, b) => a.start - b.start || TONE_PRIORITY[b.tone] - TONE_PRIORITY[a.tone]);

  // Keep non-overlapping spans (higher severity wins on overlap)
  const accepted: typeof valid = [];
  for (const item of valid) {
    const overlapIdx = accepted.findIndex(
      (prev) => !(item.end <= prev.start || item.start >= prev.end)
    );
    if (overlapIdx === -1) {
      accepted.push(item);
    } else if (TONE_PRIORITY[item.tone] > TONE_PRIORITY[accepted[overlapIdx].tone]) {
      accepted.splice(overlapIdx, 1, item);
    }
  }
  accepted.sort((a, b) => a.start - b.start);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  accepted.forEach((ann, idx) => {
    if (ann.start > cursor) {
      nodes.push(
        <span key={`txt-${idx}`}>{lineText.slice(cursor, ann.start)}</span>
      );
    }
    const style = INLINE_HIGHLIGHT_STYLE[ann.tone];
    nodes.push(
      <span
        key={`${ann.id}-${idx}`}
        title={ann.tooltip}
        className={`inline-flex items-baseline gap-1 font-medium ${style.spanClass} ${
          isDarkCodeLine ? 'ring-1 ring-white/25' : ''
        }`}
      >
        <span>{lineText.slice(ann.start, ann.end)}</span>
        <span
          className={`inline-block rounded px-1 py-0 text-[10px] font-bold leading-tight ${style.tagClass}`}
        >
          {ann.badgeLabel}
        </span>
      </span>
    );
    cursor = ann.end;
  });

  if (cursor < lineText.length) {
    nodes.push(<span key="tail">{lineText.slice(cursor)}</span>);
  }

  return <>{nodes}</>;
}

function RegionIcon({ region }: { region: StudioScanRegion }) {
  if (region === 'code') return <Code2 className="h-3 w-3" />;
  if (region === 'mermaid') return <GitBranch className="h-3 w-3" />;
  if (region === 'yaml-visual') return <FileCode className="h-3 w-3" />;
  return <FileText className="h-3 w-3" />;
}

function l3DocShortLabel(fileRelPath: string): string {
  const fileName = fileRelPath.split('/').pop() ?? fileRelPath;
  if (fileName === '01-article.md') return '长文';
  if (fileName === '02-video-script.md') return '口播';
  return fileName;
}

export function PublishGateView({
  packet,
  packetState,
  corpusUpdatedAt,
  onAuditCompleted,
}: PublishGateViewProps) {
  const { openLocalFile, aiOverride, aiStatus, setSettingsOpen, corpus } = useKb();

  const [auditResult, setAuditResult] = useState<StudioAuditResponse | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [activeFileRelPath, setActiveFileRelPath] = useState('');
  const [onlyAnnotatedLines, setOnlyAnnotatedLines] = useState(false);
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all');
  const [focusedKey, setFocusedKey] = useState<string>('');

  const [l3Auditing, setL3Auditing] = useState(false);
  const [l3StreamText, setL3StreamText] = useState('');
  const [l3Error, setL3Error] = useState('');
  const [l3LatestResult, setL3LatestResult] = useState<StudioL3AuditRecord | null>(null);
  const [selectedL3HistoryId, setSelectedL3HistoryId] = useState('');
  const [l3OutputCollapsed, setL3OutputCollapsed] = useState(false);
  const [l3ArchiveExpanded, setL3ArchiveExpanded] = useState(false);
  const [l3ArchiveLoading, setL3ArchiveLoading] = useState(false);
  const [l3ArchiveError, setL3ArchiveError] = useState('');
  const [l3ArchiveContent, setL3ArchiveContent] = useState<{
    relPath: string;
    rawMarkdown: string;
  } | null>(null);

  const lineRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const workbenchRef = useRef<HTMLElement | null>(null);
  const lastPacketSlugRef = useRef<string>('');

  const existingDocIds = useMemo(
    () => new Set((corpus?.docs ?? []).map((d) => d.id)),
    [corpus]
  );

  const executeAudit = useCallback(async (slug: string) => {
    setAuditing(true);
    setAuditError('');
    try {
      const result = await runStudioAudit(slug, 'l1_l2');
      setAuditResult(result);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : '执行脱敏与口径安检失败');
    } finally {
      setAuditing(false);
    }
  }, []);

  useEffect(() => {
    const nextSlug = packet?.slug ?? '';
    if (lastPacketSlugRef.current !== nextSlug) {
      lastPacketSlugRef.current = nextSlug;
      setL3StreamText('');
      setL3Error('');
      setL3LatestResult(null);
      setSelectedL3HistoryId('');
      setL3OutputCollapsed(false);
    }
  }, [packet?.slug]);

  useEffect(() => {
    if (!packet) {
      setAuditResult(null);
      return;
    }
    void executeAudit(packet.slug);
  }, [packet, corpusUpdatedAt, executeAudit]);

  const executeL3Audit = useCallback(async () => {
    if (!packet || l3Auditing) return;
    setL3Auditing(true);
    setL3Error('');
    setL3StreamText('');
    setL3OutputCollapsed(false);
    try {
      const result = await streamStudioL3Audit({
        slug: packet.slug,
        providerConfig: aiOverride,
        onDelta: (delta) => {
          setL3StreamText((prev) => prev + delta);
        },
      });
      setL3LatestResult(result.l3Audit);
      setSelectedL3HistoryId(result.l3Audit.id);
      if (result.gate) {
        setAuditResult((prev) =>
          prev && prev.packet.slug === packet.slug
            ? { ...prev, gate: result.gate! }
            : prev
        );
      }
      await onAuditCompleted?.();
    } catch (err) {
      setL3Error(err instanceof Error ? err.message : '执行 Gate 3 AI 语义审计失败');
    } finally {
      setL3Auditing(false);
    }
  }, [aiOverride, l3Auditing, onAuditCompleted, packet]);

  const gate: PublishGateReport | null = useMemo(() => {
    if (auditResult && packet && auditResult.packet.slug === packet.slug) {
      return auditResult.gate;
    }
    return packet?.gate ?? null;
  }, [auditResult, packet]);

  const documents: StudioScannedDocument[] = useMemo(() => {
    if (!auditResult || !packet || auditResult.packet.slug !== packet.slug) return [];
    // Prefer displaying files that exist or have hits, prioritizing 01-article, 02-video-script, 03-derivatives, 00-brief
    const order = ['01-article.md', '02-video-script.md', '03-derivatives.md', '00-brief.md'];
    return [...auditResult.documents].sort(
      (a, b) => order.indexOf(a.fileName) - order.indexOf(b.fileName)
    );
  }, [auditResult, packet]);

  useEffect(() => {
    if (documents.length === 0) return;
    setActiveFileRelPath((prev) => {
      if (prev && documents.some((d) => d.fileRelPath === prev && d.exists)) {
        return prev;
      }
      const firstHitFile = gate?.gate1Hits[0]?.fileRelPath || gate?.gate2Findings[0]?.fileRelPath;
      if (firstHitFile && documents.some((d) => d.fileRelPath === firstHitFile && d.exists)) {
        return firstHitFile;
      }
      const firstExisting = documents.find((d) => d.exists);
      return firstExisting?.fileRelPath ?? documents[0].fileRelPath;
    });
  }, [documents, gate]);

  const annotationsByFileAndLine = useMemo(() => {
    const map = new Map<string, Map<number, LineInlineAnnotation[]>>();
    if (!gate) return map;

    const pushAnn = (fileRelPath: string, line: number, ann: LineInlineAnnotation) => {
      let byLine = map.get(fileRelPath);
      if (!byLine) {
        byLine = new Map();
        map.set(fileRelPath, byLine);
      }
      const list = byLine.get(line) ?? [];
      list.push(ann);
      byLine.set(line, list);
    };

    for (const hit of gate.gate1Hits) {
      const start = Math.max(0, hit.column - 1);
      pushAnn(hit.fileRelPath, hit.line, {
        id: hit.id,
        start,
        end: start + hit.matchedText.length,
        matchedText: hit.matchedText,
        tone: hit.severity === 'block' ? 'red' : 'yellow',
        badgeLabel: hit.severity === 'block' ? 'L1阻断' : 'L1告警',
        tooltip: `${hit.label ?? hit.ruleKind}：${hit.suggestion ?? hit.snippet}`,
      });
    }

    for (const f of gate.gate2Findings) {
      const start = Math.max(0, f.column - 1);
      const meta = GATE2_CLASS_META[f.classification];
      pushAnn(f.fileRelPath, f.line, {
        id: f.id,
        start,
        end: start + f.matchedText.length,
        matchedText: f.matchedText,
        tone: meta.tone,
        badgeLabel: meta.label,
        tooltip: f.reason,
      });
    }

    return map;
  }, [gate]);

  const fileCounts = useMemo(() => {
    const map = new Map<string, { block: number; warn: number; ok: number }>();
    if (!gate) return map;
    const ensure = (rel: string) => {
      let item = map.get(rel);
      if (!item) {
        item = { block: 0, warn: 0, ok: 0 };
        map.set(rel, item);
      }
      return item;
    };
    for (const h of gate.gate1Hits) {
      const entry = ensure(h.fileRelPath);
      if (h.severity === 'block') entry.block++;
      else entry.warn++;
    }
    for (const f of gate.gate2Findings) {
      const entry = ensure(f.fileRelPath);
      if (f.classification === 'unverified') entry.warn++;
      else entry.ok++;
    }
    return map;
  }, [gate]);

  const activeDoc = useMemo(() => {
    return (
      documents.find((d) => d.fileRelPath === activeFileRelPath) ??
      documents.find((d) => d.exists) ??
      documents[0] ??
      null
    );
  }, [documents, activeFileRelPath]);

  const jumpToLocation = useCallback((fileRelPath: string, line: number, focusId: string) => {
    setActiveFileRelPath(fileRelPath);
    setOnlyAnnotatedLines(false);
    setFocusedKey(`${fileRelPath}:${line}:${focusId}`);
    window.setTimeout(() => {
      const el = lineRefs.current.get(`${fileRelPath}:${line}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }, []);

  const focusFileInWorkbench = useCallback((fileRelPath: string) => {
    setActiveFileRelPath(fileRelPath);
    setOnlyAnnotatedLines(false);
    window.setTimeout(() => {
      workbenchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, []);

  const l3History: StudioL3AuditRecord[] = useMemo(() => {
    const byId = new Map<string, StudioL3AuditRecord>();
    for (const rec of packetState?.l3Audits ?? []) {
      byId.set(rec.id, rec);
    }
    if (gate?.latestL3Audit) {
      byId.set(gate.latestL3Audit.id, gate.latestL3Audit);
    }
    if (l3LatestResult) {
      byId.set(l3LatestResult.id, l3LatestResult);
    }
    return Array.from(byId.values()).sort((a, b) =>
      b.timestamp.localeCompare(a.timestamp)
    );
  }, [gate?.latestL3Audit, l3LatestResult, packetState?.l3Audits]);

  const activeL3Record: StudioL3AuditRecord | null = useMemo(() => {
    if (l3History.length === 0) return null;
    if (selectedL3HistoryId) {
      const matched = l3History.find((r) => r.id === selectedL3HistoryId);
      if (matched) return matched;
    }
    return l3History[0];
  }, [l3History, selectedL3HistoryId]);

  if (!packet) {
    return (
      <section className="rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] p-8 text-center text-xs text-[var(--ink-secondary)]">
        暂无可检测的制作包；请先在仓库 <code>studio/&lt;slug&gt;/</code> 创建制作包。
      </section>
    );
  }

  const lightMeta = gate ? TRAFFIC_LIGHT_META[gate.trafficLight] : TRAFFIC_LIGHT_META.green;

  const blockHits: Gate1Hit[] = gate?.gate1Hits.filter((h) => h.severity === 'block') ?? [];
  const warnHits: Gate1Hit[] = gate?.gate1Hits.filter((h) => h.severity === 'warn') ?? [];
  const unverifiedFindings: Gate2Finding[] =
    gate?.gate2Findings.filter((f) => f.classification === 'unverified') ?? [];
  const passedFindings: Gate2Finding[] =
    gate?.gate2Findings.filter((f) => f.classification !== 'unverified') ?? [];

  const showBlockGroup = issueFilter === 'all' || issueFilter === 'block';
  const showWarnGroup = issueFilter === 'all' || issueFilter === 'warn';
  const showPassedGroup = issueFilter === 'all' || issueFilter === 'passed';

  const activeProvider =
    aiOverride.provider ?? aiStatus?.activeProvider ?? 'openai-compatible';
  const effectiveAiReady =
    Boolean(aiOverride.apiKey) ||
    Boolean(aiStatus?.providers[activeProvider]?.configured);
  const activeModelLabel =
    aiOverride.model || aiStatus?.providers[activeProvider]?.model || '未配置';

  const resolvedL3Status: Gate3L3Status =
    gate?.l3Status ??
    (l3History.length > 0 ? (l3History[0].passed ? 'passed' : 'flagged') : 'not-run');
  const l3StatusMeta = L3_STATUS_META[resolvedL3Status];

  const activeL3ArchiveRelPath = activeL3Record?.sessionArchiveRelPath ?? '';

  useEffect(() => {
    setL3ArchiveExpanded(false);
    setL3ArchiveLoading(false);
    setL3ArchiveError('');
    setL3ArchiveContent(null);
  }, [activeL3ArchiveRelPath]);

  const toggleL3Archive = useCallback(async () => {
    if (!activeL3ArchiveRelPath) return;
    if (l3ArchiveExpanded) {
      setL3ArchiveExpanded(false);
      return;
    }
    setL3ArchiveExpanded(true);
    if (l3ArchiveContent?.relPath === activeL3ArchiveRelPath) return;

    setL3ArchiveLoading(true);
    setL3ArchiveError('');
    try {
      const payload = await fetchStudioL3SessionArchive(activeL3ArchiveRelPath);
      setL3ArchiveContent({
        relPath: activeL3ArchiveRelPath,
        rawMarkdown: payload.rawMarkdown,
      });
    } catch (err) {
      setL3ArchiveError(err instanceof Error ? err.message : '读取归档会话报告失败');
    } finally {
      setL3ArchiveLoading(false);
    }
  }, [activeL3ArchiveRelPath, l3ArchiveContent, l3ArchiveExpanded]);

  const l3RiskCount =
    (activeL3Record?.fingerprintRisks?.length ?? 0) + (activeL3Record?.driftRisks?.length ?? 0);
  // Fail-safe records (model output not parseable to JSON) have passed=false but zero
  // structured risks; showing the green "未发现" states there would be misleading.
  const l3StructuredVerdictMissing =
    Boolean(activeL3Record) && activeL3Record?.passed === false && l3RiskCount === 0;
  const l3StreamMatchesActiveRecord =
    Boolean(l3StreamText) && l3LatestResult?.id === activeL3Record?.id;

  const articleRelPath =
    documents.find((d) => d.fileName === '01-article.md')?.fileRelPath ??
    `${packet.dirRelPath}/01-article.md`;
  const scriptRelPath =
    documents.find((d) => d.fileName === '02-video-script.md')?.fileRelPath ??
    `${packet.dirRelPath}/02-video-script.md`;

  const resolveL3FingerprintTargets = (location?: string): string[] => {
    const loc = location ?? '';
    const matched: string[] = [];
    if (/01-article/i.test(loc)) matched.push(articleRelPath);
    if (/02-video-script/i.test(loc)) matched.push(scriptRelPath);
    return matched.length > 0 ? matched : [articleRelPath, scriptRelPath];
  };

  const renderL3RiskActions = (targetRelPaths: string[]) => (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {targetRelPaths.map((relPath) => (
        <span
          key={relPath}
          className="inline-flex items-center rounded border border-black/10 bg-white/70 p-0.5"
        >
          <button
            type="button"
            onClick={() => focusFileInWorkbench(relPath)}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-black/5"
          >
            查看{l3DocShortLabel(relPath)}
          </button>
          <span className="h-3 w-px bg-black/10" />
          <button
            type="button"
            onClick={() => void openLocalFile(relPath)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-black/5"
          >
            <FolderOpen className="h-3 w-3" />
            <span>IDE 打开</span>
          </button>
        </span>
      ))}
    </div>
  );

  const activeLineAnnotations = activeDoc
    ? annotationsByFileAndLine.get(activeDoc.fileRelPath) ?? new Map<number, LineInlineAnnotation[]>()
    : new Map<number, LineInlineAnnotation[]>();

  const displayedLines = activeDoc
    ? onlyAnnotatedLines
      ? activeDoc.lines.filter((l) => activeLineAnnotations.has(l.lineNumber))
      : activeDoc.lines
    : [];

  return (
    <div className="space-y-4">
      {/* 1. Top Traffic Light Banner & Action Strip */}
      <section className={`rounded-xl border p-4 transition-colors ${lightMeta.containerClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              aria-label={lightMeta.label}
              className={`mt-1 h-4 w-4 shrink-0 rounded-full ${lightMeta.dotClass}`}
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-xs font-bold ${lightMeta.badgeClass}`}
                >
                  {lightMeta.label}
                </span>
                <span className="text-sm font-bold">{gate?.summary.headline ?? '正在执行安检扫描…'}</span>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${REDACTION_PROFILE_META[packet.redactionProfile].badgeClass}`}
                >
                  {REDACTION_PROFILE_META[packet.redactionProfile].label}
                </span>
              </div>

              {gate && (
                <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span className="rounded bg-white/75 px-2 py-0.5 text-[#B91C1C]">
                    L1 阻断: {gate.summary.gate1BlockCount}
                  </span>
                  <span className="rounded bg-white/75 px-2 py-0.5 text-[#92400E]">
                    L1 告警: {gate.summary.gate1WarnCount}
                  </span>
                  <span className="rounded bg-white/75 px-2 py-0.5 text-[#92400E]">
                    L2 悬空无出处: {gate.summary.gate2.unverified}
                  </span>
                  <span className="rounded bg-white/75 px-2 py-0.5 text-[#136C3E]">
                    L2 实测溯源: {gate.summary.gate2.verified}
                  </span>
                  <span className="rounded bg-white/75 px-2 py-0.5 text-sky-800">
                    泛化表达: {gate.summary.gate2.generalized}
                  </span>
                  <span className="rounded bg-white/75 px-2 py-0.5 text-indigo-800">
                    外部引用: {gate.summary.gate2.external}
                  </span>
                  {gate.summary.brokenBasedOnCount > 0 && (
                    <span className="rounded bg-white/75 px-2 py-0.5 text-[#B91C1C]">
                      based_on 断链: {gate.summary.brokenBasedOnCount}
                    </span>
                  )}
                  {gate.summary.hasUpstreamDrift && (
                    <span className="rounded bg-white/75 px-2 py-0.5 text-[#92400E]">
                      上游资产漂移待同步
                    </span>
                  )}
                  <span className={`rounded px-2 py-0.5 font-semibold ${l3StatusMeta.badgeClass}`}>
                    {l3StatusMeta.label}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void executeAudit(packet.slug)}
              disabled={auditing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs font-semibold text-[var(--ink-primary)] shadow-2xs transition hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${auditing ? 'animate-spin' : ''}`} />
              <span>{auditing ? '扫描中…' : '重新扫描 (Gate 1+2)'}</span>
            </button>

            <button
              type="button"
              onClick={() => void executeL3Audit()}
              disabled={l3Auditing}
              title={`使用 ${activeProvider} (${activeModelLabel}) 执行 Gate 3 AI 语义指纹与跨稿漂移审计`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:opacity-95 disabled:opacity-60"
            >
              <Sparkles className={`h-3.5 w-3.5 ${l3Auditing ? 'animate-pulse' : ''}`} />
              <span>{l3Auditing ? 'AI 语义审计中…' : '运行 Gate 3 AI 语义审计'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 1.5 Gate 3 AI Semantic Fingerprint & Cross-Script Drift Audit Panel */}
      <section className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
          <div className="flex items-start gap-2.5">
            <Bot className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                  Gate 3 · AI 语义指纹与跨稿事实口径漂移审计
                </h3>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    resolvedL3Status === 'passed'
                      ? 'border-[#B7E4C7] bg-[#E7F6EC] text-[#136C3E]'
                      : resolvedL3Status === 'flagged'
                        ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {l3StatusMeta.label}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                专查纯规则无法识别的「组合反推泄密风险」与「01-article.md vs 02-video-script.md 跨稿口径漂移」。
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-md border px-2 py-1 font-mono text-[11px] ${
                effectiveAiReady
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                  : 'border-amber-200 bg-amber-50/70 text-amber-900'
              }`}
            >
              {activeProvider} · {activeModelLabel}
              {!effectiveAiReady ? '（未检测到 Key）' : ''}
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>模型配置</span>
            </button>
          </div>
        </div>

        {(gate?.summary.gate1BlockCount ?? 0) > 0 && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
            <div>
              <span className="font-bold">
                当前存在 {gate?.summary.gate1BlockCount} 项 L1 红灯阻断：
              </span>
              <span>
                为防止敏感词、密钥、内网域名或本机路径外泄，送往 Gate 3 外部模型的草稿内容会自动预脱敏替换为{' '}
                <code className="rounded bg-white/80 px-1 font-mono text-[11px]">[REDACTED]</code>
                ；清理原文阻断项前制作包仍维持红灯并禁止导出分镜。
              </span>
            </div>
          </div>
        )}

        {l3Error && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
            <span>{l3Error}</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded border border-[#FECACA] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#B91C1C] hover:bg-red-50"
            >
              前往配置模型
            </button>
          </div>
        )}

        {(l3Auditing || l3StreamText) && (
          <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3">
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[var(--ink-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className={`h-3.5 w-3.5 text-[var(--accent-primary)] ${l3Auditing ? 'animate-spin' : ''}`} />
                <span>
                  {l3Auditing
                    ? 'SSE 实时流式审计输出中…'
                    : l3OutputCollapsed
                      ? '本次 AI 流式审计输出（已收起）'
                      : '本次 AI 流式审计输出'}
                </span>
              </span>
              {!l3Auditing && l3StreamText && (
                <button
                  type="button"
                  onClick={() => setL3OutputCollapsed((v) => !v)}
                  className="text-[11px] text-[var(--ink-secondary)] hover:underline"
                >
                  {l3OutputCollapsed ? '展开输出' : '收起输出'}
                </button>
              )}
            </div>
            {!l3OutputCollapsed && (
              <div className="max-h-72 overflow-auto">
                {l3StreamText ? (
                  <MarkdownRenderer
                    markdown={l3StreamText}
                    currentRelPath={packet.briefRelPath}
                    existingDocIds={existingDocIds}
                  />
                ) : (
                  <div className="text-xs text-[var(--ink-secondary)]">
                    正在等待模型响应首字…
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeL3Record ? (
          <div className="space-y-3">
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                activeL3Record.passed
                  ? 'border-[#B7E4C7] bg-[#ECFDF5]/70 text-[#065F46]'
                  : 'border-[#FDE68A] bg-[#FFFBEB]/85 text-[#92400E]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-white ${
                      activeL3Record.passed ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                    }`}
                  >
                    {activeL3Record.passed ? 'L3 通过' : 'L3 检出风险'}
                  </span>
                  <span className="font-semibold">{activeL3Record.summary}</span>
                </div>
                <span className="font-mono text-[11px] opacity-80">
                  {new Date(activeL3Record.timestamp).toLocaleString('zh-CN')}
                  {activeL3Record.modelId ? ` · ${activeL3Record.modelId}` : ''}
                </span>
              </div>
              {activeL3Record.sessionArchiveRelPath && (
                <div className="mt-1.5 space-y-1.5 border-t border-black/5 pt-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px] opacity-80">
                    <span className="truncate">
                      已归档会话：<code>{activeL3ArchiveRelPath}</code>
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleL3Archive()}
                        className="inline-flex items-center gap-1 rounded border border-black/10 bg-white/75 px-1.5 py-0.5 font-sans text-[11px] font-semibold opacity-100 transition hover:bg-white"
                      >
                        <FileText className="h-3 w-3" />
                        <span>{l3ArchiveExpanded ? '收起报告原文' : '查看报告原文'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void openLocalFile(activeL3ArchiveRelPath)}
                        className="inline-flex items-center gap-1 rounded border border-black/10 bg-white/75 px-1.5 py-0.5 font-sans text-[11px] font-semibold opacity-100 transition hover:bg-white"
                      >
                        <FolderOpen className="h-3 w-3" />
                        <span>打开原始报告</span>
                      </button>
                    </div>
                  </div>
                  {l3ArchiveExpanded && (
                    <div className="rounded-lg border border-black/10 bg-white/85 p-3 font-sans text-[11px] leading-relaxed text-slate-800">
                      {l3ArchiveLoading ? (
                        <div className="text-[var(--ink-secondary)]">正在读取归档报告…</div>
                      ) : l3ArchiveError ? (
                        <div className="text-[#B91C1C]">{l3ArchiveError}</div>
                      ) : l3ArchiveContent &&
                        l3ArchiveContent.relPath === activeL3ArchiveRelPath &&
                        l3ArchiveContent.rawMarkdown.trim() ? (
                        <div className="max-h-80 overflow-auto">
                          <MarkdownRenderer
                            markdown={l3ArchiveContent.rawMarkdown}
                            currentRelPath={packet.briefRelPath}
                            existingDocIds={existingDocIds}
                          />
                        </div>
                      ) : (
                        <div className="text-[var(--ink-secondary)]">归档报告内容为空</div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {l3RiskCount > 0 && (
              <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                修复方式：按每条「建议」改写对应原稿（长文 / 口播）并保存，再点击页面上方「运行 Gate 3 AI 语义审计」复检；复检通过后 L3 状态才会更新为「通过」。
              </div>
            )}

            {l3StructuredVerdictMissing ? (
              <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB]/85 px-3.5 py-2.5 text-xs text-[#92400E]">
                <div className="font-bold">本次审计结论为未通过，但未返回结构化风险条目</div>
                <p className="mt-1 leading-relaxed">
                  {l3StreamMatchesActiveRecord ? '请展开上方「本次 AI 流式审计输出」，或点击' : '请点击'}
                  记录中的「查看报告原文」（或「打开原始报告」）逐条人工复核，再按报告建议改写原稿并重新运行审计。
                </p>
              </div>
            ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {/* Combination Inference Fingerprint Risks */}
              <div className="space-y-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3">
                <div className="flex items-center justify-between text-xs font-bold text-[var(--ink-primary)]">
                  <span>组合反推泄密风险</span>
                  <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                    {activeL3Record.fingerprintRisks?.length ?? 0} 项
                  </span>
                </div>
                {!activeL3Record.fingerprintRisks || activeL3Record.fingerprintRisks.length === 0 ? (
                  <div className="rounded border border-dashed border-emerald-200 bg-emerald-50/40 px-2.5 py-2 text-xs text-emerald-800">
                    ✓ 未发现可反推真实公司或内部系统的特征组合
                  </div>
                ) : (
                  activeL3Record.fingerprintRisks.map((risk, idx) => {
                    const sev = L3_SEVERITY_META[risk.severity];
                    return (
                      <div key={`fp-${idx}`} className={`rounded-lg border p-2.5 text-xs ${sev.cardClass}`}>
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${sev.badgeClass}`}>
                            {sev.label}
                          </span>
                          {risk.location && (
                            <span className="font-mono text-[10px] opacity-80">{risk.location}</span>
                          )}
                        </div>
                        <p className="mt-1.5 font-semibold">{risk.combination}</p>
                        <p className="mt-1 text-[11px] opacity-90">原因：{risk.reason}</p>
                        {risk.suggestion && (
                          <p className="mt-1 text-[11px] font-medium">建议：{risk.suggestion}</p>
                        )}
                        {renderL3RiskActions(resolveL3FingerprintTargets(risk.location))}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Cross-Script Fact Drift Risks */}
              <div className="space-y-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3">
                <div className="flex items-center justify-between text-xs font-bold text-[var(--ink-primary)]">
                  <span>长文 vs 口播跨稿口径漂移</span>
                  <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                    {activeL3Record.driftRisks?.length ?? 0} 项
                  </span>
                </div>
                {!activeL3Record.driftRisks || activeL3Record.driftRisks.length === 0 ? (
                  <div className="rounded border border-dashed border-emerald-200 bg-emerald-50/40 px-2.5 py-2 text-xs text-emerald-800">
                    ✓ 01-article.md 与 02-video-script.md 事实与限定条件口径一致
                  </div>
                ) : (
                  activeL3Record.driftRisks.map((risk, idx) => {
                    const sev = L3_SEVERITY_META[risk.severity];
                    return (
                      <div key={`drift-${idx}`} className={`rounded-lg border p-2.5 text-xs ${sev.cardClass}`}>
                        <div className="flex items-center justify-between gap-1.5">
                          <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${sev.badgeClass}`}>
                            {sev.label}
                          </span>
                        </div>
                        <div className="mt-1.5 space-y-1 rounded bg-white/75 p-2 font-mono text-[11px]">
                          <div>
                            <span className="font-bold">长文母稿：</span>
                            <span>{risk.articleClaim || '（未提及）'}</span>
                          </div>
                          <div>
                            <span className="font-bold">口播脚本：</span>
                            <span>{risk.scriptClaim || '（未提及）'}</span>
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] opacity-90">原因：{risk.reason}</p>
                        {risk.suggestion && (
                          <p className="mt-1 text-[11px] font-medium">建议：{risk.suggestion}</p>
                        )}
                        {renderL3RiskActions([articleRelPath, scriptRelPath])}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            )}

            {l3History.length > 1 && (
              <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-2.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                  <History className="h-3.5 w-3.5" />
                  <span>历史 Gate 3 审计记录（共 {l3History.length} 次）</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {l3History.map((item) => {
                    const selected = activeL3Record?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedL3HistoryId(item.id)}
                        className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] transition-colors ${
                          selected
                            ? 'border-[var(--accent-primary)]/45 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                            : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            item.passed ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                          }`}
                        />
                        <span className="font-mono">
                          {new Date(item.timestamp).toLocaleTimeString('zh-CN', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                        <span className="max-w-[180px] truncate">{item.summary}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          !l3Auditing && (
            <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3 text-xs text-[var(--ink-secondary)]">
              尚未运行 Gate 3 AI 语义审计。发布前点击上方「运行 Gate 3 AI 语义审计」，即可基于 <code>01-article.md</code>、<code>02-video-script.md</code> 与 <code>based_on</code> 口径边界做深度复核。
            </div>
          )
        )}
      </section>

      {/* 2. Local Redaction Config Guidance Banner (Missing or Invalid) */}
      {gate && (gate.configStatus === 'missing' || gate.configStatus === 'invalid') && (
        <section
          className={`rounded-xl border p-3.5 text-xs ${
            gate.configStatus === 'invalid'
              ? 'border-[#FECACA] bg-[#FEF2F2]/70 text-[#991B1B]'
              : 'border-amber-200 bg-amber-50/75 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <div className="font-bold">
                {gate.configStatus === 'missing'
                  ? '本机私有脱敏词典尚未配置（已自动启用内置安全扫描降级保护）'
                  : '本机私有脱敏词典格式异常（已自动降级为内置安全扫描保护）'}
              </div>
              <p className="leading-relaxed">{gate.configGuidance}</p>
              <div className="font-mono text-[11px] opacity-90">
                模板位置（KB 根目录）：<code>.kb/studio-redaction.example.json</code> → 本机私有路径：
                <code>.kb/studio-redaction.local.json</code>
              </div>
            </div>
          </div>
        </section>
      )}

      {auditError && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2 text-xs text-[#B91C1C]">
          {auditError}
        </div>
      )}

      {/* 3. Main Two-Pane Workbench: Left Annotated Document / Right Grouped Issues */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Pane (7 cols): Annotated Markdown / Code / Mermaid / YAML Visual Viewer */}
        <section
          ref={workbenchRef}
          className="flex flex-col rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] lg:col-span-7"
        >
          {/* File Switcher Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {documents.map((doc) => {
                const counts = fileCounts.get(doc.fileRelPath) ?? { block: 0, warn: 0, ok: 0 };
                const active = activeDoc?.fileRelPath === doc.fileRelPath;
                return (
                  <button
                    key={doc.fileRelPath}
                    type="button"
                    onClick={() => setActiveFileRelPath(doc.fileRelPath)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    } ${!doc.exists ? 'opacity-55' : ''}`}
                  >
                    <span className="font-mono">{doc.fileName}</span>
                    {counts.block > 0 && (
                      <span className="rounded bg-[#FEE2E2] px-1 py-0 font-mono text-[10px] font-bold text-[#B91C1C]">
                        {counts.block}
                      </span>
                    )}
                    {counts.warn > 0 && (
                      <span className="rounded bg-[#FEF3C7] px-1 py-0 font-mono text-[10px] font-bold text-[#92400E]">
                        {counts.warn}
                      </span>
                    )}
                    {counts.block === 0 && counts.warn === 0 && doc.exists && (
                      <span className="rounded bg-[#E7F6EC] px-1 py-0 font-mono text-[10px] font-bold text-[#136C3E]">
                        {counts.ok > 0 ? counts.ok : '✓'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyAnnotatedLines((v) => !v)}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  onlyAnnotatedLines
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
                }`}
              >
                {onlyAnnotatedLines ? '显示全文' : '只看高亮行'}
              </button>

              {activeDoc?.exists && (
                <button
                  type="button"
                  onClick={() => void openLocalFile(activeDoc.fileRelPath)}
                  title={`在本地 IDE 打开 ${activeDoc.fileRelPath}`}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--accent-primary)]/40 hover:text-[var(--accent-primary)]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>在 IDE 打开</span>
                </button>
              )}
            </div>
          </div>

          {/* Annotated Source Content */}
          <div className="max-h-[680px] overflow-auto p-3 font-mono text-xs">
            {!activeDoc ? (
              <div className="p-6 text-center text-[var(--ink-secondary)]">
                正在读取制作包文件内容…
              </div>
            ) : !activeDoc.exists ? (
              <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-6 text-center text-[var(--ink-secondary)]">
                制作包尚未创建 <code>{activeDoc.fileRelPath}</code>
              </div>
            ) : displayedLines.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-6 text-center text-[var(--ink-secondary)]">
                当前文件无命中高亮行（可切换「显示全文」浏览完整内容）。
              </div>
            ) : (
              <div className="divide-y divide-[var(--line-hairline)]/40 overflow-hidden rounded-lg border border-[var(--line-hairline)]">
                {displayedLines.map((lineEntry) => {
                  const lineAnns = activeLineAnnotations.get(lineEntry.lineNumber) ?? [];
                  const regionMeta = REGION_META[lineEntry.region];
                  const isDarkCode = lineEntry.region === 'code';
                  const rowKey = `${activeDoc.fileRelPath}:${lineEntry.lineNumber}`;
                  const isFocused = focusedKey.startsWith(`${rowKey}:`);

                  return (
                    <div
                      key={rowKey}
                      ref={(el) => {
                        if (el) lineRefs.current.set(rowKey, el);
                        else lineRefs.current.delete(rowKey);
                      }}
                      className={`flex items-start gap-2.5 px-2.5 py-1 leading-relaxed transition-colors ${
                        regionMeta.lineBgClass
                      } ${isFocused ? 'ring-2 ring-inset ring-[var(--accent-primary)]' : ''}`}
                    >
                      <span
                        className={`w-8 shrink-0 select-none text-right text-[10px] tabular-nums ${
                          isDarkCode ? 'text-slate-500' : 'text-slate-400'
                        }`}
                      >
                        {lineEntry.lineNumber}
                      </span>

                      <span
                        className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border px-1 py-0 text-[9px] font-medium ${regionMeta.badgeClass}`}
                      >
                        <RegionIcon region={lineEntry.region} />
                        <span className="hidden sm:inline">{regionMeta.label}</span>
                      </span>

                      <div className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                        {renderLineWithAnnotations(lineEntry.text, lineAnns, isDarkCode)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right Pane (5 cols): Severity-Grouped Issue List + One-Click IDE Open */}
        <section className="flex flex-col rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] lg:col-span-5">
          <div className="border-b border-[var(--line-hairline)] px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                安检问题清单（按严重级别分组）
              </h3>
              <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                {packet.dirRelPath}
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `全部 (${(gate?.gate1Hits.length ?? 0) + (gate?.gate2Findings.length ?? 0)})` },
                  { id: 'block', label: `L1 阻断 (${blockHits.length})` },
                  { id: 'warn', label: `待核验/告警 (${warnHits.length + unverifiedFindings.length})` },
                  { id: 'passed', label: `已放行口径 (${passedFindings.length})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setIssueFilter(chip.id)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    issueFilter === chip.id
                      ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[680px] space-y-4 overflow-auto p-4">
            {/* Group 1: L1 Red Blockers */}
            {showBlockGroup && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[#B91C1C]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4" />
                    <span>L1 红灯阻断项（{blockHits.length}）</span>
                  </span>
                </div>
                {blockHits.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-emerald-200 bg-emerald-50/40 px-3 py-2 text-xs text-emerald-800">
                    ✓ 未发现显性敏感词、密钥、内网域名或绝对路径泄漏
                  </div>
                ) : (
                  blockHits.map((hit) => (
                    <div
                      key={hit.id}
                      className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/75 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-[#DC2626] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                            阻断
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${REGION_META[hit.region].badgeClass}`}
                          >
                            {REGION_META[hit.region].label}
                          </span>
                          <span className="font-semibold text-[#991B1B]">
                            {hit.label ?? hit.ruleKind}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#B91C1C]">
                          {hit.fileRelPath.split('/').pop()}:L{hit.line}
                        </span>
                      </div>

                      <div className="mt-1.5 rounded bg-white/85 px-2 py-1 font-mono text-[11px] text-[#7F1D1D]">
                        命中：<span className="font-bold">{hit.matchedText}</span>
                        <div className="mt-0.5 truncate text-[10px] text-slate-600">
                          {hit.snippet}
                        </div>
                      </div>

                      {hit.suggestion && (
                        <p className="mt-1.5 text-[11px] font-medium text-[#991B1B]">
                          {hit.suggestion}
                        </p>
                      )}

                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => jumpToLocation(hit.fileRelPath, hit.line, hit.id)}
                          className="rounded border border-[#FECACA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#991B1B] hover:bg-red-50"
                        >
                          定位原文
                        </button>
                        <button
                          type="button"
                          onClick={() => void openLocalFile(hit.fileRelPath)}
                          className="inline-flex items-center gap-1 rounded border border-[#FECACA] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#991B1B] hover:bg-red-50"
                        >
                          <FolderOpen className="h-3 w-3" />
                          <span>在 IDE 打开</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Group 2: Yellow Warnings (Gate 2 Unverified + Gate 1 Warn + Broken based_on) */}
            {showWarnGroup && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[#92400E]">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" />
                    <span>
                      黄灯待核验口径与告警（
                      {unverifiedFindings.length +
                        warnHits.length +
                        packet.brokenBasedOn.length +
                        (gate?.summary.hasUpstreamDrift ? 1 : 0)}
                      ）
                    </span>
                  </span>
                </div>

                {gate?.summary.hasUpstreamDrift && (
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                    <div className="font-semibold">
                      上游长文资产已变更待同步（影响分镜：
                      {packet.storyboard?.driftedSceneIds.join('、') || '见导演台'}）
                    </div>
                    <p className="mt-1 text-[11px]">
                      请前往「长文→视频导演台」核对对应分镜并更新脚本或确认资产同步，安检门将恢复绿灯放行。
                    </p>
                  </div>
                )}

                {packet.brokenBasedOn.length > 0 && (
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                    <div className="font-semibold">
                      based_on 存在 {packet.brokenBasedOn.length} 处断链（无法完成溯源对齐）
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px]">
                      {packet.brokenBasedOn.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => void openLocalFile(packet.briefRelPath)}
                      className="mt-2 inline-flex items-center gap-1 rounded border border-[#FDE68A] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#92400E]"
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>在 IDE 打开 00-brief.md</span>
                    </button>
                  </div>
                )}

                {warnHits.map((hit) => (
                  <div
                    key={hit.id}
                    className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{hit.label ?? 'L1 告警'}</span>
                      <span className="font-mono text-[11px]">
                        {hit.fileRelPath.split('/').pop()}:L{hit.line}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px]">{hit.snippet}</p>
                    {hit.suggestion && <p className="mt-1 text-[11px] font-medium">{hit.suggestion}</p>}
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => jumpToLocation(hit.fileRelPath, hit.line, hit.id)}
                        className="rounded border border-[#FDE68A] bg-white px-2 py-0.5 text-[11px]"
                      >
                        定位原文
                      </button>
                      <button
                        type="button"
                        onClick={() => void openLocalFile(hit.fileRelPath)}
                        className="inline-flex items-center gap-1 rounded border border-[#FDE68A] bg-white px-2 py-0.5 text-[11px] font-semibold"
                      >
                        <FolderOpen className="h-3 w-3" />
                        <span>在 IDE 打开</span>
                      </button>
                    </div>
                  </div>
                ))}

                {unverifiedFindings.length === 0 &&
                warnHits.length === 0 &&
                packet.brokenBasedOn.length === 0 &&
                !gate?.summary.hasUpstreamDrift ? (
                  <div className="rounded-lg border border-dashed border-emerald-200 bg-emerald-50/40 px-3 py-2 text-xs text-emerald-800">
                    ✓ 所有量化数字与核心结论均有据可查或已泛化处理
                  </div>
                ) : (
                  unverifiedFindings.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-[#D97706] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                            悬空无出处
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${REGION_META[f.region].badgeClass}`}
                          >
                            {REGION_META[f.region].label}
                          </span>
                          {f.catalogTier && (
                            <span className="rounded bg-[#FEE2E2] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#B91C1C]">
                              Tier {f.catalogTier}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px]">
                          {f.fileRelPath.split('/').pop()}:L{f.line}
                        </span>
                      </div>

                      <div className="mt-1.5 rounded bg-white/80 px-2 py-1 font-mono text-[11px]">
                        提取口径：<span className="font-bold">{f.matchedText}</span>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed">{f.reason}</p>

                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => jumpToLocation(f.fileRelPath, f.line, f.id)}
                          className="rounded border border-[#FDE68A] bg-white px-2 py-0.5 text-[11px] font-medium hover:bg-amber-50"
                        >
                          定位原文
                        </button>
                        <button
                          type="button"
                          onClick={() => void openLocalFile(f.fileRelPath)}
                          className="inline-flex items-center gap-1 rounded border border-[#FDE68A] bg-white px-2 py-0.5 text-[11px] font-semibold hover:bg-amber-50"
                        >
                          <FolderOpen className="h-3 w-3" />
                          <span>在 IDE 打开</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Group 3: Passed Provenance (Verified / Generalized / External) */}
            {showPassedGroup && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[#136C3E]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" />
                    <span>L2 已对齐与泛化口径（{passedFindings.length}）</span>
                  </span>
                </div>
                {passedFindings.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--ink-secondary)]">
                    当前文稿未检测到量化数字或外部引用条目。
                  </div>
                ) : (
                  passedFindings.map((f) => {
                    const meta = GATE2_CLASS_META[f.classification];
                    return (
                      <div
                        key={f.id}
                        className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>{meta.label}</span>
                            </span>
                            <span className="font-mono font-semibold text-[var(--ink-primary)]">
                              {f.matchedText}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                            {f.fileRelPath.split('/').pop()}:L{f.line}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">{f.reason}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => jumpToLocation(f.fileRelPath, f.line, f.id)}
                            className="rounded border border-[var(--line-hairline)] bg-white px-2 py-0.5 text-[11px] text-[var(--ink-primary)] hover:border-[var(--accent-primary)]/40"
                          >
                            定位原文
                          </button>
                          <button
                            type="button"
                            onClick={() => void openLocalFile(f.fileRelPath)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--line-hairline)] bg-white px-2 py-0.5 text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                          >
                            <FolderOpen className="h-3 w-3" />
                            <span>IDE 打开</span>
                          </button>
                          {f.externalUrl && (
                            <a
                              href={f.externalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-indigo-700 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>外链</span>
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
