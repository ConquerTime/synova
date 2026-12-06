'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Clock,
  Code2,
  FileText,
  GitBranch,
  Hash,
  Layers,
  Link2,
  Mic,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { buildStudioMediaUrl, postStudioState } from '@/lib/studio/client-api';
import { formatSeconds } from '@/lib/studio/utils';
import {
  STUDIO_STAGE_META,
  type ArticleAsset,
  type StudioPacketState,
  type StudioPacketSummary,
  type StudioSceneSpec,
} from '@/lib/studio/types';
import { MediaReviewPlayer } from './MediaReviewPlayer';
import { renderNarrationWithBoldAnchors } from './studio-ui-helpers';
import { TeleprompterMode } from './TeleprompterMode';
import { WorkspaceBridgePanel } from './WorkspaceBridgePanel';

export interface StoryboardDirectorViewProps {
  packet: StudioPacketSummary | null;
  packetState?: StudioPacketState;
  onStateUpdated?: (notice?: string) => void | Promise<void>;
  onWorkspaceChanged?: () => void | Promise<void>;
}

type AssetFilterMode = 'all' | 'visual' | 'section' | 'unclaimed';
type DirectorViewMode = 'storyboard' | 'teleprompter';

function formatActualSeconds(sec: number): string {
  const safe = Math.max(0, sec);
  if (safe >= 60) {
    return formatSeconds(safe);
  }
  const rounded = Math.round(safe * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}s` : `${rounded.toFixed(1)}s`;
}

function formatStepTarget(target: string | string[]): ReactNode {
  if (Array.isArray(target)) {
    if (target.length === 0) return <span className="text-[var(--ink-secondary)]">—</span>;
    return (
      <span className="inline-flex flex-wrap gap-1">
        {target.map((item, idx) => (
          <span
            key={idx}
            className="rounded border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-800"
          >
            {item}
          </span>
        ))}
      </span>
    );
  }
  return <span className="text-xs text-[var(--ink-primary)]">{target || '—'}</span>;
}

function AssetKindBadge({ asset }: { asset: ArticleAsset }) {
  if (asset.kind === 'mermaid') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-violet-200 bg-violet-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-800">
        <GitBranch className="h-3 w-3" />
        <span>Mermaid</span>
      </span>
    );
  }
  if (asset.kind === 'code') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-800">
        <Code2 className="h-3 w-3" />
        <span>{asset.language || 'code'}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
      <Hash className="h-3 w-3" />
      <span>H{asset.level ?? 2}</span>
    </span>
  );
}

export function StoryboardDirectorView({
  packet,
  packetState,
  onStateUpdated,
  onWorkspaceChanged,
}: StoryboardDirectorViewProps) {
  const [directorMode, setDirectorMode] = useState<DirectorViewMode>('storyboard');
  const [assetFilter, setAssetFilter] = useState<AssetFilterMode>('all');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [expandedAssetIds, setExpandedAssetIds] = useState<Record<string, boolean>>({});
  const [filterByAssetSceneOnly, setFilterByAssetSceneOnly] = useState(false);
  const [ackSaving, setAckSaving] = useState(false);
  const [ackError, setAckError] = useState('');

  const storyboard = packet?.storyboard;

  const claimsByAssetId = useMemo(() => {
    return new Map((storyboard?.assetClaims ?? []).map((c) => [c.assetId, c]));
  }, [storyboard]);

  const referencedAssetHashes = useMemo(() => {
    if (!storyboard) return {};
    const hashes: Record<string, string> = {};
    for (const scene of storyboard.scenes) {
      for (const [assetId, hash] of Object.entries(scene.referencedAssetHashes)) {
        hashes[assetId] = hash;
      }
      if (scene.resolvedArticleRefId && storyboard.articleAssetHashes[scene.resolvedArticleRefId]) {
        hashes[scene.resolvedArticleRefId] = storyboard.articleAssetHashes[scene.resolvedArticleRefId];
      }
      if (scene.resolvedSourceAssetId && storyboard.articleAssetHashes[scene.resolvedSourceAssetId]) {
        hashes[scene.resolvedSourceAssetId] = storyboard.articleAssetHashes[scene.resolvedSourceAssetId];
      }
    }
    return hashes;
  }, [storyboard]);

  const filteredAssets = useMemo(() => {
    const all = storyboard?.articleAssets ?? [];
    if (assetFilter === 'visual') {
      return all.filter((a) => a.kind === 'code' || a.kind === 'mermaid');
    }
    if (assetFilter === 'section') {
      return all.filter((a) => a.kind === 'section');
    }
    if (assetFilter === 'unclaimed') {
      return all.filter((a) => !claimsByAssetId.get(a.assetId)?.claimed);
    }
    return all;
  }, [assetFilter, claimsByAssetId, storyboard]);

  const visibleScenes = useMemo(() => {
    const scenes = storyboard?.scenes ?? [];
    if (!filterByAssetSceneOnly || !selectedAssetId) return scenes;
    const claim = claimsByAssetId.get(selectedAssetId);
    if (!claim) return scenes;
    const allowed = new Set(claim.claimedBySceneIds);
    return scenes.filter((s) => allowed.has(s.id));
  }, [claimsByAssetId, filterByAssetSceneOnly, selectedAssetId, storyboard]);

  if (!packet) {
    return (
      <section className="rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-xs text-[var(--ink-secondary)]">
        暂无制作包；请先在仓库 <code>studio/&lt;slug&gt;/</code> 创建制作包。
      </section>
    );
  }

  if (!storyboard) {
    return (
      <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-xs text-[var(--ink-secondary)]">
        未能加载制作包 <code>{packet.slug}</code> 的分镜数据，请点击顶部「热同步」重试。
      </section>
    );
  }

  const sectionCount = storyboard.articleAssets.filter((a) => a.kind === 'section').length;
  const visualAssets = storyboard.articleAssets.filter(
    (a) => a.kind === 'code' || a.kind === 'mermaid'
  );
  const claimedVisualCount = visualAssets.filter(
    (a) => claimsByAssetId.get(a.assetId)?.claimed
  ).length;
  const unclaimedCount = storyboard.unclaimedAssetIds.length;

  const targetSec = storyboard.targetTotalSec;
  const estimatedSec = storyboard.estimatedTotalSec;
  const renderManifest = packet.workspaceStatus?.renderManifest;
  const actualSceneSecValues = storyboard.scenes
    .map((s) => renderManifest?.scenes?.[s.id]?.actualSec)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const hasActualDuration = actualSceneSecValues.length > 0;
  const actualTotalSec = actualSceneSecValues.reduce((sum, v) => sum + v, 0);
  const actualDurationRatio = targetSec > 0 ? actualTotalSec / targetSec : 0;
  const actualOver = targetSec > 0 && actualTotalSec > targetSec * 1.15;
  const actualTight =
    targetSec > 0 && !actualOver && (actualTotalSec > targetSec || actualDurationRatio < 0.7);
  const actualBadgeTone = actualOver
    ? 'border-rose-200 bg-rose-50 text-rose-700'
    : actualTight
      ? 'border-amber-200 bg-amber-50 text-amber-800'
      : 'border-emerald-300 bg-emerald-50 text-emerald-800';
  const actualBarTone = actualOver
    ? 'bg-rose-600'
    : actualTight
      ? 'bg-amber-500'
      : 'bg-emerald-600';

  const durationRatio = targetSec > 0 ? estimatedSec / targetSec : 0;
  const durationOver = targetSec > 0 && estimatedSec > targetSec * 1.15;
  const durationTight = targetSec > 0 && !durationOver && (estimatedSec > targetSec || durationRatio < 0.7);
  const durationBarTone = durationOver
    ? 'bg-rose-600'
    : durationTight
      ? 'bg-amber-500'
      : 'bg-[var(--accent-primary)]';
  const durationBadgeTone = durationOver
    ? 'border-rose-200 bg-rose-50 text-rose-700'
    : durationTight
      ? 'border-amber-200 bg-amber-50 text-amber-800'
      : 'border-emerald-200 bg-emerald-50 text-emerald-700';

  const toggleExpandAsset = (assetId: string) => {
    setExpandedAssetIds((prev) => ({ ...prev, [assetId]: !prev[assetId] }));
  };

  const handleSelectAsset = (assetId: string) => {
    setSelectedAssetId((prev) => {
      if (prev === assetId) {
        setFilterByAssetSceneOnly(false);
        return null;
      }
      return assetId;
    });
  };

  const handleSceneRefClick = (assetId: string | null) => {
    if (!assetId) return;
    setSelectedAssetId(assetId);
    setFilterByAssetSceneOnly(false);
    setExpandedAssetIds((prev) => ({ ...prev, [assetId]: true }));
  };

  const handleAckUpstreamDrift = async () => {
    if (!packet || !storyboard || ackSaving) return;
    if (Object.keys(referencedAssetHashes).length === 0) {
      setAckError('被引用的上游资产可能已在长文中移除，请先在 02-video-script.md 中更新或移除失效引用。');
      return;
    }
    setAckSaving(true);
    setAckError('');
    try {
      await postStudioState({
        action: 'ack_asset_drift',
        slug: packet.slug,
        assetHashes: referencedAssetHashes,
      });
      await onStateUpdated?.(`已确认 ${packet.slug} 上游资产同步，漂移告警已清除`);
    } catch (err) {
      setAckError(err instanceof Error ? err.message : '确认上游变更失败');
    } finally {
      setAckSaving(false);
    }
  };

  const rehearsalCount = packetState?.rehearsals?.length ?? 0;

  return (
    <div className="space-y-4">
      {/* Top Director Control & Pacing Summary Bar */}
      <section className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Clapperboard className="h-4 w-4 text-[var(--accent-primary)]" />
              <h2 className="text-base font-bold text-[var(--ink-primary)]">
                长文 → 视频双轨分镜导演台
              </h2>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${STUDIO_STAGE_META[packet.stage].badgeClass}`}
              >
                {STUDIO_STAGE_META[packet.stage].label}
              </span>
              <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                hash:{storyboard.scriptSourceHash.slice(0, 8)}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--ink-secondary)]">
              左侧自动抽取 <code>01-article.md</code> 大纲与代码/Mermaid 视觉资产池；右侧解析{' '}
              <code>02-video-script.md</code> 口播语速与 <code>yaml visual</code> 动画指令，实时监控上游资产变更漂移。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switcher: Storyboard vs Teleprompter */}
            <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1">
              <button
                type="button"
                onClick={() => setDirectorMode('storyboard')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  directorMode === 'storyboard'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs ring-1 ring-[var(--line-hairline)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>分镜编排模式</span>
              </button>
              <button
                type="button"
                onClick={() => setDirectorMode('teleprompter')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  directorMode === 'teleprompter'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs ring-1 ring-[var(--line-hairline)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                <span>提词排练模式</span>
                {rehearsalCount > 0 && (
                  <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] text-blue-800">
                    {rehearsalCount}
                  </span>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <span className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[var(--ink-primary)]">
                章节 {sectionCount} · 视觉资产 {claimedVisualCount}/{visualAssets.length} 已认领
              </span>
              <span className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[var(--ink-primary)]">
                Scene {storyboard.scenes.length} 幕
              </span>
              {unclaimedCount > 0 && (
                <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">
                  未认领 {unclaimedCount}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Target vs Estimated vs Actual Duration Pacing Bar */}
        <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--ink-primary)]">
              <Clock className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>总时长对比（规划 vs 估算{hasActualDuration ? ' vs 实测配音' : ''}）</span>
              <span className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${durationBadgeTone}`}>
                估算 {formatSeconds(estimatedSec)} / 目标 {targetSec > 0 ? formatSeconds(targetSec) : '未设定'}
              </span>
              {targetSec > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]">
                  ({estimatedSec >= targetSec ? '+' : ''}
                  {estimatedSec - targetSec}s)
                </span>
              )}
              {hasActualDuration && (
                <span className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${actualBadgeTone}`}>
                  实测配音 {formatActualSeconds(actualTotalSec)}
                  {actualSceneSecValues.length < storyboard.scenes.length
                    ? ` (${actualSceneSecValues.length}/${storyboard.scenes.length} 幕)`
                    : ''}
                  {targetSec > 0
                    ? ` (${actualTotalSec >= targetSec ? '+' : ''}${Math.round((actualTotalSec - targetSec) * 10) / 10}s)`
                    : ''}
                </span>
              )}
            </div>
            <span className="text-[11px] text-[var(--ink-secondary)]">
              按中文 4.2 字/s · 英文 2.5 词/s 估算口播耗时
            </span>
          </div>

          <div className="mt-2 space-y-1.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-tint)]">
              <div
                className={`h-full transition-all duration-300 ${durationBarTone}`}
                style={{
                  width: `${targetSec > 0 ? Math.min(100, Math.round(durationRatio * 100)) : estimatedSec > 0 ? 100 : 0}%`,
                }}
              />
            </div>
            {hasActualDuration && (
              <div className="flex items-center gap-2">
                <span className="w-12 shrink-0 font-mono text-[10px] text-emerald-800">
                  实测轨
                </span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-tint)]">
                  <div
                    className={`h-full transition-all duration-300 ${actualBarTone}`}
                    style={{
                      width: `${targetSec > 0 ? Math.min(100, Math.round(actualDurationRatio * 100)) : actualTotalSec > 0 ? 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Global Upstream Drift Banner */}
        {storyboard.hasUpstreamDrift && (
          <div
            role="alert"
            className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div className="min-w-0 flex-1">
                <div className="font-bold">
                  检测到上游长文资产漂移（受影响分镜：{storyboard.driftedSceneIds.join(', ')}）
                </div>
                <p className="mt-0.5 leading-relaxed text-rose-800">
                  <code>01-article.md</code> 中被分镜引用的章节、代码块或 Mermaid 图内容哈希已发生变化，请核对下方标红 Scene 卡片并同步更新 <code>02-video-script.md</code>。
                </p>
                {ackError && (
                  <p className="mt-1 font-medium text-rose-950">{ackError}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={ackSaving}
              onClick={() => void handleAckUpstreamDrift()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{ackSaving ? '确认中…' : '确认已同步上游变更'}</span>
            </button>
          </div>
        )}

        {/* Broken Reference Notice */}
        {storyboard.brokenAssetRefs.length > 0 && (
          <div className="flex flex-wrap items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
            <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <span className="font-semibold">存在未匹配的上游引用（{storyboard.brokenAssetRefs.length} 处）：</span>
              <span className="font-mono text-[11px]">
                {storyboard.brokenAssetRefs
                  .map((b) => `${b.sceneId}:${b.refKind}=${b.target}`)
                  .join(' · ')}
              </span>
            </div>
          </div>
        )}
      </section>

      {directorMode === 'teleprompter' ? (
        <TeleprompterMode
          key={packet.slug}
          packet={packet}
          storyboard={storyboard}
          packetState={packetState}
          onStateUpdated={onStateUpdated}
        />
      ) : (
        <>
          {/* External Workspace Dual-Sandbox Bridge & Handoff Export */}
          <WorkspaceBridgePanel packet={packet} onWorkspaceSynced={onWorkspaceChanged} />

          {/* Controlled HTTP 206 Streaming Media Review Player */}
          <MediaReviewPlayer
            slug={packet.slug}
            workspaceStatus={packet.workspaceStatus}
            scenes={storyboard.scenes}
            onRefresh={onWorkspaceChanged}
          />

          {/* Two-Column Storyboard Workspace */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: 01-article.md Heading Outline & Visual Asset Pool */}
        <section className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--accent-primary)]" />
              <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                01-article.md 大纲与视觉资产池
              </h3>
            </div>
            <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
              {packet.files.article.exists ? `${packet.files.article.wordCount} 字` : '未创建'}
            </span>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: `全部 (${storyboard.articleAssets.length})` },
                { id: 'visual', label: `代码/Mermaid (${visualAssets.length})` },
                { id: 'section', label: `章节 (${sectionCount})` },
                { id: 'unclaimed', label: `未认领 (${unclaimedCount})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setAssetFilter(f.id)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  assetFilter === f.id
                    ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {!packet.files.article.exists ? (
            <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--ink-secondary)]">
              尚未创建 <code>01-article.md</code>。
            </div>
          ) : filteredAssets.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--ink-secondary)]">
              当前筛选条件下暂无资产条目。
            </div>
          ) : (
            <div className="space-y-2">
              {filteredAssets.map((asset) => {
                const claim = claimsByAssetId.get(asset.assetId);
                const claimed = Boolean(claim?.claimed);
                const isSelected = selectedAssetId === asset.assetId;
                const isExpanded = Boolean(expandedAssetIds[asset.assetId]);
                const hasSnippet = asset.kind === 'code' || asset.kind === 'mermaid';

                return (
                  <div
                    key={asset.assetId}
                    className={`rounded-lg border p-3 transition-colors ${
                      isSelected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/40 ring-1 ring-[var(--accent-primary)]/30'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]/70 hover:bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectAsset(asset.assetId)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <AssetKindBadge asset={asset} />
                          <span className="truncate text-xs font-semibold text-[var(--ink-primary)]">
                            {asset.title}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--ink-secondary)]">
                          <span>{asset.assetId}</span>
                          <span>L{asset.lineStart}-{asset.lineEnd}</span>
                          <span title={asset.hash}>sha:{asset.hash.slice(0, 8)}</span>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {claimed ? (
                          <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>{claim!.claimedBySceneIds.join(', ')}</span>
                          </span>
                        ) : (
                          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                            未认领
                          </span>
                        )}

                        {hasSnippet && (
                          <button
                            type="button"
                            onClick={() => toggleExpandAsset(asset.assetId)}
                            title={isExpanded ? '收起源码' : '展开源码预览'}
                            className="rounded p-1 text-[var(--ink-secondary)] hover:bg-white hover:text-[var(--ink-primary)]"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {isSelected && claimed && (
                      <div className="mt-2 flex items-center justify-between border-t border-[var(--line-hairline)] pt-2 text-[11px]">
                        <span className="text-[var(--ink-secondary)]">
                          关联分镜：{claim!.claimedBySceneIds.join(', ')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setFilterByAssetSceneOnly((v) => !v)}
                          className="font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          {filterByAssetSceneOnly ? '显示全部分镜' : '仅看关联分镜'}
                        </button>
                      </div>
                    )}

                    {hasSnippet && isExpanded && (
                      <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-[#0f172a] p-2.5 font-mono text-[11px] leading-relaxed text-slate-100">
                        <code>{asset.content}</code>
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: 02-video-script.md Dual-Track Scene Stream */}
        <section className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[var(--accent-primary)]" />
              <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                02-video-script.md 双轨分镜流（口播 + 动画指令）
              </h3>
            </div>
            {filterByAssetSceneOnly && selectedAssetId && (
              <button
                type="button"
                onClick={() => setFilterByAssetSceneOnly(false)}
                className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
              >
                筛选：{selectedAssetId} · 显示全部
              </button>
            )}
          </div>

          {!packet.files.videoScript.exists || storyboard.scenes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-6 text-xs text-[var(--ink-secondary)]">
              {packet.files.videoScript.exists
                ? '02-video-script.md 中尚未检测到 `<!-- studio:scene ... -->` 或 `## Scene` 分镜块。'
                : '尚未创建 02-video-script.md。可参考 doc-templates/09-studio-video-script.template.md 编写双轨分镜脚本。'}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleScenes.map((scene: StudioSceneSpec) => {
                const isReferencedSelected =
                  selectedAssetId !== null &&
                  (scene.resolvedArticleRefId === selectedAssetId ||
                    scene.resolvedSourceAssetId === selectedAssetId);
                const sceneRatio = scene.targetSec > 0 ? scene.estimatedSec / scene.targetSec : 0;
                const sceneOver = scene.targetSec > 0 && scene.estimatedSec > scene.targetSec * 1.15;
                const sceneRenderInfo = renderManifest?.scenes?.[scene.id];
                const hasActualSceneSec = typeof sceneRenderInfo?.actualSec === 'number';
                const actualSceneSec = hasActualSceneSec ? sceneRenderInfo!.actualSec! : 0;
                const actualSceneRatio = scene.targetSec > 0 ? actualSceneSec / scene.targetSec : 0;
                const actualSceneOver = scene.targetSec > 0 && actualSceneSec > scene.targetSec * 1.15;
                const sceneThumbUrl = sceneRenderInfo?.thumbnailPath
                  ? buildStudioMediaUrl(packet.slug, sceneRenderInfo.thumbnailPath)
                  : null;
                const sceneAudioUrl = sceneRenderInfo?.audioPath
                  ? buildStudioMediaUrl(packet.slug, sceneRenderInfo.audioPath)
                  : null;

                return (
                  <article
                    key={`${scene.order}-${scene.id}`}
                    className={`space-y-3 rounded-xl border p-4 transition-colors ${
                      scene.upstreamDrifted
                        ? 'border-rose-300 bg-rose-50/20'
                        : isReferencedSelected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/20 ring-1 ring-[var(--accent-primary)]/30'
                          : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]/50'
                    }`}
                  >
                    {/* Scene Header */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-[var(--ink-primary)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                            #{String(scene.order).padStart(2, '0')}
                          </span>
                          <span className="rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--ink-primary)]">
                            {scene.id}
                          </span>
                          <span className="rounded border border-violet-200 bg-violet-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-violet-800">
                            {scene.type}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--ink-secondary)]">
                            L{scene.lineStart}-{scene.lineEnd}
                          </span>
                        </div>
                        <h4 className="mt-1.5 text-sm font-bold text-[var(--ink-primary)]">
                          {scene.heading}
                        </h4>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                            sceneOver
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)]'
                          }`}
                        >
                          估算 {scene.estimatedSec}s / 目标 {scene.targetSec}s
                        </span>
                        {hasActualSceneSec && (
                          <span
                            className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                              actualSceneOver
                                ? 'border-rose-200 bg-rose-50 text-rose-700'
                                : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            }`}
                          >
                            实测 {formatActualSeconds(actualSceneSec)} / 目标 {scene.targetSec}s
                          </span>
                        )}
                        {scene.targetSec > 0 && (
                          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--bg-tint)]">
                            <div
                              className={`h-full ${
                                hasActualSceneSec
                                  ? actualSceneOver
                                    ? 'bg-rose-500'
                                    : 'bg-emerald-600'
                                  : sceneOver
                                    ? 'bg-rose-500'
                                    : 'bg-[var(--accent-primary)]'
                              }`}
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round((hasActualSceneSec ? actualSceneRatio : sceneRatio) * 100)
                                )}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {(sceneThumbUrl || sceneAudioUrl) && (
                      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--line-hairline)] bg-white p-2.5">
                        {sceneThumbUrl && (
                          <div className="h-16 w-28 shrink-0 overflow-hidden rounded border border-[var(--line-hairline)] bg-slate-900">
                            <img
                              src={sceneThumbUrl}
                              alt={`${scene.id} 预览缩略图`}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          {sceneThumbUrl && (
                            <div className="truncate font-mono text-[10px] text-[var(--ink-secondary)]">
                              预览帧: {sceneRenderInfo?.thumbnailPath}
                            </div>
                          )}
                          {sceneAudioUrl && (
                            <audio
                              controls
                              preload="none"
                              src={sceneAudioUrl}
                              className="h-8 w-full"
                            />
                          )}
                        </div>
                      </div>
                    )}

                    {/* Per-Scene Red Upstream Drift Alert */}
                    {scene.upstreamDrifted && (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
                      >
                        <div className="flex items-center gap-1.5 font-bold text-rose-800">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                          <span>上游资产漂移告警：请核对长文修改并同步此分镜</span>
                        </div>
                        <ul className="mt-1.5 space-y-1">
                          {scene.driftedAssets.map((drift) => (
                            <li
                              key={`${drift.refKind}-${drift.assetId}`}
                              className="flex flex-wrap items-center gap-2 font-mono text-[11px]"
                            >
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">
                                {drift.status === 'missing' ? '已删除' : '已修改'}
                              </span>
                              <span className="font-semibold text-rose-950">{drift.assetId}</span>
                              <span className="text-rose-700">
                                {drift.baselineHash.slice(0, 8)} →{' '}
                                {drift.currentHash ? drift.currentHash.slice(0, 8) : '缺失'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Reference & Visual Spec Metadata Chips */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {scene.articleRef && (
                        <button
                          type="button"
                          onClick={() => handleSceneRefClick(scene.resolvedArticleRefId)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono transition-colors ${
                            scene.resolvedArticleRefId
                              ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          <Link2 className="h-3 w-3" />
                          <span>
                            ref: {scene.articleRef}
                            {!scene.resolvedArticleRefId ? ' (未匹配)' : ''}
                          </span>
                        </button>
                      )}

                      {scene.visual.sourceAsset && (
                        <button
                          type="button"
                          onClick={() => handleSceneRefClick(scene.resolvedSourceAssetId)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono transition-colors ${
                            scene.resolvedSourceAssetId
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          <GitBranch className="h-3 w-3" />
                          <span>
                            asset: {scene.visual.sourceAsset}
                            {!scene.resolvedSourceAssetId ? ' (未匹配)' : ''}
                          </span>
                        </button>
                      )}

                      {scene.visual.layout && (
                        <span className="rounded border border-[var(--line-hairline)] bg-white px-2 py-0.5 font-mono text-[var(--ink-secondary)]">
                          layout: {scene.visual.layout}
                        </span>
                      )}

                      {scene.visual.codeHighlight && (
                        <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-sky-800">
                          highlight: {scene.visual.codeHighlight}
                        </span>
                      )}

                      {scene.visual.audioSfx && (
                        <span className="inline-flex items-center gap-1 rounded border border-[var(--line-hairline)] bg-white px-2 py-0.5 font-mono text-[var(--ink-secondary)]">
                          <Volume2 className="h-3 w-3" />
                          <span>{scene.visual.audioSfx}</span>
                        </span>
                      )}
                    </div>

                    {/* Track 1: Oral Narration + Bold Anchors */}
                    <div className="rounded-lg border border-[var(--line-hairline)] bg-white p-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--ink-secondary)]">
                        <span className="inline-flex items-center gap-1">
                          <Mic className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                          <span>口播逐字稿</span>
                        </span>
                        <span className="font-mono text-[10px]">
                          {scene.narrationText.replace(/\s+/g, '').length} 字符
                        </span>
                      </div>
                      <div className="border-l-2 border-[var(--accent-primary)] pl-3 text-[13.5px] leading-relaxed text-[var(--ink-primary)]">
                        {renderNarrationWithBoldAnchors(scene.narrationMarkdown)}
                      </div>

                      {scene.anchors.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--line-hairline)] pt-2">
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--ink-secondary)]">
                            <Sparkles className="h-3 w-3 text-amber-600" />
                            <span>重音锚点</span>
                          </span>
                          {scene.anchors.map((anchor, idx) => (
                            <span
                              key={idx}
                              className="rounded border border-blue-200 bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[#0b193d]"
                            >
                              {anchor}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Track 2: Animation Steps Timeline */}
                    <div className="rounded-lg border border-[var(--line-hairline)] bg-white p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[var(--ink-secondary)]">
                        <span>编程动画步骤时间轴 (yaml visual)</span>
                        <span className="font-mono text-[10px]">
                          {scene.visual.steps.length} 步
                        </span>
                      </div>

                      {scene.visual.steps.length === 0 ? (
                        <div className="text-xs italic text-[var(--ink-secondary)]">
                          暂无动画步骤指令。
                        </div>
                      ) : (
                        <ol className="space-y-1.5">
                          {scene.visual.steps.map((step, idx) => (
                            <li
                              key={idx}
                              className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/70 px-2.5 py-1.5"
                            >
                              <span className="min-w-[38px] rounded bg-slate-800 px-1.5 py-0.5 text-center font-mono text-[10px] font-semibold text-white tabular-nums">
                                {step.at}
                              </span>
                              <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-800">
                                {step.action}
                              </span>
                              <div className="min-w-0 flex-1">{formatStepTarget(step.target)}</div>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
        </>
      )}
    </div>
  );
}
