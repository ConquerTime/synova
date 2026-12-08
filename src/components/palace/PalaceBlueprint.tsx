'use client';

import { useMemo } from 'react';
import { palaceSceneLabel } from '@/lib/kb/palace';
import {
  PALACE_CANVAS_HEIGHT,
  PALACE_CANVAS_WIDTH,
  computePalaceGeometry,
  type PalaceEdgeLayout,
  type PalaceRoomLayout,
} from '@/lib/kb/palace-geometry';
import type { Palace } from '@/lib/kb/types';

const TONE_STROKE: Record<string, string> = {
  cyan: '#0891b2',
  violet: '#7c3aed',
  amber: '#d97706',
  emerald: '#059669',
  rose: '#e11d48',
};

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function roomFill(
  node: PalaceRoomLayout,
  options: {
    selected: boolean;
    occluded: boolean;
    weak: boolean;
    highlightPattern: string;
  }
): string {
  if (options.occluded) return '#eef2ff';
  if (options.highlightPattern) return `url(#${options.highlightPattern})`;
  if (options.weak) return '#fef3c7';
  return '#ffffff';
}

function RoomNode({
  node,
  palace,
  selected,
  revealed,
  occluded,
  weak,
  highlightPattern,
  onSelect,
}: {
  node: PalaceRoomLayout;
  palace: Palace;
  selected: boolean;
  revealed: boolean;
  occluded: boolean;
  weak: boolean;
  highlightPattern: string;
  onSelect: (roomId: string) => void;
}) {
  const room = palace.rooms.find((candidate) => candidate.id === node.roomId);
  if (!room) return null;
  const hidden = occluded && !revealed;
  const stroke = selected
    ? '#4338ca'
    : weak
      ? '#d97706'
      : node.highlight
        ? '#6366f1'
        : '#cbd5e1';
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`房间 ${room.locusName}`}
      aria-pressed={selected}
      onClick={() => onSelect(room.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(room.id);
        }
      }}
      className="cursor-pointer focus:outline-none"
    >
      <rect
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={10}
        fill={roomFill(node, {
          selected,
          occluded: hidden,
          weak,
          highlightPattern: node.highlight ? highlightPattern : '',
        })}
        stroke={stroke}
        strokeWidth={selected ? 3 : node.highlight ? 2 : 1.25}
        strokeDasharray={hidden ? '5 4' : undefined}
      />
      <text
        x={node.x + 8}
        y={node.y + 16}
        fontSize={10}
        fill="#64748b"
      >
        {palaceSceneLabel(node.scene)}
        {node.highlight ? ' · 重点' : ''}
      </text>
      <text
        x={node.cx}
        y={node.cy - (hidden ? 0 : 3)}
        textAnchor="middle"
        fontSize={13}
        fontWeight={600}
        fill="#0f172a"
      >
        {truncate(room.locusName, 9)}
      </text>
      {hidden ? (
        <text x={node.cx} y={node.cy + 16} textAnchor="middle" fontSize={11} fill="#6366f1">
          遮挡中
        </text>
      ) : (
        <text x={node.cx} y={node.cy + 15} textAnchor="middle" fontSize={10} fill="#475569">
          {truncate(room.techTitle, 12)}
        </text>
      )}
      {weak && (
        <circle cx={node.x + node.width - 10} cy={node.y + 10} r={4} fill="#d97706" />
      )}
    </g>
  );
}

function Edge({ edge }: { edge: PalaceEdgeLayout }) {
  const color = TONE_STROKE[edge.tone ?? ''] ?? '#94a3b8';
  return (
    <g>
      <line
        x1={edge.x1}
        y1={edge.y1}
        x2={edge.x2}
        y2={edge.y2}
        stroke={color}
        strokeWidth={1.5}
        markerEnd="url(#palace-arrow)"
      />
      {edge.label && (
        <g>
          <rect
            x={edge.labelX - edge.labelWidth / 2}
            y={edge.labelY - edge.labelHeight / 2}
            width={edge.labelWidth}
            height={edge.labelHeight}
            rx={5}
            fill="#ffffff"
            stroke="#e2e8f0"
          />
          <text
            x={edge.labelX}
            y={edge.labelY}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={10}
            fill="#475569"
          >
            {edge.label}
          </text>
        </g>
      )}
    </g>
  );
}

/**
 * 原生 React + SVG 蓝图。几何完全来自 `computePalaceGeometry`，
 * 同一份宫殿在 explore / journey / quiz 中共享同一组坐标。
 */
