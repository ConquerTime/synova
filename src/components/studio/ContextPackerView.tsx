'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileCode2,
  FilePlus2,
  GitBranch,
  Info,
  Package,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { LAYER_META } from '@/lib/kb/ui-meta';
import { packStudioContext, StudioPackApiError } from '@/lib/studio/client-api';
import {
  REDACTION_PROFILE_META,
  type ProjectPolicyKind,
  type RedactionConfigStatusInfo,
  type RedactionProfile,
  type StudioKbDocRef,
  type StudioPackPolicyCheck,
  type StudioPackResponse,
  type StudioTrack,
} from '@/lib/studio/types';

export interface ContextPackerViewProps {
  kbDocs: StudioKbDocRef[];
  preselectedDocIds: string[];
  packerSourceLabel: string;
  redactionConfigStatus?: RedactionConfigStatusInfo;
  onPreselectedChange: (docIds: string[]) => void;
  onPacketCreated: (slug: string, targetTab?: 'gate' | 'director') => void | Promise<void>;
}

type LayerFilter = 'all' | 'wiki' | 'self' | 'sources';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;

const POLICY_BADGE_META: Record<
  ProjectPolicyKind,
  { label: string; badgeClass: string; hint: string }
> = {
  forbid: {
    label: '禁止公开',
    badgeClass: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
    hint: 'project_policies=forbid · 默认阻断导出',
  },
  abstract_only: {
    label: '仅限抽象架构',
    badgeClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
    hint: 'project_policies=abstract_only · 自动剥离私有段落并应用代号替换',
  },
  public: {
    label: '可公开',
    badgeClass: 'border-[#B7E4C7] bg-[#ECFDF5] text-[#136C3E]',
    hint: 'project_policies=public · 可直接引用',
  },
};

const PROFILE_DESC: Record<RedactionProfile, string> = {
  strict: '剥离私有段落与标注章节 + 应用 alias_map + 兜底脱敏禁用词/密钥/路径',
  generalized: '剥离私有标记 + 应用 alias_map 泛化代号，保留通用工程描述',
  public: '仍强制拦截 forbid 与私有标记，保留公开技术名词与项目名',
};

