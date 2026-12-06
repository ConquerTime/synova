'use client';

import { Moon, Orbit, RotateCcw, Sparkles, Sun, X } from 'lucide-react';
import {
  PLANET_PRESETS,
  type PlanetColorBy,
  type PlanetGraphConfig,
  type PlanetTheme,
} from '@/lib/kb/planet-graph';

interface PlanetConfigPanelProps {
  config: PlanetGraphConfig;
  tagCount: number;
  studioCount?: number;
  onChange: (patch: Partial<PlanetGraphConfig>) => void;
  onResetConfig: () => void;
  onReheat: () => void;
  onClose: () => void;
}

interface SliderRowProps {
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  isCosmos: boolean;
  onChangeValue: (val: number) => void;
}

function SliderRow({
  label,
  valueText,
  value,
  min,
  max,
  step,
  isCosmos,
  onChangeValue,
}: SliderRowProps) {
  return (
    <label className="block space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className={isCosmos ? 'text-slate-300' : 'text-[var(--ink-secondary)]'}>
          {label}
        </span>
        <span
          className={`font-mono font-medium tabular-nums ${
            isCosmos ? 'text-slate-100' : 'text-[var(--ink-primary)]'
          }`}
        >
          {valueText}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChangeValue(Number(e.target.value))}
        className={`h-1.5 w-full cursor-pointer ${
          isCosmos ? 'accent-sky-400' : 'accent-blue-600'
        }`}
      />
    </label>
  );
}

const COLOR_BY_OPTIONS: ReadonlyArray<{ val: PlanetColorBy; label: string }> = [
  { val: 'layer', label: '按四层' },
  { val: 'domain', label: '按领域' },
  { val: 'mastery', label: '按掌握度' },
];

