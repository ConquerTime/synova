'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  FileText,
  Film,
  FolderGit2,
  GitBranch,
  HardDrive,
  MessageSquarePlus,
  Pencil,
  Plus,
  Rocket,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { docHref, LAYER_META } from '@/lib/kb/ui-meta';
import { postStudioState } from '@/lib/studio/client-api';
import { formatSeconds } from '@/lib/studio/utils';
import {
  isValidHttpUrl,
  STUDIO_DRIFT_META,
  STUDIO_FLYWHEEL_KIND_META,
  STUDIO_PUBLISH_CHANNEL_STATUSES,
  STUDIO_PUBLISH_CHANNELS,
  STUDIO_PUBLISH_STATUS_META,
  STUDIO_STAGE_META,
  type StudioFlywheelItem,
  type StudioFlywheelKind,
  type StudioKbDocRef,
  type StudioPacketState,
  type StudioPacketSummary,
  type StudioPublishChannelRecord,
  type StudioPublishChannelStatus,
  type StudioStateFile,
} from '@/lib/studio/types';

export interface PipelineFlywheelViewProps {
  packets: StudioPacketSummary[];
  selectedPacket: StudioPacketSummary | null;
  kbDocs: StudioKbDocRef[];
  stateFile: StudioStateFile;
  onSelectPacket: (slug: string, targetTab?: 'gate' | 'director' | 'pipeline') => void;
  onStateUpdated: (notice?: string) => void | Promise<void>;
}

const VALID_CHANNEL_STATUSES = new Set<StudioPublishChannelStatus>(STUDIO_PUBLISH_CHANNEL_STATUSES);

