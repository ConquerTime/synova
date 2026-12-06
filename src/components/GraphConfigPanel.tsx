'use client';

import { GitBranch, Layers, Move, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  GRAPH_PRESETS,
  type DagreAlign,
  type DagreRanker,
  type EdgeLabelMode,
  type GraphBgVariant,
  type GraphConfig,
  type GraphDirection,
  type GraphEdgeType,
  type LayerSortBy,
} from '@/lib/kb/graph-layout';

interface GraphConfigPanelProps {
  config: GraphConfig;
  onChange: (patch: Partial<GraphConfig>) => void;
  onApplyPreset: (patch: Partial<GraphConfig>) => void;
  onResetConfig: () => void;
  manualDragCount: number;
  onResetManualPositions: () => void;
  onClose: () => void;
  showMiniMap: boolean;
}

interface SliderFieldProps {
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChangeValue: (val: number) => void;
}

function SliderField({
  label,
  valueText,
  value,
  min,
  max,
  step,
  onChangeValue,
}: SliderFieldProps) {
  return (
    <label className="block space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[var(--ink-secondary)]">{label}</span>
        <span className="font-mono font-medium text-[var(--ink-primary)] tabular-nums">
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
        className="h-1.5 w-full cursor-pointer accent-blue-600"
      />
    </label>
  );
}

const DIRECTION_OPTIONS: ReadonlyArray<{ val: GraphDirection; label: string }> = [
  { val: 'TB', label: '自上而下 (TB)' },
  { val: 'LR', label: '从左到右 (LR)' },
  { val: 'BT', label: '自下而上 (BT)' },
  { val: 'RL', label: '从右到左 (RL)' },
];

const LAYER_SORT_OPTIONS: ReadonlyArray<{ val: LayerSortBy; label: string }> = [
  { val: 'domain', label: '按领域' },
  { val: 'degree', label: '按连接度' },
  { val: 'title', label: '按标题' },
];

const RANKER_OPTIONS: ReadonlyArray<{ val: DagreRanker; label: string }> = [
  { val: 'network-simplex', label: 'network-simplex (均衡)' },
  { val: 'tight-tree', label: 'tight-tree (紧凑)' },
  { val: 'longest-path', label: 'longest-path (快速)' },
];

const ALIGN_OPTIONS: ReadonlyArray<{ val: DagreAlign; label: string }> = [
  { val: 'none', label: '默认居中' },
  { val: 'UL', label: 'UL (上左)' },
  { val: 'UR', label: 'UR (上右)' },
  { val: 'DL', label: 'DL (下左)' },
  { val: 'DR', label: 'DR (下右)' },
];

const EDGE_TYPE_OPTIONS: ReadonlyArray<{ val: GraphEdgeType; label: string }> = [
  { val: 'default', label: '贝塞尔' },
  { val: 'smoothstep', label: '圆角折线' },
  { val: 'step', label: '直角折线' },
  { val: 'straight', label: '直线' },
];

const EDGE_LABEL_OPTIONS: ReadonlyArray<{ val: EdgeLabelMode; label: string }> = [
  { val: 'focus', label: '聚焦时' },
  { val: 'always', label: '常驻' },
  { val: 'never', label: '隐藏' },
];

const BG_VARIANT_OPTIONS: ReadonlyArray<{ val: GraphBgVariant; label: string }> = [
  { val: 'dots', label: '点阵' },
  { val: 'lines', label: '网格' },
  { val: 'cross', label: '十字' },
  { val: 'none', label: '无' },
];

const TOGGLE_ITEMS: ReadonlyArray<{
  key: 'compactNodes' | 'animatePrereq' | 'nodesDraggable' | 'showMiniMap' | 'autoFitOnChange';
  label: string;
}> = [
  { key: 'compactNodes', label: '紧凑卡片' },
  { key: 'animatePrereq', label: '前置依赖动画' },
  { key: 'nodesDraggable', label: '允许拖拽微调节点' },
  { key: 'showMiniMap', label: '显示小地图' },
  { key: 'autoFitOnChange', label: '调参后自动适配视角' },
];