export function PlanetConfigPanel({
  config,
  tagCount,
  studioCount = 0,
  onChange,
  onResetConfig,
  onReheat,
  onClose,
}: PlanetConfigPanelProps) {
  const isCosmos = config.theme === 'cosmos';

  const sectionBorder = isCosmos
    ? 'border-slate-700/70'
    : 'border-[var(--line-hairline)]';
  const subLabel = isCosmos ? 'text-slate-400' : 'text-[var(--ink-secondary)]';
  const toggleText = isCosmos ? 'text-slate-200' : 'text-[var(--ink-primary)]';

  return (
    <div
      className={`absolute right-3 top-3 z-20 max-h-[calc(100%-24px)] w-[308px] overflow-y-auto rounded-xl border p-3.5 text-xs shadow-xl backdrop-blur-md ${
        isCosmos
          ? 'border-slate-700/80 bg-slate-900/92 text-slate-100'
          : 'border-[var(--line-hairline)] bg-white/95 text-[var(--ink-primary)]'
      }`}
    >
      {/* Header */}
      <div className={`flex items-center justify-between border-b pb-2 ${sectionBorder}`}>
        <div className="flex items-center gap-1.5 font-semibold">
          <Orbit className={`h-3.5 w-3.5 ${isCosmos ? 'text-sky-400' : 'text-blue-600'}`} />
          <span>Obsidian 星图参数</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`rounded p-1 transition ${
            isCosmos
              ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
              : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]'
          }`}
          title="收起设置面板 (Esc)"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Presets */}
      <div className="mt-3 space-y-1.5">
        <div className={`text-[11px] font-semibold ${subLabel}`}>快捷预设</div>
        <div className="grid grid-cols-2 gap-1.5">
          {PLANET_PRESETS.map((preset) => {
            const matched =
              config.theme === preset.patch.theme &&
              Math.abs(config.repelForce - (preset.patch.repelForce ?? 0)) < 1 &&
              Math.abs(config.linkDistance - (preset.patch.linkDistance ?? 0)) < 1;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => onChange(preset.patch)}
                className={`rounded-lg border px-2 py-1.5 text-left text-[11px] font-medium transition ${
                  matched
                    ? isCosmos
                      ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                      : 'border-blue-500 bg-blue-50 text-blue-800'
                    : isCosmos
                      ? 'border-slate-700/80 bg-slate-800/70 text-slate-200 hover:border-slate-500'
                      : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-slate-300'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters */}
      <div className={`mt-3.5 space-y-2 border-t pt-3 ${sectionBorder}`}>
        <div className={`text-[11px] font-semibold ${subLabel}`}>过滤器</div>

        <label
          className={`flex cursor-pointer items-center justify-between text-[11px] select-none ${toggleText}`}
        >
          <span className="flex items-center gap-1.5">
            <span>显示标签引力节点</span>
            {config.showTags && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  isCosmos
                    ? 'bg-pink-500/20 text-pink-300'
                    : 'bg-pink-50 text-pink-700'
                }`}
              >
                {tagCount} 个
              </span>
            )}
          </span>
          <input
            type="checkbox"
            checked={config.showTags}
            onChange={(e) => onChange({ showTags: e.target.checked })}
            className={`h-3.5 w-3.5 rounded ${
              isCosmos ? 'accent-sky-400' : 'accent-blue-600'
            }`}
          />
        </label>

        <label
          className={`flex cursor-pointer items-center justify-between text-[11px] select-none ${toggleText}`}
        >
          <span>显示孤立星球</span>
          <input
            type="checkbox"
            checked={config.showOrphans}
            onChange={(e) => onChange({ showOrphans: e.target.checked })}
            className={`h-3.5 w-3.5 rounded ${
              isCosmos ? 'accent-sky-400' : 'accent-blue-600'
            }`}
          />
        </label>

        <label
          className={`flex cursor-pointer items-center justify-between text-[11px] select-none ${toggleText}`}
        >
          <span className="flex items-center gap-1.5">
            <span>显示创作作品（Studio 出站图层）</span>
            {config.showStudioOutbound && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  isCosmos
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'bg-cyan-50 text-cyan-700'
                }`}
              >
                {studioCount} 篇
              </span>
            )}
          </span>
          <input
            type="checkbox"
            checked={config.showStudioOutbound}
            onChange={(e) => onChange({ showStudioOutbound: e.target.checked })}
            className={`h-3.5 w-3.5 rounded ${
              isCosmos ? 'accent-cyan-400' : 'accent-cyan-600'
            }`}
          />
        </label>
      </div>

      {/* Display */}
      <div className={`mt-3.5 space-y-2.5 border-t pt-3 ${sectionBorder}`}>
        <div className={`text-[11px] font-semibold ${subLabel}`}>外观与显示</div>

        <div className="space-y-1">
          <div className={`text-[11px] ${subLabel}`}>画布主题</div>
          <div
            className={`grid grid-cols-2 gap-1 rounded-lg border p-0.5 ${
              isCosmos
                ? 'border-slate-700/80 bg-slate-950/60'
                : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]'
            }`}
          >
            {(
              [
                { val: 'cosmos', label: '深空星海', icon: Moon },
                { val: 'paper', label: '浅色纸面', icon: Sun },
              ] as ReadonlyArray<{ val: PlanetTheme; label: string; icon: typeof Moon }>
            ).map((opt) => {
              const Icon = opt.icon;
              const active = config.theme === opt.val;
              return (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => onChange({ theme: opt.val })}
                  className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? isCosmos
                        ? 'bg-sky-500 text-slate-950 shadow-sm'
                        : 'bg-blue-600 text-white shadow-sm'
                      : isCosmos
                        ? 'text-slate-300 hover:text-white'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <div className={`text-[11px] ${subLabel}`}>星球着色</div>
          <div className="grid grid-cols-3 gap-1">
            {COLOR_BY_OPTIONS.map((opt) => {
              const active = config.colorBy === opt.val;
              return (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => onChange({ colorBy: opt.val })}
                  className={`rounded-md border px-1.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? isCosmos
                        ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                        : 'border-blue-600 bg-blue-50 text-blue-800'
                      : isCosmos
                        ? 'border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-slate-500'
                        : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:border-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5 pt-0.5">
          <label
            className={`flex cursor-pointer items-center justify-between text-[11px] select-none ${toggleText}`}
          >
            <span>显示方向箭头</span>
            <input
              type="checkbox"
              checked={config.showArrows}
              onChange={(e) => onChange({ showArrows: e.target.checked })}
              className={`h-3.5 w-3.5 rounded ${
                isCosmos ? 'accent-sky-400' : 'accent-blue-600'
              }`}
            />
          </label>
          {isCosmos && (
            <label
              className={`flex cursor-pointer items-center justify-between text-[11px] select-none ${toggleText}`}
            >
              <span>深空微星尘</span>
              <input
                type="checkbox"
                checked={config.showStarfield}
                onChange={(e) => onChange({ showStarfield: e.target.checked })}
                className="h-3.5 w-3.5 rounded accent-sky-400"
              />
            </label>
          )}
        </div>

        <SliderRow
          label="文字淡出阈值"
          valueText={`${config.textFadeThreshold.toFixed(2)}x`}
          value={config.textFadeThreshold}
          min={0.25}
          max={2.2}
          step={0.05}
          isCosmos={isCosmos}
          onChangeValue={(v) => onChange({ textFadeThreshold: v })}
        />
        <SliderRow
          label="星球大小"
          valueText={`${config.nodeSizeScale.toFixed(2)}x`}
          value={config.nodeSizeScale}
          min={0.4}
          max={1.8}
          step={0.05}
          isCosmos={isCosmos}
          onChangeValue={(v) => onChange({ nodeSizeScale: v })}
        />
        <SliderRow
          label="连线粗细"
          valueText={`${config.linkThickness.toFixed(2)}x`}
          value={config.linkThickness}
          min={0.5}
          max={2.5}
          step={0.05}
          isCosmos={isCosmos}
          onChangeValue={(v) => onChange({ linkThickness: v })}
        />
      </div>

      {/* Forces */}
      <div className={`mt-3.5 space-y-2.5 border-t pt-3 ${sectionBorder}`}>
        <div className={`text-[11px] font-semibold ${subLabel}`}>
          物理引力 (Forces)
        </div>

        <SliderRow
          label="向心力 (Center)"
          valueText={config.centerForce.toFixed(2)}
          value={config.centerForce}
          min={0.01}
          max={0.35}
          step={0.01}
          isCosmos={isCosmos}
          onChangeValue={(v) => onChange({ centerForce: v })}
        />
        <SliderRow
          label="星球斥力 (Repel)"
          valueText={`${Math.round(config.repelForce)}`}
          value={config.repelForce}
          min={60}
          max={700}
          step={10}
          isCosmos={isCosmos}
          onChangeValue={(v) => onChange({ repelForce: v })}
        />
        <SliderRow
          label="连线弹力 (Link Force)"
          valueText={config.linkForce.toFixed(2)}
          value={config.linkForce}
          min={0.05}
          max={1.2}
          step={0.05}
          isCosmos={isCosmos}
          onChangeValue={(v) => onChange({ linkForce: v })}
        />
        <SliderRow
          label="连线距离 (Distance)"
          valueText={`${Math.round(config.linkDistance)}px`}
          value={config.linkDistance}
          min={40}
          max={220}
          step={4}
          isCosmos={isCosmos}
          onChangeValue={(v) => onChange({ linkDistance: v })}
        />
      </div>

      {/* Footer Actions */}
      <div className={`mt-3.5 flex flex-col gap-1.5 border-t pt-3 ${sectionBorder}`}>
        <button
          type="button"
          onClick={onReheat}
          className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
            isCosmos
              ? 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
              : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>重新扰动平衡</span>
        </button>
        <button
          type="button"
          onClick={onResetConfig}
          className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
            isCosmos
              ? 'border-slate-700/80 bg-slate-800/70 text-slate-300 hover:border-slate-500 hover:text-white'
              : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-slate-300 hover:text-[var(--ink-primary)]'
          }`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>恢复默认参数</span>
        </button>
      </div>
    </div>
  );
}