export function PalaceBlueprint({
  palace,
  selectedRoomId,
  revealedRoomIds,
  occluded,
  weakRoomIds,
  onSelectRoom,
}: {
  palace: Palace;
  selectedRoomId: string | null;
  revealedRoomIds: ReadonlySet<string>;
  occluded: boolean;
  weakRoomIds: ReadonlySet<string>;
  onSelectRoom: (roomId: string) => void;
}) {
  const geometry = useMemo(() => computePalaceGeometry(palace), [palace]);
  const highlightPattern = `palace-highlight-${palace.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

  const rowLines = useMemo(() => {
    if (palace.layout !== 'stack') return [];
    const ys = Array.from(new Set(geometry.nodes.map((node) => Math.round(node.cy)))).sort(
      (a, b) => a - b
    );
    return ys.slice(0, -1).map((y, index) => (y + ys[index + 1]) / 2);
  }, [geometry, palace.layout]);

  const coreBox = useMemo(() => {
    if (palace.layout !== 'hub') return null;
    const coreIds = new Set(palace.hub?.core ?? []);
    const coreNodes = geometry.nodes.filter((node) => coreIds.has(node.roomId));
    if (coreNodes.length === 0) return null;
    const left = Math.min(...coreNodes.map((node) => node.x)) - 18;
    const right = Math.max(...coreNodes.map((node) => node.x + node.width)) + 18;
    const top = Math.min(...coreNodes.map((node) => node.y)) - 16;
    const bottom = Math.max(...coreNodes.map((node) => node.y + node.height)) + 16;
    return { left, top, width: right - left, height: bottom - top };
  }, [geometry, palace]);

  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-2">
      <svg
        viewBox={`0 0 ${PALACE_CANVAS_WIDTH} ${PALACE_CANVAS_HEIGHT}`}
        className="mx-auto block h-auto w-full min-w-[640px]"
        role="img"
        aria-label={`${palace.title} 蓝图`}
      >
        <defs>
          <pattern
            id={highlightPattern}
            width={10}
            height={10}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(35)"
          >
            <rect width={10} height={10} fill="#eef2ff" />
            <line x1={0} y1={0} x2={0} y2={10} stroke="#c7d2fe" strokeWidth={4} />
          </pattern>
          <marker
            id="palace-arrow"
            viewBox="0 0 10 10"
            refX={9}
            refY={5}
            markerWidth={7}
            markerHeight={7}
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8" />
          </marker>
        </defs>

        <rect width={PALACE_CANVAS_WIDTH} height={PALACE_CANVAS_HEIGHT} fill="#f8fafc" />

        {palace.layout === 'wings' && (
          <>
            <line
              x1={PALACE_CANVAS_WIDTH / 2}
              y1={40}
              x2={PALACE_CANVAS_WIDTH / 2}
              y2={PALACE_CANVAS_HEIGHT - 40}
              stroke="#e0e7ff"
              strokeWidth={2}
              strokeDasharray="6 6"
            />
            {palace.wings?.left && (
              <text x={70} y={PALACE_CANVAS_HEIGHT / 2} fontSize={14} fill="#64748b">
                {palace.wings.left.label}
              </text>
            )}
            {palace.wings?.right && (
              <text
                x={PALACE_CANVAS_WIDTH - 70}
                y={PALACE_CANVAS_HEIGHT / 2}
                fontSize={14}
                fill="#64748b"
                textAnchor="end"
              >
                {palace.wings.right.label}
              </text>
            )}
          </>
        )}

        {rowLines.map((y, index) => (
          <line
            key={`row-${index}`}
            x1={32}
            y1={y}
            x2={PALACE_CANVAS_WIDTH - 32}
            y2={y}
            stroke="#e2e8f0"
            strokeWidth={1.5}
          />
        ))}

        {coreBox && (
          <rect
            x={coreBox.left}
            y={coreBox.top}
            width={coreBox.width}
            height={coreBox.height}
            rx={18}
            fill="none"
            stroke="#c7d2fe"
            strokeWidth={2}
            strokeDasharray="8 5"
          />
        )}

        {geometry.edges.map((edge, index) => (
          <Edge key={`${edge.from}-${edge.to}-${index}`} edge={edge} />
        ))}

        {geometry.nodes.map((node) => (
          <RoomNode
            key={node.roomId}
            node={node}
            palace={palace}
            selected={node.roomId === selectedRoomId}
            revealed={revealedRoomIds.has(node.roomId)}
            occluded={occluded}
            weak={weakRoomIds.has(node.roomId)}
            highlightPattern={highlightPattern}
            onSelect={onSelectRoom}
          />
        ))}
      </svg>
    </div>
  );
}