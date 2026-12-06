'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  History,
  Layers,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { formatMmSs } from '@/components/interview/PacingTimerBar';
import { postStudioState } from '@/lib/studio/client-api';
import type {
  PacketStoryboard,
  StudioPacketState,
  StudioPacketSummary,
  StudioSceneSpec,
} from '@/lib/studio/types';
import { renderNarrationWithBoldAnchors } from './studio-ui-helpers';

export interface TeleprompterModeProps {
  packet: StudioPacketSummary;
  storyboard: PacketStoryboard;
  packetState?: StudioPacketState;
  onStateUpdated?: (notice?: string) => void | Promise<void>;
}

function formatStepTargetSummary(target: string | string[]): string {
  if (Array.isArray(target)) {
    return target.length > 0 ? target.join(' · ') : '—';
  }
  return target || '—';
}

function formatRunTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TeleprompterMode({
  packet,
  storyboard,
  packetState,
  onStateUpdated,
}: TeleprompterModeProps) {
  const scenes = storyboard.scenes;
  const [activeSceneIdx, setActiveSceneIdx] = useState(0);
  const [running, setRunning] = useState(false);
  const [totalElapsedSec, setTotalElapsedSec] = useState(0);
  const [sceneElapsedMap, setSceneElapsedMap] = useState<Record<string, number>>({});
  const [stumbleSceneIds, setStumbleSceneIds] = useState<string[]>([]);
  const [stumbleNotes, setStumbleNotes] = useState<Record<string, string>>({});
  const [largeFont, setLargeFont] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedToast, setSavedToast] = useState('');

  const safeSceneIdx = scenes.length > 0 ? Math.min(activeSceneIdx, scenes.length - 1) : 0;
  const currentScene: StudioSceneSpec | undefined = scenes[safeSceneIdx];

  const totalTargetSec = useMemo(() => {
    if (storyboard.targetTotalSec > 0) return storyboard.targetTotalSec;
    const sumTarget = scenes.reduce((sum, s) => sum + s.targetSec, 0);
    if (sumTarget > 0) return sumTarget;
    return storyboard.estimatedTotalSec;
  }, [scenes, storyboard.estimatedTotalSec, storyboard.targetTotalSec]);

  const currentSceneTargetSec = currentScene
    ? currentScene.targetSec > 0
      ? currentScene.targetSec
      : currentScene.estimatedSec
    : 0;
  const currentSceneElapsedSec = currentScene ? sceneElapsedMap[currentScene.id] ?? 0 : 0;

  useEffect(() => {
    if (!running || !currentScene) return;
    const currentId = currentScene.id;
    const id = window.setInterval(() => {
      setTotalElapsedSec((prev) => prev + 1);
      setSceneElapsedMap((prev) => ({
        ...prev,
        [currentId]: (prev[currentId] ?? 0) + 1,
      }));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, currentScene]);

  const toggleStumbleScene = useCallback((sceneId: string) => {
    setStumbleSceneIds((prev) =>
      prev.includes(sceneId) ? prev.filter((id) => id !== sceneId) : [...prev, sceneId]
    );
  }, []);

  const handleReset = useCallback(() => {
    setRunning(false);
    setTotalElapsedSec(0);
    setSceneElapsedMap({});
    setSavedToast('');
    setSaveError('');
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setRunning((v) => !v);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReset();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        if (scenes.length > 0) {
          e.preventDefault();
          setActiveSceneIdx((idx) => Math.min(scenes.length - 1, idx + 1));
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        if (scenes.length > 0) {
          e.preventDefault();
          setActiveSceneIdx((idx) => Math.max(0, idx - 1));
        }
      } else if ((e.key === 'k' || e.key === 'K') && currentScene) {
        e.preventDefault();
        toggleStumbleScene(currentScene.id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentScene, handleReset, scenes.length, toggleStumbleScene]);

  const handleSaveRun = async () => {
    if (scenes.length === 0 || saving) return;
    setRunning(false);
    setSaving(true);
    setSaveError('');
    setSavedToast('');

    const cleanNotes: Record<string, string> = {};
    for (const [sceneId, note] of Object.entries(stumbleNotes)) {
      const trimmed = note.trim();
      if (trimmed) {
        cleanNotes[sceneId] = trimmed;
      }
    }

    const cleanPerScene: Record<string, number> = {};
    for (const [sceneId, sec] of Object.entries(sceneElapsedMap)) {
      if (sec > 0) {
        cleanPerScene[sceneId] = sec;
      }
    }

    try {
      const res = await postStudioState({
        action: 'record_rehearsal',
        slug: packet.slug,
        durationSec: totalElapsedSec,
        targetTotalSec: totalTargetSec,
        stumbleSceneIds,
        ...(Object.keys(cleanNotes).length > 0 ? { stumbleNotes: cleanNotes } : {}),
        ...(Object.keys(cleanPerScene).length > 0 ? { perSceneActualSec: cleanPerScene } : {}),
      });
      const latestRun = res.state.packets[packet.slug]?.rehearsals[0];
      const overtimeSec = latestRun?.overtimeSec ?? 0;
      setSavedToast(
        `已保存本次排练：总用时 ${formatMmSs(totalElapsedSec)}（${
          overtimeSec > 0 ? `超时 +${overtimeSec}s` : '节奏达标'
        }，卡顿 ${stumbleSceneIds.length} 幕）`
      );
      await onStateUpdated?.('已保存提词排练记录至 .kb/studio-state.json');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存排练记录失败');
    } finally {
      setSaving(false);
    }
  };

  if (scenes.length === 0 || !currentScene) {
    return (
      <section className="rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6 text-xs text-[var(--ink-secondary)]">
        当前制作包暂无可用于提词排练的 <code>&lt;!-- studio:scene ... --&gt;</code> 分镜；请先补充{' '}
        <code>02-video-script.md</code>。
      </section>
    );
  }

  const totalRatio = totalTargetSec > 0 ? totalElapsedSec / totalTargetSec : 0;
  const totalOver = totalTargetSec > 0 && totalElapsedSec > totalTargetSec;
  const totalWarning = !totalOver && totalTargetSec > 0 && totalRatio >= 0.85;

  const totalTimerTone = totalOver
    ? 'border-[#FECACA] bg-[#FEE2E2] text-[#B91C1C]'
    : totalWarning
      ? 'border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]'
      : 'border-[var(--line-hairline)] bg-[var(--bg-tint)] text-[var(--ink-primary)]';
  const totalBarTone = totalOver
    ? 'bg-[#DC2626]'
    : totalWarning
      ? 'bg-[#D97706]'
      : 'bg-[var(--accent-primary)]';

  const sceneRemainingSec = currentSceneTargetSec - currentSceneElapsedSec;
  const sceneOver = currentSceneTargetSec > 0 && sceneRemainingSec < 0;
  const sceneWarning =
    !sceneOver && currentSceneTargetSec > 0 && currentSceneElapsedSec / currentSceneTargetSec >= 0.8;
  const sceneRatio = currentSceneTargetSec > 0 ? currentSceneElapsedSec / currentSceneTargetSec : 0;
  const sceneCountdownTone = sceneOver
    ? 'border-[#FECACA] bg-[#FEE2E2] text-[#B91C1C]'
    : sceneWarning
      ? 'border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]'
      : 'border-emerald-200 bg-emerald-50 text-emerald-800';

  const isCurrentStumbled = stumbleSceneIds.includes(currentScene.id);
  const recentRuns = packetState?.rehearsals ?? [];
  const referencedAsset = currentScene.resolvedSourceAssetId
    ? storyboard.articleAssets.find((a) => a.assetId === currentScene.resolvedSourceAssetId)
    : undefined;

  return (
    <div className="space-y-4">
      {/* Global Pacing Timer Bar (matching PacingTimerBar UX + Save Rehearsal Run) */}
      <section className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div
              className={`flex items-baseline gap-1.5 rounded-lg border px-3 py-1.5 font-mono tabular-nums ${totalTimerTone}`}
            >
              <span className="text-xl font-bold tracking-tight">
                {formatMmSs(totalElapsedSec)}
              </span>
              <span className="text-xs opacity-75">
                / {totalTargetSec > 0 ? formatMmSs(totalTargetSec) : '未限'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRunning((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                  running
                    ? 'bg-[var(--ink-primary)] text-white hover:opacity-90'
                    : 'bg-[var(--accent-primary)] text-white hover:bg-blue-800'
                }`}
              >
                {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                <span>
                  {running ? '暂停排练 (T)' : totalElapsedSec > 0 ? '继续排练 (T)' : '开始排练 (T)'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                title="重置计时 (R)"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置 (R)</span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveRun()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#B7E4C7] bg-[#E7F6EC] px-3 py-2 text-sm font-semibold text-[#136C3E] transition-colors hover:bg-[#d7f0df] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? '保存中…' : '保存本次排练记录'}</span>
              </button>
            </div>
          </div>

          <div className="flex min-w-[220px] flex-1 flex-wrap items-center justify-end gap-3">
            <div className="h-2.5 w-full max-w-[220px] overflow-hidden rounded-full bg-[var(--bg-tint)]">
              <div
                className={`h-full transition-all duration-300 ${totalBarTone}`}
                style={{
                  width: `${
                    totalTargetSec > 0
                      ? Math.min(100, Math.round(totalRatio * 100))
                      : totalElapsedSec > 0
                        ? 100
                        : 0
                  }%`,
                }}
              />
            </div>

            {totalOver && (
              <span className="font-mono text-xs font-bold tabular-nums text-[#B91C1C]">
                总时长超时 +{totalElapsedSec - totalTargetSec}s（建议精简口播枝节）
              </span>
            )}
            {!totalOver && totalWarning && (
              <span className="font-mono text-xs font-semibold tabular-nums text-[#92400E]">
                总剩余 {totalTargetSec - totalElapsedSec}s · 准备收尾
              </span>
            )}
            {!totalOver && !totalWarning && recentRuns.length > 0 && (
              <span className="font-mono text-xs tabular-nums text-[var(--ink-secondary)]">
                近期用时：{recentRuns.slice(0, 3).map((r) => formatMmSs(r.durationSec)).join(' ← ')}
              </span>
            )}
          </div>
        </div>

        {/* Scene Strip Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line-hairline)] pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {scenes.map((scene, idx) => {
              const active = idx === safeSceneIdx;
              const stumbled = stumbleSceneIds.includes(scene.id);
              const elapsed = sceneElapsedMap[scene.id] ?? 0;
              return (
                <button
                  key={`${scene.order}-${scene.id}`}
                  type="button"
                  onClick={() => setActiveSceneIdx(idx)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]'
                      : stumbled
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <span className="font-mono text-[10px]">
                    #{String(scene.order).padStart(2, '0')}
                  </span>
                  <span>{scene.id}</span>
                  <span className="font-mono text-[10px] opacity-75">
                    {elapsed > 0 ? `${elapsed}s/` : ''}
                    {scene.targetSec || scene.estimatedSec}s
                  </span>
                  {stumbled && <Flag className="h-3 w-3 text-amber-600" />}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setLargeFont((v) => !v)}
              className="rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              {largeFont ? '标准字号' : '超大提词字号'}
            </button>
            <span className="hidden font-mono text-[11px] text-[var(--ink-secondary)] lg:inline">
              快捷键：T 计时 · R 重置 · ←/→ 切幕 · K 标卡顿
            </span>
          </div>
        </div>
      </section>

      {savedToast && (
        <div className="flex items-center gap-2 rounded-lg border border-[#B7E4C7] bg-[#E7F6EC] px-3.5 py-2 text-xs font-medium text-[#136C3E]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedToast}</span>
        </div>
      )}

      {saveError && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Main Teleprompter Stage + Animation Cue Sidecar */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Large Oral Script Teleprompter */}
        <section className="flex flex-col justify-between space-y-5 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 lg:col-span-8">
          <div className="space-y-4">
            {/* Current Scene Header & Per-Scene Countdown */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line-hairline)] pb-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[var(--ink-primary)] px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
                    Scene {String(currentScene.order).padStart(2, '0')} / {scenes.length}
                  </span>
                  <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--ink-primary)]">
                    {currentScene.id}
                  </span>
                  <span className="rounded border border-violet-200 bg-violet-50 px-2 py-0.5 font-mono text-xs font-medium text-violet-800">
                    {currentScene.type}
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-bold text-[var(--ink-primary)]">
                  {currentScene.heading}
                </h3>
              </div>

              <div className="flex flex-col items-end gap-1.5">
                <div
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${sceneCountdownTone}`}
                >
                  <Clock className="h-4 w-4" />
                  <span>
                    {currentSceneTargetSec > 0
                      ? sceneOver
                        ? `本幕超时 +${Math.abs(sceneRemainingSec)}s`
                        : `本幕倒计时 ${formatMmSs(sceneRemainingSec)}`
                      : `本幕已用 ${formatMmSs(currentSceneElapsedSec)}`}
                  </span>
                </div>
                {currentSceneTargetSec > 0 && (
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-32 overflow-hidden rounded-full bg-[var(--bg-tint)]">
                      <div
                        className={`h-full transition-all duration-300 ${
                          sceneOver
                            ? 'bg-[#DC2626]'
                            : sceneWarning
                              ? 'bg-[#D97706]'
                              : 'bg-emerald-600'
                        }`}
                        style={{ width: `${Math.min(100, Math.round(sceneRatio * 100))}%` }}
                      />
                    </div>
                    <span className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                      目标 {currentSceneTargetSec}s
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Large Readable Teleprompter Prose */}
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/60 p-5 sm:p-7">
              <div className="mb-3 flex items-center justify-between text-xs font-semibold text-[var(--ink-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <Mic className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>提词口播逐字稿（高亮词为重音与停顿锚点）</span>
                </span>
                <span className="font-mono text-[11px]">
                  估算语速 {currentScene.estimatedSec}s
                </span>
              </div>

              <div
                className={`max-w-[58ch] font-medium text-[var(--ink-primary)] ${
                  largeFont
                    ? 'text-2xl leading-[1.95] sm:text-[28px]'
                    : 'text-xl leading-[1.85] sm:text-[22px]'
                }`}
              >
                {renderNarrationWithBoldAnchors(currentScene.narrationMarkdown, {
                  splitParagraphs: true,
                  anchorClassName:
                    'mx-1 inline-block rounded-md border border-blue-200 bg-[var(--accent-soft)] px-2 py-0.5 font-bold text-[#0B193D]',
                  emptyFallback: (
                    <p className="italic text-[var(--ink-secondary)]">
                      （当前 Scene 暂无引用块 `&gt;` 口播逐字稿）
                    </p>
                  ),
                })}
              </div>

              {currentScene.anchors.length > 0 && (
                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--line-hairline)] pt-3">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink-secondary)]">
                    <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                    <span>重音停顿锚点</span>
                  </span>
                  {currentScene.anchors.map((anchor, idx) => (
                    <span
                      key={idx}
                      className="rounded-md border border-blue-200 bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[#0B193D]"
                    >
                      {anchor}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Stumble Action + Scene Navigation */}
          <div className="space-y-3 border-t border-[var(--line-hairline)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleStumbleScene(currentScene.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    isCurrentStumbled
                      ? 'border-amber-400 bg-amber-100 text-amber-950'
                      : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900'
                  }`}
                >
                  <Flag className={`h-3.5 w-3.5 ${isCurrentStumbled ? 'fill-amber-600 text-amber-700' : ''}`} />
                  <span>{isCurrentStumbled ? '已标记卡顿（点击取消）' : '标记本幕卡顿 (K)'}</span>
                </button>

                {stumbleSceneIds.length > 0 && (
                  <span className="font-mono text-[11px] text-amber-800">
                    本轮卡顿：{stumbleSceneIds.join(', ')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeSceneIdx === 0}
                  onClick={() => setActiveSceneIdx((idx) => Math.max(0, idx - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>上一幕</span>
                </button>
                <button
                  type="button"
                  disabled={safeSceneIdx >= scenes.length - 1}
                  onClick={() => setActiveSceneIdx((idx) => Math.min(scenes.length - 1, idx + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span>下一幕</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {isCurrentStumbled && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
                <label className="block space-y-1.5">
                  <span className="text-[11px] font-semibold text-amber-900">
                    卡顿备注（可选 · 保存排练时写入 `.kb/studio-state.json`）
                  </span>
                  <input
                    type="text"
                    value={stumbleNotes[currentScene.id] ?? ''}
                    onChange={(e) =>
                      setStumbleNotes((prev) => ({
                        ...prev,
                        [currentScene.id]: e.target.value,
                      }))
                    }
                    placeholder="例如：专有名词衔接太密，需要加半秒停顿或拆短句"
                    className="w-full rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>
              </div>
            )}
          </div>
        </section>

        {/* Right Sidecar: Current Scene Animation Steps & SFX + Recent Runs */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between border-b border-[var(--line-hairline)] pb-2.5">
              <div className="flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-[var(--accent-primary)]" />
                <h4 className="text-sm font-bold text-[var(--ink-primary)]">
                  侧边动画提示预览
                </h4>
              </div>
              <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                {currentScene.visual.steps.length} 步
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {currentScene.visual.layout && (
                <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[var(--ink-primary)]">
                  layout: {currentScene.visual.layout}
                </span>
              )}
              {currentScene.visual.sourceAsset && (
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-emerald-800">
                  asset: {currentScene.visual.sourceAsset}
                </span>
              )}
              {currentScene.visual.codeHighlight && (
                <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-sky-800">
                  highlight: {currentScene.visual.codeHighlight}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded border border-violet-200 bg-violet-50 px-2 py-0.5 font-mono text-violet-900">
                <Volume2 className="h-3 w-3" />
                <span>sfx: {currentScene.visual.audioSfx || '无音效'}</span>
              </span>
            </div>

            {currentScene.visual.steps.length === 0 ? (
              <p className="text-xs italic text-[var(--ink-secondary)]">
                当前 Scene 暂无 `yaml visual` 动画步骤指令。
              </p>
            ) : (
              <ol className="space-y-2">
                {currentScene.visual.steps.map((step, idx) => {
                  const nextStep = currentScene.visual.steps[idx + 1];
                  const isTriggered =
                    step.atSec !== null && currentSceneElapsedSec >= step.atSec;
                  const isCurrentCue =
                    isTriggered &&
                    (!nextStep ||
                      nextStep.atSec === null ||
                      currentSceneElapsedSec < nextStep.atSec);

                  return (
                    <li
                      key={idx}
                      className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
                        isCurrentCue
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/60 ring-1 ring-[var(--accent-primary)]/25'
                          : isTriggered
                            ? 'border-emerald-200 bg-emerald-50/50'
                            : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                            {step.at}
                          </span>
                          <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-800">
                            {step.action}
                          </span>
                        </div>
                        {isCurrentCue && (
                          <span className="font-mono text-[10px] font-bold text-[var(--accent-primary)]">
                            当前画面
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[var(--ink-primary)]">
                        {formatStepTargetSummary(step.target)}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {referencedAsset && (
              <div className="border-t border-[var(--line-hairline)] pt-2.5">
                <div className="mb-1 text-[11px] font-semibold text-[var(--ink-secondary)]">
                  关联视觉资产：{referencedAsset.title}
                </div>
                <pre className="max-h-36 overflow-auto rounded-md bg-[#0f172a] p-2 font-mono text-[10px] leading-relaxed text-slate-100">
                  <code>{referencedAsset.content}</code>
                </pre>
              </div>
            )}
          </div>

          {/* Recent Rehearsal Runs Summary */}
          <div className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between border-b border-[var(--line-hairline)] pb-2.5">
              <div className="flex items-center gap-1.5">
                <History className="h-4 w-4 text-[var(--accent-primary)]" />
                <h4 className="text-sm font-bold text-[var(--ink-primary)]">
                  近期排练记录
                </h4>
              </div>
              <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                共 {recentRuns.length} 次
              </span>
            </div>

            {recentRuns.length === 0 ? (
              <p className="text-xs text-[var(--ink-secondary)]">
                暂无排练记录；完成试读后点击「保存本次排练记录」即可落盘至{' '}
                <code>.kb/studio-state.json</code>。
              </p>
            ) : (
              <ul className="space-y-2">
                {recentRuns.slice(0, 5).map((run) => {
                  const over = run.overtimeSec > 0;
                  return (
                    <li
                      key={run.id}
                      className="space-y-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/70 p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono tabular-nums">
                          <span className="font-bold text-[var(--ink-primary)]">
                            {formatMmSs(run.durationSec)}
                          </span>
                          <span className="text-[11px] text-[var(--ink-secondary)]">
                            / {formatMmSs(run.targetTotalSec)}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              over
                                ? 'border-rose-200 bg-rose-50 text-rose-700'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {over ? `超时 +${run.overtimeSec}s` : '达标'}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[var(--ink-secondary)]">
                          {formatRunTimestamp(run.timestamp)}
                        </span>
                      </div>

                      {run.stumbleSceneIds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 text-[11px]">
                          <span className="font-medium text-amber-800">卡顿：</span>
                          {run.stumbleSceneIds.map((id) => (
                            <span
                              key={id}
                              className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900"
                            >
                              {id}
                            </span>
                          ))}
                        </div>
                      )}

                      {run.stumbleNotes && (
                        <div className="text-[11px] text-[var(--ink-secondary)]">
                          {typeof run.stumbleNotes === 'string'
                            ? run.stumbleNotes
                            : Object.entries(run.stumbleNotes)
                                .map(([sid, note]) => `${sid}: ${note}`)
                                .join(' · ')}
                        </div>
                      )}

                      {run.perSceneActualSec && Object.keys(run.perSceneActualSec).length > 0 && (
                        <div className="flex flex-wrap gap-1 font-mono text-[10px] text-[var(--ink-secondary)]">
                          {Object.entries(run.perSceneActualSec).map(([sid, sec]) => (
                            <span
                              key={sid}
                              className="rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5"
                            >
                              {sid}:{sec}s
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