export function GraphConfigPanel({
  config,
  onChange,
  onApplyPreset,
  onResetConfig,
  manualDragCount,
  onResetManualPositions,
  onClose,
  showMiniMap,
}: GraphConfigPanelProps) {
  return (
    <div
      className={`absolute right-3 top-3 z-20 w-[304px] overflow-y-auto rounded-xl border border-[var(--line-hairline)] bg-white/95 p-3.5 text-xs shadow-lg backdrop-blur ${
        showMiniMap ? 'max-h-[calc(100%-140px)]' : 'max-h-[calc(100%-24px)]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--line-hairline)] pb-2">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
          <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600" />
          <span>React Flow 布局配置</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
          title="收起配置面板 (Esc)"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Presets */}
      <div className="mt-3 space-y-1.5">
        <div className="text-[11px] font-semibold text-[var(--ink-secondary)]">
          快捷预设
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {GRAPH_PRESETS.map((preset) => {
            const isMatched =
              config.layoutMode === preset.patch.layoutMode &&
              config.direction === preset.patch.direction &&
              (preset.patch.compactNodes === undefined ||
                config.compactNodes === preset.patch.compactNodes);
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => onApplyPreset(preset.patch)}
                className={`rounded-lg border px-2 py-1.5 text-left text-[11px] font-medium transition ${
                  isMatched
                    ? 'border-blue-500 bg-blue-50 text-blue-800'
                    : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-slate-300'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Layout Section */}
      <div className="mt-3.5 space-y-2.5 border-t border-[var(--line-hairline)] pt-3">
        <div className="text-[11px] font-semibold text-[var(--ink-secondary)]">
          布局结构
        </div>

        <div className="space-y-1">
          <div className="text-[11px] text-[var(--ink-secondary)]">布局算法</div>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => onChange({ layoutMode: 'layered' })}
              className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                config.layoutMode === 'layered'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Layers className="h-3 w-3" />
              <span>四层规整</span>
            </button>
            <button
              type="button"
              onClick={() => onChange({ layoutMode: 'dagre' })}
              className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                config.layoutMode === 'dagre'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <GitBranch className="h-3 w-3" />
              <span>拓扑依赖</span>
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-[11px] text-[var(--ink-secondary)]">排布方向</div>
          <div className="grid grid-cols-2 gap-1">
            {DIRECTION_OPTIONS.map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => onChange({ direction: opt.val })}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                  config.direction === opt.val
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:border-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {config.layoutMode === 'layered' ? (
          <>
            <SliderField
              label="每排最多节点"
              valueText={`${config.maxNodesPerRow} 个`}
              value={config.maxNodesPerRow}
              min={3}
              max={12}
              step={1}
              onChangeValue={(v) => onChange({ maxNodesPerRow: v })}
            />
            <SliderField
              label="层内换行距"
              valueText={`${config.rowGap}px`}
              value={config.rowGap}
              min={12}
              max={80}
              step={4}
              onChangeValue={(v) => onChange({ rowGap: v })}
            />
            <div className="space-y-1">
              <div className="text-[11px] text-[var(--ink-secondary)]">层内排序</div>
              <div className="grid grid-cols-3 gap-1">
                {LAYER_SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => onChange({ layerSort: opt.val })}
                    className={`rounded-md border px-1.5 py-1 text-[11px] font-medium transition ${
                      config.layerSort === opt.val
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:border-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--ink-secondary)]">
                分层算法 (ranker)
              </span>
              <select
                value={config.ranker}
                onChange={(e) => onChange({ ranker: e.target.value as DagreRanker })}
                className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-primary)]"
              >
                {RANKER_OPTIONS.map((opt) => (
                  <option key={opt.val} value={opt.val}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--ink-secondary)]">
                对齐方式 (align)
              </span>
              <select
                value={config.align}
                onChange={(e) => onChange({ align: e.target.value as DagreAlign })}
                className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-[var(--ink-primary)]"
              >
                {ALIGN_OPTIONS.map((opt) => (
                  <option key={opt.val} value={opt.val}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <SliderField
              label="边间距 (edgesep)"
              valueText={`${config.edgesep}px`}
              value={config.edgesep}
              min={4}
              max={80}
              step={4}
              onChangeValue={(v) => onChange({ edgesep: v })}
            />
          </>
        )}

        <SliderField
          label="节点间距 (nodesep)"
          valueText={`${config.nodesep}px`}
          value={config.nodesep}
          min={8}
          max={140}
          step={4}
          onChangeValue={(v) => onChange({ nodesep: v })}
        />
        <SliderField
          label="层级间距 (ranksep)"
          valueText={`${config.ranksep}px`}
          value={config.ranksep}
          min={24}
          max={220}
          step={4}
          onChangeValue={(v) => onChange({ ranksep: v })}
        />
      </div>

      {/* Edge & Visual Section */}
      <div className="mt-3.5 space-y-2.5 border-t border-[var(--line-hairline)] pt-3">
        <div className="text-[11px] font-semibold text-[var(--ink-secondary)]">
          连线与视觉
        </div>

        <div className="space-y-1">
          <div className="text-[11px] text-[var(--ink-secondary)]">连线样式</div>
          <div className="grid grid-cols-2 gap-1">
            {EDGE_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => onChange({ edgeType: opt.val })}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                  config.edgeType === opt.val
                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                    : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:border-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-[11px] text-[var(--ink-secondary)]">边标签显示</div>
          <div className="grid grid-cols-3 gap-1">
            {EDGE_LABEL_OPTIONS.map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => onChange({ edgeLabelMode: opt.val })}
                className={`rounded-md border px-1.5 py-1 text-[11px] font-medium transition ${
                  config.edgeLabelMode === opt.val
                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                    : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:border-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <SliderField
          label="基础线透明度"
          valueText={`${Math.round(config.edgeOpacity * 100)}%`}
          value={config.edgeOpacity}
          min={0.15}
          max={1.0}
          step={0.05}
          onChangeValue={(v) => onChange({ edgeOpacity: v })}
        />

        <div className="space-y-1">
          <div className="text-[11px] text-[var(--ink-secondary)]">画布背景</div>
          <div className="grid grid-cols-4 gap-1">
            {BG_VARIANT_OPTIONS.map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => onChange({ backgroundVariant: opt.val })}
                className={`rounded-md border px-1.5 py-1 text-[11px] font-medium transition ${
                  config.backgroundVariant === opt.val
                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                    : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:border-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 pt-0.5">
          {TOGGLE_ITEMS.map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center justify-between text-[11px] text-[var(--ink-primary)] select-none"
            >
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={config[item.key]}
                onChange={(e) => onChange({ [item.key]: e.target.checked })}
                className="h-3.5 w-3.5 rounded accent-blue-600"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="mt-3.5 flex flex-col gap-1.5 border-t border-[var(--line-hairline)] pt-3">
        {manualDragCount > 0 && (
          <button
            type="button"
            onClick={onResetManualPositions}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
          >
            <Move className="h-3.5 w-3.5" />
            <span>重置手动位置 ({manualDragCount})</span>
          </button>
        )}
        <button
          type="button"
          onClick={onResetConfig}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:border-slate-300 hover:text-[var(--ink-primary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>恢复默认参数</span>
        </button>
      </div>
    </div>
  );
}
