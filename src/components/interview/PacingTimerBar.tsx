'use client';

import { CheckCircle2, Pause, Play, RotateCcw } from 'lucide-react';

export function formatMmSs(totalSeconds: number): string {
  const abs = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function PacingTimerBar({
  elapsedSeconds,
  targetSeconds,
  running,
  onToggle,
  onReset,
  onSaveRun,
  recentDurations = [],
  canSave = true,
}: {
  elapsedSeconds: number;
  targetSeconds: number;
  running: boolean;
  onToggle: () => void;
  onReset: () => void;
  onSaveRun?: () => void;
  recentDurations?: number[];
  canSave?: boolean;
}) {
  const ratio = targetSeconds > 0 ? elapsedSeconds / targetSeconds : 0;
  const over = elapsedSeconds > targetSeconds;
  const warning = !over && ratio >= 0.85;

  const timerTone = over
    ? 'text-[#B91C1C] bg-[#FEE2E2] border-[#FECACA]'
    : warning
      ? 'text-[#92400E] bg-[#FEF3C7] border-[#FDE68A]'
      : 'text-[var(--ink-primary)] bg-[var(--bg-tint)] border-[var(--line-hairline)]';

  const barTone = over
    ? 'bg-[#DC2626]'
    : warning
      ? 'bg-[#D97706]'
      : 'bg-[var(--accent-primary)]';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
      <div className="flex items-center gap-3">
        <div
          className={`flex items-baseline gap-1.5 rounded-md border px-2.5 py-1 font-mono tabular-nums ${timerTone}`}
        >
          <span className="text-lg font-bold tracking-tight">{formatMmSs(elapsedSeconds)}</span>
          <span className="text-xs opacity-70">/ {formatMmSs(targetSeconds)}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggle}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              running
                ? 'bg-[var(--ink-primary)] text-white hover:opacity-90'
                : 'bg-[var(--accent-primary)] text-white hover:bg-blue-800'
            }`}
          >
            {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{running ? '暂停 (T)' : elapsedSeconds > 0 ? '继续 (T)' : '开始计时 (T)'}</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            title="重置计时 (R)"
            className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">重置</span>
          </button>

          {onSaveRun && (
            <button
              type="button"
              disabled={!canSave || elapsedSeconds < 3}
              onClick={onSaveRun}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#B7E4C7] bg-[#E7F6EC] px-2.5 py-1.5 text-sm font-medium text-[#136C3E] transition-colors hover:bg-[#d7f0df] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>完成并记录本次用时</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex min-w-[200px] flex-1 items-center justify-end gap-4">
        <div className="h-2 w-full max-w-[200px] overflow-hidden rounded-full bg-[var(--bg-tint)]">
          <div
            className={`h-full transition-all duration-300 ${barTone}`}
            style={{ width: `${Math.min(100, Math.round(ratio * 100))}%` }}
          />
        </div>

        {over && (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#B91C1C]">
            超时 +{elapsedSeconds - targetSeconds}s（请裁剪枝节）
          </span>
        )}
        {!over && warning && (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#92400E]">
            剩 {targetSeconds - elapsedSeconds}s · 准备收尾
          </span>
        )}
        {!over && !warning && recentDurations.length > 0 && (
          <span className="hidden font-mono text-xs tabular-nums text-[var(--ink-secondary)] xl:inline">
            近期记录：{recentDurations.slice(0, 3).map(formatMmSs).join(' ← ')}
          </span>
        )}
      </div>
    </div>
  );
}
