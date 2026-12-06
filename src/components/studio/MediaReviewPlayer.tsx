'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import { buildStudioMediaUrl, syncStudioHandoff } from '@/lib/studio/client-api';
import type {
  RenderManifestSceneSummary,
  StudioSceneSpec,
  WorkspaceStatus,
} from '@/lib/studio/types';

export interface MediaReviewPlayerProps {
  slug: string;
  workspaceStatus?: WorkspaceStatus;
  scenes?: StudioSceneSpec[];
  onRefresh?: () => void | Promise<void>;
}

function formatDurationLabel(sec: number): string {
  const rounded = Math.round(sec * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}s` : `${rounded.toFixed(1)}s`;
}

export function MediaReviewPlayer({
  slug,
  workspaceStatus,
  scenes = [],
  onRefresh,
}: MediaReviewPlayerProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [mediaRevision, setMediaRevision] = useState(0);

  const renderManifest = workspaceStatus?.renderManifest;
  const videoRelPath =
    workspaceStatus?.previewVideoAvailable && workspaceStatus.previewVideoRelPath
      ? workspaceStatus.previewVideoRelPath
      : null;
  const audioRelPath = renderManifest?.previewAudioRelPath ?? null;

  const videoUrl = videoRelPath ? buildStudioMediaUrl(slug, videoRelPath) : null;
  const audioUrl = audioRelPath ? buildStudioMediaUrl(slug, audioRelPath) : null;

  const thumbnailItems = useMemo(() => {
    const manifestScenes = renderManifest?.scenes ?? {};
    const orderedIds: string[] = [];
    const sceneMetaMap = new Map<string, StudioSceneSpec>();
    for (const s of scenes) {
      orderedIds.push(s.id);
      sceneMetaMap.set(s.id, s);
    }
    for (const id of Object.keys(manifestScenes)) {
      if (!sceneMetaMap.has(id)) {
        orderedIds.push(id);
      }
    }

    const items: Array<{
      id: string;
      heading: string;
      targetSec?: number;
      manifest: RenderManifestSceneSummary;
      thumbnailUrl: string;
    }> = [];

    for (const id of orderedIds) {
      const m = manifestScenes[id];
      if (!m?.thumbnailPath) continue;
      const spec = sceneMetaMap.get(id);
      items.push({
        id,
        heading: spec?.heading ?? id,
        targetSec: spec?.targetSec,
        manifest: m,
        thumbnailUrl: buildStudioMediaUrl(slug, m.thumbnailPath),
      });
    }
    return items;
  }, [renderManifest, scenes, slug]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshError('');
    try {
      await syncStudioHandoff(slug, 'refresh');
      setMediaRevision((n) => n + 1);
      await onRefresh?.();
    } catch (err) {
      setRefreshError(err instanceof Error ? err.message : '刷新成片状态失败');
    } finally {
      setRefreshing(false);
    }
  };

  const driftState = workspaceStatus?.driftState ?? 'unmounted';
  const isStalePreview = driftState === 'render-stale' || driftState === 'script-drifted';
  const isUpToDate = driftState === 'up-to-date';
  const manifestStamp = renderManifest?.generatedAt ?? '';

  return (
    <section className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Film className="h-4 w-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              成片流式审片（HTTP 206 Range 预览）
            </h3>
            {isUpToDate && (
              <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3 w-3" />
                <span>成片与最新分镜完全一致</span>
              </span>
            )}
            {isStalePreview && (
              <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                <AlertTriangle className="h-3 w-3" />
                <span>成片落后于最新脚本</span>
              </span>
            )}
            {renderManifest?.consumedSourceHash && (
              <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                render:{renderManifest.consumedSourceHash.slice(0, 8)}
              </span>
            )}
            {manifestStamp && (
              <span className="font-mono text-[10px] text-[var(--ink-secondary)]">
                {manifestStamp}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[var(--ink-secondary)]">
            通过受控媒体沙箱接口按字节分片流式读取外部 <code>video/out/</code> 产物，支持直接拖动进度条审看。
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-white disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? '探测中…' : '刷新成片回执'}</span>
        </button>
      </div>

      {refreshError && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{refreshError}</span>
        </div>
      )}

      {isStalePreview && (videoUrl || audioUrl) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            当前播放的预览产物对应旧版分镜（
            <code>{renderManifest?.consumedSourceHash?.slice(0, 8) ?? '未记录'}</code>
            ），请在外部动画工程消费最新 <code>storyboard.json</code> 重新渲染后点击「刷新成片回执」。
          </span>
        </div>
      )}

      {!workspaceStatus?.mounted ? (
        <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-4 py-4 text-xs text-[var(--ink-secondary)]">
          本机尚未挂载外部工作区，暂无法读取 <code>video/out/</code> 渲染产物。
        </div>
      ) : !videoUrl && !audioUrl ? (
        <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-4 py-4 text-xs text-[var(--ink-secondary)]">
          外部工作区已挂载，但 <code>.studio-handoff/render-manifest.json</code> 尚未登记可用的{' '}
          <code>video/out/</code> 预览视频或音频文件。外部渲染完成后点击右上角「刷新成片回执」即可审片。
        </div>
      ) : (
        <div className="space-y-3">
          {videoUrl && (
            <div className="overflow-hidden rounded-lg border border-[var(--line-hairline)] bg-slate-950">
              <video
                key={`${videoUrl}-${manifestStamp}-${mediaRevision}`}
                controls
                preload="metadata"
                playsInline
                src={videoUrl}
                className="max-h-[420px] w-full bg-black"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900 px-3 py-1.5 font-mono text-[11px] text-slate-300">
                <span>资源路径: {videoRelPath}</span>
                <span>接口: {videoUrl}</span>
              </div>
            </div>
          )}

          {audioUrl && (
            <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                  <Volume2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>{videoUrl ? '混合配音轨预览' : '配音成片流式预览'}</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--ink-secondary)]">
                  {audioRelPath}
                </span>
              </div>
              <audio
                key={`${audioUrl}-${manifestStamp}-${mediaRevision}`}
                controls
                preload="metadata"
                src={audioUrl}
                className="w-full"
              />
            </div>
          )}
        </div>
      )}

      {thumbnailItems.length > 0 && (
        <div className="space-y-2 border-t border-[var(--line-hairline)] pt-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
            <ImageIcon className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>分镜预览帧缩略图（{thumbnailItems.length} 幕）</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {thumbnailItems.map((item) => (
              <div
                key={item.id}
                className="overflow-hidden rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)]"
              >
                <div className="aspect-video w-full overflow-hidden bg-slate-900">
                  <img
                    src={item.thumbnailUrl}
                    alt={`${item.id} 预览帧`}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px]">
                  <span className="truncate font-mono font-semibold text-[var(--ink-primary)]">
                    {item.id}
                  </span>
                  {typeof item.manifest.actualSec === 'number' && (
                    <span className="shrink-0 font-mono text-[10px] text-emerald-700 tabular-nums">
                      实测 {formatDurationLabel(item.manifest.actualSec)}
                      {typeof item.targetSec === 'number' && item.targetSec > 0
                        ? ` / ${item.targetSec}s`
                        : ''}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