function normalizeChannelStatus(
  rawStatus: string | undefined,
  hasFallbackUrl: boolean
): StudioPublishChannelStatus {
  if (rawStatus === 'draft') return 'drafting';
  if (rawStatus && VALID_CHANNEL_STATUSES.has(rawStatus as StudioPublishChannelStatus)) {
    return rawStatus as StudioPublishChannelStatus;
  }
  return hasFallbackUrl ? 'published' : 'planned';
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function renderAnimationBadge(packet: StudioPacketSummary) {
  const ws = packet.workspaceStatus;
  if (!ws || !ws.mounted || ws.driftState === 'unmounted') {
    const meta = STUDIO_DRIFT_META.unmounted;
    return (
      <div className="space-y-1">
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.compactBadgeClass}`}
        >
          <HardDrive className="h-3 w-3" />
          <span>{meta.compactLabel}</span>
        </span>
      </div>
    );
  }

  if (ws.previewVideoAvailable) {
    const readyMeta = STUDIO_DRIFT_META['up-to-date'];
    return (
      <div className="space-y-1">
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${readyMeta.compactBadgeClass}`}
        >
          <Film className="h-3 w-3" />
          <span>{readyMeta.compactLabel}</span>
        </span>
        {ws.previewVideoRelPath && (
          <div className="truncate font-mono text-[10px] text-[var(--ink-secondary)]">
            {ws.previewVideoRelPath}
          </div>
        )}
        {ws.driftState === 'render-stale' && (
          <div className="text-[10px] text-amber-700">render-manifest 待重渲染</div>
        )}
      </div>
    );
  }

  const meta = STUDIO_DRIFT_META[ws.driftState];
  const Icon =
    ws.driftState === 'render-stale' || ws.driftState === 'script-drifted'
      ? AlertTriangle
      : ws.driftState === 'synced' || ws.driftState === 'up-to-date'
        ? CheckCircle2
        : HardDrive;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.compactBadgeClass}`}
    >
      <Icon className="h-3 w-3" />
      <span>{meta.compactLabel}</span>
    </span>
  );
}

interface ChannelEditorRowProps {
  slug: string;
  channelKey: string;
  label: string;
  placeholder: string;
  record?: StudioPublishChannelRecord;
  briefUrl?: string;
  onSaved: (notice: string) => void | Promise<void>;
}

function ChannelEditorRow({
  slug,
  channelKey,
  label,
  placeholder,
  record,
  briefUrl,
  onSaved,
}: ChannelEditorRowProps) {
  const effectiveBriefUrl = briefUrl && isValidHttpUrl(briefUrl) ? briefUrl.trim() : '';
  const initialStatus = normalizeChannelStatus(record?.status, Boolean(effectiveBriefUrl));
  const initialUrl = record?.url ?? effectiveBriefUrl ?? '';
  const initialNotes = record?.notes ?? '';

  const [status, setStatus] = useState<StudioPublishChannelStatus>(initialStatus);
  const [url, setUrl] = useState<string>(initialUrl);
  const [notes, setNotes] = useState<string>(initialNotes);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setStatus(initialStatus);
    setUrl(initialUrl);
    setNotes(initialNotes);
    setErrorMsg('');
  }, [slug, channelKey, initialStatus, initialUrl, initialNotes]);

  const trimmedUrl = url.trim();
  const urlInvalid = trimmedUrl !== '' && !isValidHttpUrl(trimmedUrl);
  const isDirty =
    status !== initialStatus ||
    trimmedUrl !== initialUrl.trim() ||
    notes.trim() !== initialNotes.trim();
  const statusMeta = STUDIO_PUBLISH_STATUS_META[status];

  const handleSave = async () => {
    if (urlInvalid) {
      setErrorMsg('外链必须以 http:// 或 https:// 开头，禁止填写本地路径');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await postStudioState({
        action: 'update_publish_channel',
        slug,
        channel: channelKey,
        status,
        url: trimmedUrl,
        notes: notes.trim(),
      });
      await onSaved(`已保存 ${label} 发布状态`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '保存渠道状态失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/70 p-3">
      <div className="grid grid-cols-1 items-start gap-2.5 lg:grid-cols-12">
        {/* Channel identity & current badge */}
        <div className="flex items-center justify-between gap-2 lg:col-span-3 lg:flex-col lg:items-start">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-[var(--ink-primary)]">{label}</span>
              <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                {channelKey}
              </code>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
              {record?.publishedAt && (
                <span className="font-mono text-[10px] text-[var(--ink-secondary)]">
                  {formatShortDate(record.publishedAt)}
                </span>
              )}
              {!record && effectiveBriefUrl && (
                <span className="text-[10px] text-sky-700">源自 00-brief</span>
              )}
            </div>
          </div>
        </div>

        {/* Status dropdown */}
        <div className="lg:col-span-2">
          <select
            aria-label={`${label} 状态`}
            value={status}
            onChange={(e) => setStatus(e.target.value as StudioPublishChannelStatus)}
            className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            {(Object.keys(STUDIO_PUBLISH_STATUS_META) as StudioPublishChannelStatus[]).map((key) => (
              <option key={key} value={key}>
                {STUDIO_PUBLISH_STATUS_META[key].label}
              </option>
            ))}
          </select>
        </div>

        {/* Public HTTPS URL */}
        <div className="lg:col-span-4">
          <div className="flex items-center gap-1.5">
            <input
              type="url"
              aria-label={`${label} 公开链接`}
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={placeholder}
              className={`w-full rounded-md border bg-white px-2.5 py-1.5 font-mono text-xs text-[var(--ink-primary)] focus:outline-none ${
                urlInvalid
                  ? 'border-rose-400 focus:border-rose-500'
                  : 'border-[var(--line-hairline)] focus:border-[var(--accent-primary)]'
              }`}
            />
            {trimmedUrl && !urlInvalid && (
              <a
                href={trimmedUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="在新标签页打开公开链接"
                className="shrink-0 rounded-md border border-[var(--line-hairline)] bg-white p-1.5 text-[var(--ink-secondary)] hover:border-blue-300 hover:text-[var(--accent-primary)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
          {urlInvalid && (
            <p className="mt-1 text-[10px] text-rose-600">
              仅支持 http:// 或 https:// 公开链接，禁止写入本地路径
            </p>
          )}
        </div>

        {/* Notes + Save */}
        <div className="flex items-center gap-2 lg:col-span-3">
          <input
            type="text"
            aria-label={`${label} 备注`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="渠道备注 / 反馈（可选）"
            className="min-w-0 flex-1 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="button"
            disabled={saving || urlInvalid}
            onClick={() => void handleSave()}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
              isDirty
                ? 'bg-[var(--accent-primary)] text-white hover:opacity-95'
                : 'border border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-slate-50'
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <Save className="h-3 w-3" />
            <span>{saving ? '保存中' : isDirty ? '保存*' : '保存'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-2 rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] text-rose-700">
          {errorMsg}
        </div>
      )}
    </div>
  );
}

interface TargetDocSelectorProps {
  docs: StudioKbDocRef[];
  basedOnSet: Set<string>;
  value: string;
  onChange: (docId: string) => void;
  ariaLabel: string;
}

function TargetDocSelector({
  docs,
  basedOnSet,
  value,
  onChange,
  ariaLabel,
}: TargetDocSelectorProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = docs.filter((doc) => {
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.id.toLowerCase().includes(q) ||
        doc.domain.toLowerCase().includes(q)
      );
    });
    // Ensure currently selected value remains visible even when search filters it out
    if (value && !matched.some((d) => d.id === value)) {
      const current = docs.find((d) => d.id === value);
      if (current) return [current, ...matched];
    }
    return matched;
  }, [docs, query, value]);

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--ink-secondary)]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索 wiki / self 目标文档（标题、域或路径）"
          className="w-full rounded-md border border-[var(--line-hairline)] bg-white py-1.5 pl-8 pr-2.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
        />
      </div>
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
      >
        <option value="">（暂不关联具体文档）</option>
        {filtered.map((doc) => {
          const star = basedOnSet.has(doc.id) ? '★ ' : '';
          const layerLabel = doc.layer === 'self' ? 'Self' : 'Wiki';
          return (
            <option key={doc.id} value={doc.id}>
              {star}[{layerLabel}] {doc.title} ({doc.id})
            </option>
          );
        })}
      </select>
    </div>
  );
}

interface FlywheelEntryWithPacket {
  packetSlug: string;
  packetTitle: string;
  item: StudioFlywheelItem;
}

export function PipelineFlywheelView({
  packets,
  selectedPacket,
  kbDocs,
  stateFile,
  onSelectPacket,
  onStateUpdated,
}: PipelineFlywheelViewProps) {
  const { openLocalFile } = useKb();
  const activePacket = selectedPacket ?? packets[0] ?? null;

  // Target docs eligible for knowledge flywheel backflow (wiki & self)
  const targetableDocs = useMemo(() => {
    const basedOnSet = new Set(activePacket?.basedOnDocIds ?? []);
    return kbDocs
      .filter((d) => d.layer === 'wiki' || d.layer === 'self')
      .slice()
      .sort((a, b) => {
        const aRef = basedOnSet.has(a.id) ? 0 : 1;
        const bRef = basedOnSet.has(b.id) ? 0 : 1;
        if (aRef !== bRef) return aRef - bRef;
        if (a.layer !== b.layer) return a.layer === 'self' ? -1 : 1;
        return a.id.localeCompare(b.id);
      });
  }, [kbDocs, activePacket?.basedOnDocIds]);

  const docsById = useMemo(
    () => new Map(kbDocs.map((d) => [d.id, d])),
    [kbDocs]
  );

  const basedOnSet = useMemo(
    () => new Set(activePacket?.basedOnDocIds ?? []),
    [activePacket?.basedOnDocIds]
  );

  // Summary metrics across all packets
  const metrics = useMemo(() => {
    let publishedPackets = 0;
    let publishedChannelsCount = 0;
    let openFlywheelCount = 0;
    let resolvedFlywheelCount = 0;

    for (const pkt of packets) {
      if (pkt.stage === 'published' || pkt.stage === 'retrospect') {
        publishedPackets++;
      }
      const pktState: StudioPacketState | undefined = stateFile.packets?.[pkt.slug];
      const channels = pktState?.publishChannels ?? {};
      const seenPublished = new Set<string>();
      for (const [ch, rec] of Object.entries(channels)) {
        if (rec?.status === 'published') {
          seenPublished.add(ch);
        }
      }
      for (const [ch, url] of Object.entries(pkt.externalUrls ?? {})) {
        if (url && isValidHttpUrl(url) && !channels[ch]) {
          seenPublished.add(ch);
        }
      }
      publishedChannelsCount += seenPublished.size;

      for (const item of pktState?.flywheel ?? []) {
        if (item.status === 'resolved') resolvedFlywheelCount++;
        else openFlywheelCount++;
      }
    }

    return {
      totalPackets: packets.length,
      publishedPackets,
      publishedChannelsCount,
      openFlywheelCount,
      resolvedFlywheelCount,
    };
  }, [packets, stateFile.packets]);

  // Add flywheel item form state
  const [newKind, setNewKind] = useState<StudioFlywheelKind>('question');
  const [newQuestion, setNewQuestion] = useState('');
  const [newTargetDocId, setNewTargetDocId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [addingItem, setAddingItem] = useState(false);
  const [flywheelError, setFlywheelError] = useState('');

  // Checklist filters & inline edit state
  const [scopeMode, setScopeMode] = useState<'selected' | 'all'>('selected');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editKind, setEditKind] = useState<StudioFlywheelKind>('question');
  const [editQuestion, setEditQuestion] = useState('');
  const [editTargetDocId, setEditTargetDocId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [busyItemKey, setBusyItemKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  useEffect(() => {
    setNewTargetDocId((prev) => {
      if (prev && docsById.has(prev)) return prev;
      return activePacket?.basedOnDocIds[0] ?? '';
    });
    setEditingKey(null);
    setConfirmDeleteKey(null);
    setFlywheelError('');
  }, [activePacket?.slug, activePacket?.basedOnDocIds, docsById]);

  const activePacketState = activePacket ? stateFile.packets?.[activePacket.slug] : undefined;

  // Extra custom channels if any exist in state or 00-brief beyond the 5 standard channels
  const channelDefs = useMemo(() => {
    const standardKeys = new Set<string>(STUDIO_PUBLISH_CHANNELS.map((c) => c.key));
    const extras: Array<{ key: string; label: string; placeholder: string }> = [];
    const seenExtra = new Set<string>();
    for (const key of Object.keys(activePacketState?.publishChannels ?? {})) {
      if (!standardKeys.has(key) && !seenExtra.has(key)) {
        seenExtra.add(key);
        extras.push({ key, label: key, placeholder: 'https://...' });
      }
    }
    for (const key of Object.keys(activePacket?.externalUrls ?? {})) {
      if (!standardKeys.has(key) && !seenExtra.has(key)) {
        seenExtra.add(key);
        extras.push({ key, label: key, placeholder: 'https://...' });
      }
    }
    return [...STUDIO_PUBLISH_CHANNELS, ...extras];
  }, [activePacket?.externalUrls, activePacketState?.publishChannels]);

  const allFlywheelEntries: FlywheelEntryWithPacket[] = useMemo(() => {
    const out: FlywheelEntryWithPacket[] = [];
    for (const pkt of packets) {
      const items = stateFile.packets?.[pkt.slug]?.flywheel ?? [];
      for (const item of items) {
        out.push({
          packetSlug: pkt.slug,
          packetTitle: pkt.title,
          item,
        });
      }
    }
    return out;
  }, [packets, stateFile.packets]);

  const displayedFlywheelEntries = useMemo(() => {
    const base =
      scopeMode === 'all'
        ? allFlywheelEntries
        : allFlywheelEntries.filter((entry) => entry.packetSlug === activePacket?.slug);
    return base.filter((entry) => {
      const itemStatus = entry.item.status === 'resolved' ? 'resolved' : 'open';
      if (statusFilter !== 'all' && itemStatus !== statusFilter) return false;
      return true;
    });
  }, [activePacket?.slug, allFlywheelEntries, scopeMode, statusFilter]);

  const handleAddFlywheelItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePacket) return;
    const q = newQuestion.trim();
    if (!q) {
      setFlywheelError('请输入评论区提问、观点质疑或实测新结论');
      return;
    }
    setAddingItem(true);
    setFlywheelError('');
    try {
      await postStudioState({
        action: 'add_flywheel_item',
        slug: activePacket.slug,
        question: q,
        kind: newKind,
        targetDocId: newTargetDocId || undefined,
        notes: newNotes.trim() || undefined,
      });
      setNewQuestion('');
      setNewNotes('');
      await onStateUpdated('已添加至知识回流清单');
    } catch (err) {
      setFlywheelError(err instanceof Error ? err.message : '新增回流条目失败');
    } finally {
      setAddingItem(false);
    }
  };

  const handleToggleFlywheelStatus = async (entry: FlywheelEntryWithPacket) => {
    const key = `${entry.packetSlug}:${entry.item.id}`;
    const nextStatus = entry.item.status === 'resolved' ? 'open' : 'resolved';
    setBusyItemKey(key);
    setFlywheelError('');
    try {
      await postStudioState({
        action: 'update_flywheel_item',
        slug: entry.packetSlug,
        id: entry.item.id,
        status: nextStatus,
      });
      await onStateUpdated(
        nextStatus === 'resolved' ? '已标记为已回流 (resolved)' : '已重新打开待回流条目'
      );
    } catch (err) {
      setFlywheelError(err instanceof Error ? err.message : '切换回流状态失败');
    } finally {
      setBusyItemKey(null);
    }
  };

  const startEditingItem = (entry: FlywheelEntryWithPacket) => {
    const key = `${entry.packetSlug}:${entry.item.id}`;
    setEditingKey(key);
    setEditKind(entry.item.kind ?? 'question');
    setEditQuestion(entry.item.question);
    setEditTargetDocId(entry.item.targetDocId ?? '');
    setEditNotes(entry.item.notes ?? '');
    setConfirmDeleteKey(null);
    setFlywheelError('');
  };

  const handleSaveEditedItem = async (entry: FlywheelEntryWithPacket) => {
    const q = editQuestion.trim();
    if (!q) {
      setFlywheelError('回流问题或结论内容不能为空');
      return;
    }
    const key = `${entry.packetSlug}:${entry.item.id}`;
    setBusyItemKey(key);
    setFlywheelError('');
    try {
      await postStudioState({
        action: 'update_flywheel_item',
        slug: entry.packetSlug,
        id: entry.item.id,
        question: q,
        kind: editKind,
        targetDocId: editTargetDocId,
        notes: editNotes.trim(),
      });
      setEditingKey(null);
      await onStateUpdated('已更新回流条目');
    } catch (err) {
      setFlywheelError(err instanceof Error ? err.message : '更新回流条目失败');
    } finally {
      setBusyItemKey(null);
    }
  };

  const handleDeleteFlywheelItem = async (entry: FlywheelEntryWithPacket) => {
    const key = `${entry.packetSlug}:${entry.item.id}`;
    setBusyItemKey(key);
    setFlywheelError('');
    try {
      await postStudioState({
        action: 'delete_flywheel_item',
        slug: entry.packetSlug,
        id: entry.item.id,
      });
      setConfirmDeleteKey(null);
      if (editingKey === key) setEditingKey(null);
      await onStateUpdated('已删除回流条目');
    } catch (err) {
      setFlywheelError(err instanceof Error ? err.message : '删除回流条目失败');
    } finally {
      setBusyItemKey(null);
    }
  };

  const resolveDocOpenPath = (rawDocId: string): string => {
    const cleanId = rawDocId.replace(/\.md$/i, '');
    const doc = docsById.get(cleanId) ?? docsById.get(rawDocId);
    if (doc) return doc.relPath;
    return rawDocId.endsWith('.md') ? rawDocId : `${rawDocId}.md`;
  };

  if (packets.length === 0) {
    return (
      <section className="rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] p-8 text-center">
        <Rocket className="mx-auto h-8 w-8 text-[var(--ink-secondary)]" />
        <h2 className="mt-3 text-base font-bold text-[var(--ink-primary)]">
          暂无 Studio 制作包
        </h2>
        <p className="mt-1 text-xs text-[var(--ink-secondary)]">
          请先在「选题雷达」或「预脱敏组包」初始化 <code className="font-mono">studio/&lt;slug&gt;/</code> 制作包，即可追踪多渠道发布台账与评论区知识回流。
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span>制作包总览</span>
            <Rocket className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
            {metrics.totalPackets}
          </div>
          <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
            其中 {metrics.publishedPackets} 个处于已发布 / 回流复盘阶段
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span>外链渠道已发布</span>
            <ExternalLink className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
            {metrics.publishedChannelsCount}
          </div>
          <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
            覆盖公众号 / B站 / 小红书 / X / Demo 仓
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span>待回流知识点 (Open)</span>
            <MessageSquarePlus className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
            {metrics.openFlywheelCount}
          </div>
          <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
            来自读者提问、边界质疑或实测新结论
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span>已完成反哺 (Resolved)</span>
            <CheckCircle2 className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
            {metrics.resolvedFlywheelCount}
          </div>
          <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
            已沉淀回核心四层 <code className="font-mono">wiki/</code> 或 <code className="font-mono">self/</code>
          </p>
        </div>
      </section>

      {/* Part 1: Publishing Ledger Matrix */}
      <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
              <Rocket className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>发布台账总览（Deliverables & Publishing Ledger）</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              集中核对所有制作包在「长文母稿 · 视频分镜 · 动画成片 · 配套 Demo 仓 · 外发渠道」上的完成度，点击任意行切换下方渠道与回流编辑。
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[11px] text-[var(--ink-secondary)]">
            状态落盘至 .kb/studio-state.json
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line-hairline)] text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                <th className="py-2.5 pr-3">制作包 / 阶段</th>
                <th className="px-3 py-2.5">1. 长文母稿 (01-article)</th>
                <th className="px-3 py-2.5">2. 视频分镜 (02-script)</th>
                <th className="px-3 py-2.5">3. 动画成片 (外部工作区)</th>
                <th className="px-3 py-2.5">4. 配套 Demo 仓</th>
                <th className="pl-3 py-2.5">5. 外发渠道 &amp; 回流</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-hairline)]">
              {packets.map((pkt) => {
                const isSelected = activePacket?.slug === pkt.slug;
                const pktState = stateFile.packets?.[pkt.slug];
                const channels = pktState?.publishChannels ?? {};
                const flywheelItems = pktState?.flywheel ?? [];
                const openCount = flywheelItems.filter((i) => i.status !== 'resolved').length;
                const resolvedCount = flywheelItems.length - openCount;

                const demoUrl =
                  channels.demo_repo?.url ||
                  (pkt.externalUrls?.demo_repo && isValidHttpUrl(pkt.externalUrls.demo_repo)
                    ? pkt.externalUrls.demo_repo
                    : undefined);
                const demoStatus = normalizeChannelStatus(
                  channels.demo_repo?.status,
                  Boolean(demoUrl)
                );
                const demoTrackDeclared = pkt.workspace.tracks.includes('demo');
                const demoDirMounted = Boolean(
                  pkt.workspaceStatus?.mounted && pkt.workspaceStatus.tracks.demo?.exists
                );

                const publishedCount = STUDIO_PUBLISH_CHANNELS.filter((def) => {
                  const rec = channels[def.key];
                  if (rec) return rec.status === 'published';
                  const fallback = pkt.externalUrls?.[def.key];
                  return Boolean(fallback && isValidHttpUrl(fallback));
                }).length;

                return (
                  <tr
                    key={pkt.slug}
                    onClick={() => onSelectPacket(pkt.slug)}
                    className={`cursor-pointer align-top transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent-soft)]/45'
                        : 'hover:bg-[var(--bg-canvas)]/80'
                    }`}
                  >
                    {/* Packet & stage */}
                    <td className="py-3 pr-3">
                      <div className="flex items-start gap-2">
                        <span
                          className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                            isSelected ? 'bg-[var(--accent-primary)]' : 'bg-slate-300'
                          }`}
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="font-semibold text-[var(--ink-primary)]">
                            {pkt.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <code className="font-mono text-[10px] text-[var(--ink-secondary)]">
                              {pkt.slug}
                            </code>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${STUDIO_STAGE_META[pkt.stage].badgeClass}`}
                            >
                              {STUDIO_STAGE_META[pkt.stage].label}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectPacket(pkt.slug, 'gate');
                              }}
                              className="text-[10px] font-medium text-[var(--accent-primary)] hover:underline"
                            >
                              安检门
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectPacket(pkt.slug, 'director');
                              }}
                              className="text-[10px] font-medium text-[var(--accent-primary)] hover:underline"
                            >
                              导演台
                            </button>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* 1. Article */}
                    <td className="px-3 py-3">
                      {pkt.files.article.exists ? (
                        <div className="space-y-1">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              pkt.files.article.hasSubstantiveContent
                                ? 'border-blue-200 bg-blue-50 text-blue-700'
                                : 'border-amber-200 bg-amber-50 text-amber-800'
                            }`}
                          >
                            <FileText className="h-3 w-3" />
                            <span>
                              {pkt.files.article.hasSubstantiveContent ? '已成稿' : '草稿'} ·{' '}
                              {pkt.files.article.wordCount} 字
                            </span>
                          </span>
                          <div className="font-mono text-[10px] text-[var(--ink-secondary)]">
                            {pkt.files.article.mermaidCount} Mermaid · {pkt.files.article.codeBlockCount} 代码
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">未创建</span>
                      )}
                    </td>

                    {/* 2. Video Script */}
                    <td className="px-3 py-3">
                      {pkt.files.videoScript.exists ? (
                        <div className="space-y-1">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              pkt.sceneCount > 0
                                ? 'border-violet-200 bg-violet-50 text-violet-700'
                                : 'border-amber-200 bg-amber-50 text-amber-800'
                            }`}
                          >
                            <span>
                              {pkt.sceneCount > 0
                                ? `${pkt.sceneCount} 镜 · ${formatSeconds(pkt.targetTotalSec)}`
                                : '无分镜节点'}
                            </span>
                          </span>
                          {pkt.storyboard?.hasUpstreamDrift && (
                            <div className="text-[10px] font-medium text-amber-700">
                              上游资产已漂移
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">未创建</span>
                      )}
                    </td>

                    {/* 3. Animation render / external workspace */}
                    <td className="px-3 py-3">{renderAnimationBadge(pkt)}</td>

                    {/* 4. Demo repo */}
                    <td className="px-3 py-3">
                      <div className="space-y-1">
                        {demoTrackDeclared || demoDirMounted || demoUrl || channels.demo_repo ? (
                          <>
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${STUDIO_PUBLISH_STATUS_META[demoStatus].badgeClass}`}
                              >
                                <FolderGit2 className="h-3 w-3" />
                                <span>{STUDIO_PUBLISH_STATUS_META[demoStatus].label}</span>
                              </span>
                              {demoDirMounted && (
                                <span className="rounded bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-700">
                                  demo/ 已挂载
                                </span>
                              )}
                            </div>
                            {demoUrl ? (
                              <a
                                href={demoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex max-w-[180px] items-center gap-1 truncate font-mono text-[10px] text-[var(--accent-primary)] hover:underline"
                              >
                                <GitBranch className="h-3 w-3 shrink-0" />
                                <span className="truncate">{demoUrl.replace(/^https?:\/\//, '')}</span>
                              </a>
                            ) : (
                              <div className="text-[10px] text-[var(--ink-secondary)]">
                                {demoTrackDeclared ? '已声明 demo 轨道，待补仓链接' : '尚未填写公开仓 URL'}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">未声明 demo 轨道</span>
                        )}
                      </div>
                    </td>

                    {/* 5. Channels + Flywheel counts */}
                    <td className="py-3 pl-3">
                      <div className="space-y-1">
                        <div className="font-mono text-[11px] font-semibold text-[var(--ink-primary)]">
                          {publishedCount} / {STUDIO_PUBLISH_CHANNELS.length} 渠道已发布
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800">
                            待回流 {openCount}
                          </span>
                          <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">
                            已归档 {resolvedCount}
                          </span>
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Part 2: Selected Packet Inline Channel Editor */}
      {activePacket && (
        <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
            <div>
              <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
                <ExternalLink className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>外发渠道状态与公开链接：{activePacket.title}</span>
                <code className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[11px] font-normal text-[var(--ink-secondary)]">
                  {activePacket.slug}
                </code>
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                直接维护各渠道发布进度与公开 <code className="font-mono">http(s)://</code> URL（严禁填写本机绝对路径），自动保存至 <code className="font-mono">.kb/studio-state.json</code>。
              </p>
            </div>
            {activePacket.files.derivatives.exists && (
              <button
                type="button"
                onClick={() => void openLocalFile(activePacket.files.derivatives.relPath)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:border-blue-300 hover:text-[var(--accent-primary)]"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>打开 03-derivatives.md</span>
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {channelDefs.map((def) => (
              <ChannelEditorRow
                key={def.key}
                slug={activePacket.slug}
                channelKey={def.key}
                label={def.label}
                placeholder={def.placeholder}
                record={activePacketState?.publishChannels?.[def.key]}
                briefUrl={activePacket.externalUrls?.[def.key]}
                onSaved={(msg) => onStateUpdated(msg)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Part 3: Knowledge Flywheel Checklist */}
      {activePacket && (
        <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line-hairline)] pb-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
                <Sparkles className="h-4 w-4 text-emerald-600" />
                <span>评论区知识回流飞轮（Knowledge Flywheel Checklist）</span>
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                收集文章/视频发布后的读者高价值提问、边界质疑与实测新结论，绑定目标 <code className="font-mono">wiki/</code> 或 <code className="font-mono">self/</code> 文档，支持直接阅读或一键在本地 IDE 打开修订。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setScopeMode('selected')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    scopeMode === 'selected'
                      ? 'bg-white text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  当前制作包 ({activePacketState?.flywheel?.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setScopeMode('all')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    scopeMode === 'all'
                      ? 'bg-white text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  全部制作包 ({allFlywheelEntries.length})
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-0.5 text-xs">
                {(
                  [
                    { id: 'all', label: '全部' },
                    { id: 'open', label: '待回流' },
                    { id: 'resolved', label: '已归档' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      statusFilter === tab.id
                        ? 'bg-white text-[var(--ink-primary)] shadow-xs'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {flywheelError && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
              {flywheelError}
            </div>
          )}

          {/* Add New Flywheel Item Form */}
          <form
            onSubmit={(e) => void handleAddFlywheelItem(e)}
            className="mb-5 space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/70 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--ink-primary)]">
                新增回流条目 → {activePacket.title}
              </span>
              <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                ★ 优先展示本包 based_on 溯源文档
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="space-y-2 lg:col-span-7">
                <div className="flex flex-wrap items-center gap-2">
                  {(Object.keys(STUDIO_FLYWHEEL_KIND_META) as StudioFlywheelKind[]).map((kindKey) => {
                    const meta = STUDIO_FLYWHEEL_KIND_META[kindKey];
                    const selected = newKind === kindKey;
                    return (
                      <button
                        key={kindKey}
                        type="button"
                        onClick={() => setNewKind(kindKey)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                          selected
                            ? `${meta.badgeClass} ring-1 ring-current`
                            : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  rows={2}
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="例如：读者追问「三层记忆合并触发阈值如何按 Token 与回合数联合设定？」"
                  className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-3 py-2 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="补充说明：评论来源、待补实验口径或修改方向（可选）"
                  className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-3 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>

              <div className="flex flex-col justify-between gap-2.5 lg:col-span-5">
                <div>
                  <div className="mb-1 text-[11px] font-semibold text-[var(--ink-secondary)]">
                    拟回流目标文档（wiki/ 或 self/）
                  </div>
                  <TargetDocSelector
                    docs={targetableDocs}
                    basedOnSet={basedOnSet}
                    value={newTargetDocId}
                    onChange={setNewTargetDocId}
                    ariaLabel="新增回流目标文档"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={addingItem || !newQuestion.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{addingItem ? '添加中…' : '添加至回流清单'}</span>
                  </button>
                </div>
              </div>
            </div>
          </form>

          {/* Checklist Items */}
          {displayedFlywheelEntries.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)]/60 p-6 text-center text-xs text-[var(--ink-secondary)]">
              当前筛选条件下暂无回流条目。发布后可将高价值读者提问或实测反馈录入上方清单，反哺更新核心知识库。
            </div>
          ) : (
            <div className="space-y-2.5">
              {displayedFlywheelEntries.map((entry) => {
                const { item, packetSlug, packetTitle } = entry;
                const key = `${packetSlug}:${item.id}`;
                const isResolved = item.status === 'resolved';
                const isEditing = editingKey === key;
                const isBusy = busyItemKey === key;
                const kindMeta = STUDIO_FLYWHEEL_KIND_META[item.kind ?? 'question'];
                const targetDoc = item.targetDocId
                  ? docsById.get(item.targetDocId.replace(/\.md$/i, '')) ?? docsById.get(item.targetDocId)
                  : undefined;

                return (
                  <div
                    key={key}
                    className={`rounded-xl border p-3.5 transition ${
                      isResolved
                        ? 'border-emerald-200/80 bg-emerald-50/25'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]/50'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            {(Object.keys(STUDIO_FLYWHEEL_KIND_META) as StudioFlywheelKind[]).map(
                              (kindKey) => {
                                const meta = STUDIO_FLYWHEEL_KIND_META[kindKey];
                                return (
                                  <button
                                    key={kindKey}
                                    type="button"
                                    onClick={() => setEditKind(kindKey)}
                                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                                      editKind === kindKey
                                        ? `${meta.badgeClass} ring-1 ring-current`
                                        : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)]'
                                    }`}
                                  >
                                    {meta.label}
                                  </button>
                                );
                              }
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setEditingKey(null)}
                            className="inline-flex items-center gap-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>取消</span>
                          </button>
                        </div>

                        <textarea
                          rows={2}
                          value={editQuestion}
                          onChange={(e) => setEditQuestion(e.target.value)}
                          className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-3 py-2 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                        />

                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <TargetDocSelector
                            docs={targetableDocs}
                            basedOnSet={basedOnSet}
                            value={editTargetDocId}
                            onChange={setEditTargetDocId}
                            ariaLabel="编辑回流目标文档"
                          />
                          <div className="flex flex-col justify-between gap-2">
                            <input
                              type="text"
                              value={editNotes}
                              onChange={(e) => setEditNotes(e.target.value)}
                              placeholder="补充说明（清空将移除备注）"
                              className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-3 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveEditedItem(entry)}
                                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
                              >
                                <Save className="h-3 w-3" />
                                <span>{isBusy ? '保存中…' : '保存修改'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleFlywheelStatus(entry)}
                            title={isResolved ? '标记为待回流 (open)' : '标记为已回流 (resolved)'}
                            className="mt-0.5 shrink-0 text-[var(--ink-secondary)] transition hover:text-emerald-600 disabled:opacity-50"
                          >
                            {isResolved ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </button>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${kindMeta.badgeClass}`}
                              >
                                {kindMeta.label}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                  isResolved
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                    : 'border-amber-200 bg-amber-50 text-amber-800'
                                }`}
                              >
                                {isResolved ? '已回流 resolved' : '待回流 open'}
                              </span>
                              {scopeMode === 'all' && (
                                <button
                                  type="button"
                                  onClick={() => onSelectPacket(packetSlug)}
                                  className="rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
                                  title={packetTitle}
                                >
                                  {packetSlug}
                                </button>
                              )}
                              <span className="font-mono text-[10px] text-[var(--ink-secondary)]">
                                创建 {formatShortDate(item.createdAt)}
                                {item.resolvedAt ? ` · 完成 ${formatShortDate(item.resolvedAt)}` : ''}
                              </span>
                            </div>

                            <p
                              className={`text-xs leading-relaxed ${
                                isResolved
                                  ? 'text-[var(--ink-secondary)] line-through'
                                  : 'font-medium text-[var(--ink-primary)]'
                              }`}
                            >
                              {item.question}
                            </p>

                            {item.notes && (
                              <p className="text-[11px] text-[var(--ink-secondary)]">
                                备注：{item.notes}
                              </p>
                            )}

                            {/* Target Wiki / Self Doc Link + IDE Open */}
                            {item.targetDocId && (
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px]">
                                  {targetDoc && (
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: LAYER_META[targetDoc.layer].barColor }}
                                    />
                                  )}
                                  <span className="font-medium text-[var(--ink-primary)]">
                                    {targetDoc?.title ?? item.targetDocId}
                                  </span>
                                  <code className="hidden font-mono text-[10px] text-[var(--ink-secondary)] sm:inline">
                                    {item.targetDocId}
                                  </code>
                                  {!targetDoc && (
                                    <span className="text-[10px] text-amber-700">（未在当前索引中）</span>
                                  )}
                                </div>

                                <Link
                                  href={docHref(item.targetDocId.replace(/\.md$/i, ''))}
                                  className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--accent-primary)] hover:border-blue-300 hover:bg-blue-50/40"
                                >
                                  <BookOpen className="h-3 w-3" />
                                  <span>阅读文档</span>
                                </Link>

                                <button
                                  type="button"
                                  onClick={() => void openLocalFile(resolveDocOpenPath(item.targetDocId!))}
                                  className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:border-blue-300 hover:text-[var(--accent-primary)]"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  <span>在 IDE 打开</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Item Actions */}
                        <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-start">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => startEditingItem(entry)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>编辑</span>
                          </button>

                          {confirmDeleteKey === key ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDeleteFlywheelItem(entry)}
                                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                              >
                                <Check className="h-3 w-3" />
                                <span>确认删除</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="rounded-md border border-[var(--line-hairline)] bg-white px-1.5 py-1 text-[11px] text-[var(--ink-secondary)]"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteKey(key)}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-secondary)] hover:border-rose-200 hover:text-rose-600 disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>删除</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