function suggestSlugFromDocIds(docIds: string[]): string {
  const ym = new Date().toISOString().slice(0, 7);
  const first = docIds[0];
  if (!first) return `${ym}-new-topic`;
  const base = first.split('/').pop() ?? first;
  const cleaned = base
    .toLowerCase()
    .replace(/^\d+-/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned ? `${ym}-${cleaned}` : `${ym}-new-topic`;
}

export function ContextPackerView({
  kbDocs,
  preselectedDocIds,
  packerSourceLabel,
  redactionConfigStatus,
  onPreselectedChange,
  onPacketCreated,
}: ContextPackerViewProps) {
  const packableDocs = useMemo(
    () =>
      kbDocs.filter(
        (d) => d.layer === 'wiki' || d.layer === 'self' || d.layer === 'sources'
      ),
    [kbDocs]
  );

  const docsById = useMemo(
    () => new Map(packableDocs.map((d) => [d.id, d])),
    [packableDocs]
  );

  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyRiskDocs, setOnlyRiskDocs] = useState(false);

  const [slug, setSlug] = useState(() => suggestSlugFromDocIds(preselectedDocIds));
  const [slugDirty, setSlugDirty] = useState(false);
  const [title, setTitle] = useState('');
  const [redactionProfile, setRedactionProfile] = useState<RedactionProfile>('strict');
  const [tracks, setTracks] = useState<StudioTrack[]>(['video']);
  const [stripForbidden, setStripForbidden] = useState(false);

  const [runningAction, setRunningAction] = useState<'pack' | 'create' | null>(null);
  const [packResult, setPackResult] = useState<StudioPackResponse | null>(null);
  const [blockedPayload, setBlockedPayload] = useState<{
    message: string;
    blockedDocs: StudioPackPolicyCheck[];
    warnings: string[];
    lastCreatePacket: boolean;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedMode, setCopiedMode] = useState<'pack' | 'brief' | null>(null);
  const [previewTab, setPreviewTab] = useState<'pack' | 'brief'>('pack');

  useEffect(() => {
    if (!slugDirty && preselectedDocIds.length > 0) {
      setSlug(suggestSlugFromDocIds(preselectedDocIds));
    }
  }, [preselectedDocIds, slugDirty]);

  const layerCounts = useMemo(() => {
    const counts = { all: packableDocs.length, wiki: 0, self: 0, sources: 0 };
    for (const d of packableDocs) {
      if (d.layer === 'wiki') counts.wiki++;
      else if (d.layer === 'self') counts.self++;
      else if (d.layer === 'sources') counts.sources++;
    }
    return counts;
  }, [packableDocs]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return packableDocs.filter((doc) => {
      if (layerFilter !== 'all' && doc.layer !== layerFilter) return false;
      if (
        onlyRiskDocs &&
        doc.projectPolicy?.policy !== 'forbid' &&
        doc.projectPolicy?.policy !== 'abstract_only'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.relPath.toLowerCase().includes(q) ||
        doc.domain.toLowerCase().includes(q) ||
        doc.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [packableDocs, layerFilter, onlyRiskDocs, searchQuery]);

  const selectedSet = useMemo(() => new Set(preselectedDocIds), [preselectedDocIds]);

  const selectedRiskStats = useMemo(() => {
    let forbidCount = 0;
    let abstractCount = 0;
    let mermaidTotal = 0;
    let codeTotal = 0;
    for (const id of preselectedDocIds) {
      const doc = docsById.get(id);
      if (!doc) continue;
      mermaidTotal += doc.mermaidCount;
      codeTotal += doc.codeBlockCount;
      if (doc.projectPolicy?.policy === 'forbid') forbidCount++;
      else if (doc.projectPolicy?.policy === 'abstract_only') abstractCount++;
    }
    return { forbidCount, abstractCount, mermaidTotal, codeTotal };
  }, [preselectedDocIds, docsById]);

  const slugValid = SLUG_RE.test(slug.trim());

  const toggleDocSelection = useCallback(
    (docId: string) => {
      if (selectedSet.has(docId)) {
        onPreselectedChange(preselectedDocIds.filter((id) => id !== docId));
      } else {
        onPreselectedChange([...preselectedDocIds, docId]);
      }
    },
    [onPreselectedChange, preselectedDocIds, selectedSet]
  );

  const toggleTrack = useCallback((track: StudioTrack) => {
    setTracks((prev) => {
      if (prev.includes(track)) {
        const next = prev.filter((t) => t !== track);
        return next.length > 0 ? next : prev;
      }
      return [...prev, track];
    });
  }, []);

  const executePack = useCallback(
    async (opts: { createPacket: boolean; forceStripForbidden?: boolean }) => {
      const trimmedSlug = slug.trim();
      if (!SLUG_RE.test(trimmedSlug)) {
        setErrorMsg('请输入合法的制作包 slug（仅限小写字母、数字与连字符 -，如 2026-12-agent-memory）');
        return;
      }
      if (preselectedDocIds.length === 0) {
        setErrorMsg('请先在左侧素材选择器中至少勾选 1 篇知识库文档');
        return;
      }

      setRunningAction(opts.createPacket ? 'create' : 'pack');
      setErrorMsg('');
      setBlockedPayload(null);

      try {
        const res = await packStudioContext({
          slug: trimmedSlug,
          title: title.trim() || undefined,
          docIds: preselectedDocIds,
          redactionProfile,
          tracks,
          createPacket: opts.createPacket,
          stripForbidden: opts.forceStripForbidden ?? stripForbidden,
        });
        setPackResult(res);
        setPreviewTab(opts.createPacket ? 'brief' : 'pack');
        if (opts.createPacket && res.createdRelPath) {
          await onPacketCreated(res.slug);
        }
      } catch (err) {
        if (err instanceof StudioPackApiError && err.status === 409 && err.data?.blocked) {
          setBlockedPayload({
            message: err.message,
            blockedDocs: err.data.blockedDocs ?? [],
            warnings: err.data.warnings ?? [],
            lastCreatePacket: opts.createPacket,
          });
          setPackResult(null);
        } else {
          setErrorMsg(err instanceof Error ? err.message : '执行 Gate 0 预脱敏组包失败');
        }
      } finally {
        setRunningAction(null);
      }
    },
    [
      onPacketCreated,
      preselectedDocIds,
      redactionProfile,
      slug,
      stripForbidden,
      title,
      tracks,
    ]
  );

  const handleCopy = useCallback(async (text: string, mode: 'pack' | 'brief') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode((prev) => (prev === mode ? null : prev)), 2200);
    } catch {
      setErrorMsg('浏览器剪贴板写入受限，请直接选中下方文本框内容复制');
    }
  }, []);

  return (
    <div className="space-y-5">
      {/* Header & Redaction Config Banner */}
      <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Package className="h-4 w-4 text-[var(--accent-primary)]" />
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                预脱敏组包台（Gate 0 · Pre-Send Context Packer）
              </h2>
              {redactionConfigStatus && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium ${
                    redactionConfigStatus.status === 'loaded'
                      ? 'border-[#B7E4C7] bg-[#ECFDF5] text-[#136C3E]'
                      : 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                  }`}
                >
                  {redactionConfigStatus.status === 'loaded' ? (
                    <ShieldCheck className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  <span>
                    {redactionConfigStatus.status === 'loaded'
                      ? `脱敏词典已加载 (${redactionConfigStatus.loadedTermCount} 词 / ${redactionConfigStatus.loadedPatternCount} 正则)`
                      : redactionConfigStatus.status === 'missing'
                        ? '未配置本机脱敏词典（内置红线兜底）'
                        : '脱敏词典部分异常（已降级兜底）'}
                  </span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--ink-secondary)]">
              {packerSourceLabel
                ? `已从选题雷达带入「${packerSourceLabel}」的预选素材；可继续增删 wiki / self / sources 文档并执行 Gate 0 预脱敏。`
                : '从 wiki / self / sources 多选知识库素材，按 project_policies 拦截或剥离私有受限段落并应用 alias_map 替换，安全喂给 AI 写稿或初始化 studio/<slug>/00-brief.md。'}
            </p>
          </div>

          {preselectedDocIds.length > 0 && (
            <button
              type="button"
              onClick={() => onPreselectedChange([])}
              className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              清空已选 ({preselectedDocIds.length})
            </button>
          )}
        </div>

        {redactionConfigStatus && redactionConfigStatus.status !== 'loaded' && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="leading-relaxed">{redactionConfigStatus.guidance}</p>
          </div>
        )}
      </section>

      {/* Main 2-Column Workspace: Left Picker, Right Config + Output */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Multi-Select Filterable Document Picker */}
        <section className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              1. 选择知识库素材（wiki / self / sources）
            </h3>
            <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
              已选 {preselectedDocIds.length} 篇 · {selectedRiskStats.mermaidTotal} Mermaid ·{' '}
              {selectedRiskStats.codeTotal} 代码块
            </span>
          </div>

          {/* Selected Chips Summary */}
          {preselectedDocIds.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-2.5">
              {preselectedDocIds.map((docId) => {
                const doc = docsById.get(docId);
                const policy = doc?.projectPolicy?.policy;
                return (
                  <span
                    key={docId}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${
                      policy === 'forbid'
                        ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                        : policy === 'abstract_only'
                          ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                          : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)]'
                    }`}
                  >
                    <span className="max-w-[200px] truncate font-medium">
                      {doc?.title ?? docId}
                    </span>
                    {policy && (
                      <span className="text-[10px] opacity-80">
                        ({POLICY_BADGE_META[policy].label})
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleDocSelection(docId)}
                      title="移出素材"
                      className="rounded p-0.5 hover:bg-black/5"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs text-[var(--ink-secondary)]">
              尚未勾选素材，请在下方列表中点选需要的文档（或从「选题雷达」一键带入）。
            </div>
          )}

          {/* Layer Tabs + Search + Risk Filter */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `全部 (${layerCounts.all})` },
                  { id: 'wiki', label: `Wiki (${layerCounts.wiki})` },
                  { id: 'self', label: `Self (${layerCounts.self})` },
                  { id: 'sources', label: `Sources (${layerCounts.sources})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLayerFilter(tab.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    layerFilter === tab.id
                      ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setOnlyRiskDocs((v) => !v)}
                className={`ml-auto rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  onlyRiskDocs
                    ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                    : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                仅看受限策略
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--ink-secondary)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="按标题、路径、领域或标签过滤素材…"
                className="w-full rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </div>
          </div>

          {/* Document List */}
          <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
            {filteredDocs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--line-hairline)] p-6 text-center text-xs text-[var(--ink-secondary)]">
                当前筛选条件下无匹配文档。
              </div>
            ) : (
              filteredDocs.map((doc) => {
                const checked = selectedSet.has(doc.id);
                const pol = doc.projectPolicy;
                const polMeta = pol ? POLICY_BADGE_META[pol.policy] : null;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => toggleDocSelection(doc.id)}
                    className={`flex w-full items-start gap-2.5 rounded-lg border p-3 text-left transition ${
                      checked
                        ? 'border-[var(--accent-primary)]/50 bg-[var(--accent-soft)]/50'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]/45 hover:border-slate-300 hover:bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${LAYER_META[doc.layer].badgeClass}`}
                        >
                          {LAYER_META[doc.layer].shortLabel}
                        </span>
                        <span className="truncate text-xs font-semibold text-[var(--ink-primary)]">
                          {doc.title}
                        </span>
                        {polMeta && (
                          <span
                            title={pol?.reason || polMeta.hint}
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${polMeta.badgeClass}`}
                          >
                            {polMeta.label}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ink-secondary)]">
                        <span className="truncate">{doc.relPath}</span>
                        <span>· {doc.wordCount} 字</span>
                        <span className="inline-flex items-center gap-0.5">
                          <GitBranch className="h-3 w-3" />
                          <span>Mermaid {doc.mermaidCount}</span>
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <Code2 className="h-3 w-3" />
                          <span>代码 {doc.codeBlockCount}</span>
                        </span>
                      </div>

                      {pol?.reason && (
                        <div className="mt-1 text-[11px] text-[#92400E]">{pol.reason}</div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Configuration & Gate 0 Output */}
        <section className="space-y-4 lg:col-span-6">
          {/* Configuration Card */}
          <div className="space-y-4 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              2. 配置制作包参数与脱敏档位
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label
                    htmlFor="studio-pack-slug"
                    className="text-xs font-semibold text-[var(--ink-primary)]"
                  >
                    目标 slug
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setSlugDirty(false);
                      setSlug(suggestSlugFromDocIds(preselectedDocIds));
                    }}
                    className="text-[11px] text-[var(--accent-primary)] hover:underline"
                  >
                    按素材重算
                  </button>
                </div>
                <input
                  id="studio-pack-slug"
                  type="text"
                  value={slug}
                  onChange={(e) => {
                    setSlugDirty(true);
                    setSlug(e.target.value);
                  }}
                  placeholder="2026-12-agent-memory"
                  className={`w-full rounded-lg border px-3 py-1.5 font-mono text-xs focus:outline-none ${
                    slugValid
                      ? 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:border-[var(--accent-primary)]'
                      : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
                  }`}
                />
                <p className="mt-1 font-mono text-[10px] text-[var(--ink-secondary)]">
                  目标目录：studio/{slug.trim() || '<slug>'}/00-brief.md
                </p>
              </div>

              <div>
                <label
                  htmlFor="studio-pack-title"
                  className="mb-1 block text-xs font-semibold text-[var(--ink-primary)]"
                >
                  制作包标题（可选）
                </label>
                <input
                  id="studio-pack-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="留空则沿用首篇已脱敏文档标题"
                  className="w-full rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>
            </div>

            {/* Redaction Profile Selector */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--ink-primary)]">
                脱敏档位（redaction_profile）
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(['strict', 'generalized', 'public'] as const).map((profile) => {
                  const active = redactionProfile === profile;
                  const meta = REDACTION_PROFILE_META[profile];
                  return (
                    <button
                      key={profile}
                      type="button"
                      onClick={() => setRedactionProfile(profile)}
                      className={`rounded-lg border p-2.5 text-left transition ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/50'
                          : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]/50 hover:bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <p className="mt-1.5 text-[11px] leading-snug text-[var(--ink-secondary)]">
                        {PROFILE_DESC[profile]}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Workspace Tracks + Strip Forbidden Option */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line-hairline)] pt-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-[var(--ink-primary)]">交付轨道：</span>
                {(
                  [
                    { id: 'video', label: 'video（长文→编程动画/口播）' },
                    { id: 'demo', label: 'demo（配套代码仓）' },
                  ] as const
                ).map((t) => {
                  const active = tracks.includes(t.id);
                  return (
                    <label key={t.id} className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleTrack(t.id)}
                        className="rounded border-slate-300"
                      />
                      <span className="text-[var(--ink-secondary)]">{t.label}</span>
                    </label>
                  );
                })}
              </div>

              {selectedRiskStats.forbidCount > 0 && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#B91C1C]">
                  <input
                    type="checkbox"
                    checked={stripForbidden}
                    onChange={(e) => setStripForbidden(e.target.checked)}
                    className="rounded border-red-300"
                  />
                  <span>自动剥离禁止公开文档 ({selectedRiskStats.forbidCount})</span>
                </label>
              )}
            </div>

            {/* Selected Risk Pre-Flight Warning */}
            {selectedRiskStats.forbidCount > 0 && !stripForbidden && (
              <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>
                  当前预选包含 <strong>{selectedRiskStats.forbidCount}</strong> 篇标记为「禁止公开
                  (forbid)」的文档：默认将触发 409 阻断以防止内部原文泄露；如需保留其余素材，可勾选「自动剥离禁止公开文档」或移出该文档。
                </span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={runningAction !== null || preselectedDocIds.length === 0 || !slugValid}
                onClick={() => void executePack({ createPacket: false })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {runningAction === 'pack' ? '组包脱敏中…' : '生成 Gate 0 脱敏上下文包'}
                </span>
              </button>

              <button
                type="button"
                disabled={runningAction !== null || preselectedDocIds.length === 0 || !slugValid}
                onClick={() => void executePack({ createPacket: true })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink-primary)] px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>
                  {runningAction === 'create'
                    ? '原子写入中…'
                    : `一键初始化 studio/${slug.trim() || '<slug>'}/00-brief.md`}
                </span>
              </button>
            </div>
          </div>

          {/* 409 Policy Block Alert */}
          {blockedPayload && (
            <div className="space-y-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                <div className="space-y-1">
                  <div className="font-bold">Gate 0 策略阻断 (409)：已防止涉密原文外泄</div>
                  <p>{blockedPayload.message}</p>
                </div>
              </div>

              {blockedPayload.blockedDocs.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-[#FECACA] bg-white/80 p-2.5">
                  {blockedPayload.blockedDocs.map((d) => (
                    <li key={d.docId} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold">{d.relPath}</span>
                      <span className="text-[11px] text-[#B91C1C]">
                        {d.policy} · {d.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStripForbidden(true);
                    void executePack({
                      createPacket: blockedPayload.lastCreatePacket,
                      forceStripForbidden: true,
                    });
                  }}
                  className="rounded-lg bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#B91C1C]"
                >
                  剥离禁止公开文档并重新{blockedPayload.lastCreatePacket ? '初始化' : '组包'}
                </button>
              </div>
            </div>
          )}

          {/* Non-Policy Error Alert */}
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Pack / Init Result Panel */}
          {packResult && (
            <div className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
              {packResult.createdRelPath && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#B7E4C7] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#065F46]">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A34A]" />
                    <span>
                      已原子写入 <code className="font-mono font-semibold">{packResult.createdRelPath}</code>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void onPacketCreated(packResult.slug, 'gate')}
                      className="rounded-md border border-[#16A34A]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#136C3E] hover:bg-emerald-50"
                    >
                      前往安检门 (Gate)
                    </button>
                    <button
                      type="button"
                      onClick={() => void onPacketCreated(packResult.slug, 'director')}
                      className="rounded-md bg-[#136C3E] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                    >
                      前往导演台 (Director)
                    </button>
                  </div>
                </div>
              )}

              {/* Warnings */}
              {packResult.warnings.length > 0 && (
                <div className="space-y-1 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>策略与脱敏提示 ({packResult.warnings.length})</span>
                  </div>
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                    {packResult.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Redaction Summary */}
              <div className="space-y-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ink-primary)]">
                    脱敏替换与策略摘要
                  </span>
                  <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                    代号替换 {packResult.appliedAliases.length} 类 · 剥离私有块{' '}
                    {packResult.docs.reduce((acc, d) => acc + d.strippedPrivateBlocks, 0)} 处 · 兜底脱敏{' '}
                    {packResult.docs.reduce((acc, d) => acc + d.maskedTermsCount, 0)} 处
                  </span>
                </div>

                {packResult.appliedAliases.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {packResult.appliedAliases.map((a) => (
                      <span
                        key={a.original}
                        className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-sky-900"
                      >
                        {a.original} → {a.replacement} ×{a.count}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {packResult.policyChecks.map((pc) => (
                    <span
                      key={pc.docId}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                        pc.action === 'stripped'
                          ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                          : pc.policy === 'abstract_only'
                            ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                            : 'border-[#B7E4C7] bg-[#ECFDF5] text-[#136C3E]'
                      }`}
                    >
                      {pc.relPath}: {pc.policy} ({pc.action})
                    </span>
                  ))}
                </div>
              </div>

              {/* Preview Switcher + Copy Button */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('pack')}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                      previewTab === 'pack'
                        ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    Gate 0 脱敏上下文包
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('brief')}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                      previewTab === 'brief'
                        ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span>00-brief.md 骨架</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      previewTab === 'pack'
                        ? packResult.contextPackMarkdown
                        : packResult.briefMarkdown,
                      previewTab
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:border-blue-300 hover:bg-blue-50/40"
                >
                  {copiedMode === previewTab ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                      <span className="text-[#136C3E]">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>
                        一键复制{previewTab === 'pack' ? '脱敏上下文包' : ' 00-brief.md'}
                      </span>
                    </>
                  )}
                </button>
              </div>

              <textarea
                readOnly
                value={
                  previewTab === 'pack'
                    ? packResult.contextPackMarkdown
                    : packResult.briefMarkdown
                }
                rows={14}
                className="w-full rounded-lg border border-[var(--line-hairline)] bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none"
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
