'use client';

import { useId } from 'react';
import { useKb } from '@/components/KbProvider';

/**
 * Bot selector shared by the capture dialog and the revision-queue drawer.
 * Both read the same `synova.orcaHandoffBot` key through KbProvider, and it
 * renders nothing at all when no local `orca` command exists.
 */
export function OrcaBotPicker({ className = '' }: { className?: string }) {
  const selectId = useId();
  const {
    orcaHandoffAvailable,
    orcaHandoffBots,
    orcaHandoffError,
    orcaSelectedBot,
    setOrcaSelectedBot,
    refreshOrcaHandoff,
  } = useKb();

  if (!orcaHandoffAvailable) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <label
        htmlFor={selectId}
        className="text-[11px] font-medium text-[var(--ink-primary)]"
      >
        Orca bot
      </label>
      <select
        id={selectId}
        aria-label="Orca bot"
        value={orcaSelectedBot ?? ''}
        onChange={(event) => setOrcaSelectedBot(event.target.value)}
        className="max-w-[11rem] rounded border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-primary)] focus:border-violet-500 focus:outline-none"
      >
        <option value="">选择 bot</option>
        {orcaHandoffBots.map((bot) => (
          <option key={bot.name} value={bot.name}>
            {bot.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => void refreshOrcaHandoff()}
        className="text-[10px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline"
      >
        刷新
      </button>
      {orcaHandoffError ? (
        <span className="max-w-full break-words text-[10px] text-red-600">{orcaHandoffError}</span>
      ) : orcaHandoffBots.length === 0 ? (
        <span className="text-[10px] text-[var(--ink-secondary)]">未找到可联系的 bot</span>
      ) : null}
    </div>
  );
}