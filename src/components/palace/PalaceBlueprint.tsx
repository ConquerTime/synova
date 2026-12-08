'use client';

import { useMemo, useState } from 'react';
import {
  PALACE_TONE_STYLES,
  clipText,
  computePalaceGeometry,
  getPalaceToneStyle,
  measureSlabPillWidth,
  measureTextPx,
  type PalaceArchLayer,
  type PalaceDoorSide,
  type PalaceEdgeLayout,
  type PalaceRoomLayout,
} from '@/lib/kb/palace-geometry';
import type { Palace, PalaceRoom, PalaceScene, PalaceTone, PalaceView } from '@/lib/kb/types';

/**
 * 16 套内置建筑/道具微缩线稿（64x48 局部坐标系）。
 * 在遮挡盲讲模式下仍然保留显示，作为空间视觉记忆钩子。
 */
function SceneProp({ scene, color }: { scene: PalaceScene; color: string }) {
  switch (scene) {
    case 'scale':
      return (
        <>
          <polygon points="32,6 10,40 54,40" fill="none" stroke={color} strokeWidth={1.8} strokeDasharray="3 2" />
          <line x1={16} y1={20} x2={48} y2={20} stroke={color} strokeWidth={2} />
          <line x1={32} y1={12} x2={32} y2={42} stroke={color} strokeWidth={2} />
          <path d="M12,28 Q16,35 20,28 Z M44,28 Q48,35 52,28 Z" fill="none" stroke={color} strokeWidth={1.6} />
          <line x1={16} y1={20} x2={16} y2={28} stroke={color} strokeWidth={1.4} />
          <line x1={48} y1={20} x2={48} y2={28} stroke={color} strokeWidth={1.4} />
          <rect x={24} y={42} width={16} height={3.5} rx={1.5} fill={color} />
        </>
      );
    case 'elevator':
      return (
        <>
          <rect x={14} y={4} width={24} height={40} rx={2} fill="none" stroke={color} strokeWidth={1.8} />
          <line x1={14} y1={16} x2={38} y2={16} stroke={color} strokeWidth={1.2} strokeDasharray="2 2" />
          <line x1={14} y1={29} x2={38} y2={29} stroke={color} strokeWidth={1.2} strokeDasharray="2 2" />
          <rect x={18} y={18} width={16} height={9} rx={1.5} fill={color} opacity={0.35} stroke={color} strokeWidth={1.5} />
          <path d="M46,12 L52,6 L58,12 M52,6 L52,22" fill="none" stroke={color} strokeWidth={1.8} />
          <path d="M46,36 L52,42 L58,36 M52,26 L52,42" fill="none" stroke={color} strokeWidth={1.8} />
        </>
      );
    case 'buckets':
      return (
        <>
          <path d="M6,16 L10,40 L22,40 L26,16 Z" fill="none" stroke={color} strokeWidth={1.7} />
          <path d="M23,12 L27,40 L39,40 L43,12 Z" fill={color} opacity={0.16} stroke={color} strokeWidth={1.9} />
          <path d="M40,16 L44,40 L56,40 L60,16 Z" fill="none" stroke={color} strokeWidth={1.7} />
          <circle cx={16} cy={28} r={2} fill={color} />
          <circle cx={14} cy={34} r={2} fill={color} />
          <circle cx={33} cy={24} r={2.2} fill={color} />
          <circle cx={31} cy={32} r={2.2} fill={color} />
          <circle cx={36} cy={30} r={2.2} fill={color} />
          <circle cx={50} cy={31} r={2} fill={color} />
        </>
      );
    case 'compressor':
      return (
        <>
          <rect x={14} y={6} width={36} height={6} rx={1.5} fill={color} opacity={0.3} stroke={color} strokeWidth={1.7} />
          <rect x={14} y={36} width={36} height={6} rx={1.5} fill={color} opacity={0.3} stroke={color} strokeWidth={1.7} />
          <path d="M26,12 L26,19 M38,12 L38,19 M26,36 L26,29 M38,36 L38,29" stroke={color} strokeWidth={2} />
          <rect x={18} y={20} width={28} height={8} rx={1.5} fill="none" stroke={color} strokeWidth={1.8} />
          <text x={32} y={26.5} textAnchor="middle" fontSize={7} fontWeight={800} fill={color}>
            0101
          </text>
        </>
      );
    case 'disk':
      return (
        <>
          <ellipse cx={32} cy={14} rx={22} ry={8} fill="none" stroke={color} strokeWidth={1.8} />
          <path d="M10,14 L10,34 A22,8 0 0,0 54,34 L54,14" fill="none" stroke={color} strokeWidth={1.8} />
          <path d="M10,24 A22,8 0 0,0 54,24" fill="none" stroke={color} strokeWidth={1.3} strokeDasharray="3 2" />
          <circle cx={32} cy={14} r={3} fill={color} />
          <line x1={32} y1={14} x2={48} y2={11} stroke={color} strokeWidth={1.6} />
        </>
      );
    case 'factory':
      return (
        <>
          <path d="M6,42 L6,18 L20,26 L20,18 L34,26 L34,12 L58,12 L58,42 Z" fill="none" stroke={color} strokeWidth={1.8} />
          <rect x={12} y={31} width={9} height={11} fill="none" stroke={color} strokeWidth={1.4} />
          <rect x={26} y={31} width={9} height={11} fill="none" stroke={color} strokeWidth={1.4} />
          <rect x={41} y={20} width={11} height={9} fill={color} opacity={0.22} stroke={color} strokeWidth={1.4} />
          <line x1={41} y1={35} x2={52} y2={35} stroke={color} strokeWidth={1.8} />
        </>
      );
    case 'vault':
      return (
        <>
          <rect x={10} y={6} width={44} height={36} rx={4} fill="none" stroke={color} strokeWidth={2} />
          <circle cx={32} cy={24} r={11} fill="none" stroke={color} strokeWidth={1.8} />
          <circle cx={32} cy={24} r={3} fill={color} />
          <line x1={32} y1={13} x2={32} y2={18} stroke={color} strokeWidth={1.8} />
          <line x1={32} y1={30} x2={32} y2={35} stroke={color} strokeWidth={1.8} />
          <line x1={21} y1={24} x2={26} y2={24} stroke={color} strokeWidth={1.8} />
          <line x1={38} y1={24} x2={43} y2={24} stroke={color} strokeWidth={1.8} />
        </>
      );
    case 'gate':
      return (
        <>
          <rect x={8} y={18} width={10} height={24} rx={2} fill="none" stroke={color} strokeWidth={1.8} />
          <rect x={46} y={18} width={10} height={24} rx={2} fill="none" stroke={color} strokeWidth={1.8} />
          <line x1={18} y1={24} x2={46} y2={16} stroke={color} strokeWidth={2.4} />
          <circle cx={13} cy={24} r={2.2} fill={color} />
          <circle cx={51} cy={24} r={2.2} fill={color} />
          <path d="M24,38 L40,38 M35,34 L40,38 L35,42" fill="none" stroke={color} strokeWidth={1.6} />
        </>
      );
    case 'bookshelf':
      return (
        <>
          <rect x={10} y={6} width={44} height={36} rx={2} fill="none" stroke={color} strokeWidth={1.8} />
          <line x1={10} y1={18} x2={54} y2={18} stroke={color} strokeWidth={1.6} />
          <line x1={10} y1={30} x2={54} y2={30} stroke={color} strokeWidth={1.6} />
          <rect x={14} y={9} width={5} height={9} fill={color} opacity={0.3} />
          <rect x={21} y={10} width={5} height={8} fill={color} opacity={0.5} />
          <rect x={15} y={21} width={6} height={9} fill={color} opacity={0.45} />
          <rect x={24} y={20} width={5} height={10} fill={color} opacity={0.25} />
          <rect x={33} y={22} width={5} height={8} fill={color} opacity={0.4} />
          <rect x={14} y={33} width={8} height={9} fill={color} opacity={0.35} />
          <rect x={26} y={33} width={12} height={9} fill={color} opacity={0.25} />
        </>
      );
    case 'glassroom':
      return (
        <>
          <rect x={8} y={8} width={48} height={32} rx={3} fill="none" stroke={color} strokeWidth={1.8} />
          <line x1={18} y1={12} x2={12} y2={22} stroke={color} strokeWidth={1.4} opacity={0.7} />
          <line x1={26} y1={12} x2={14} y2={30} stroke={color} strokeWidth={1.4} opacity={0.7} />
          <path d="M22,24 Q34,14 46,24 Q34,34 22,24 Z" fill="none" stroke={color} strokeWidth={1.8} />
          <circle cx={34} cy={24} r={3.5} fill={color} />
        </>
      );
    case 'conveyor':
      return (
        <>
          <rect x={8} y={28} width={48} height={10} rx={5} fill="none" stroke={color} strokeWidth={1.8} />
          <circle cx={15} cy={33} r={2.5} fill={color} />
          <circle cx={32} cy={33} r={2.5} fill={color} />
          <circle cx={49} cy={33} r={2.5} fill={color} />
          <rect x={13} y={15} width={13} height={12} rx={1.5} fill={color} opacity={0.25} stroke={color} strokeWidth={1.6} />
          <rect x={34} y={13} width={15} height={14} rx={1.5} fill="none" stroke={color} strokeWidth={1.6} />
          <path d="M22,8 L42,8 M38,5 L42,8 L38,11" fill="none" stroke={color} strokeWidth={1.6} />
        </>
      );
    case 'radar':
      return (
        <>
          <circle cx={32} cy={24} r={18} fill="none" stroke={color} strokeWidth={1.5} />
          <circle cx={32} cy={24} r={11} fill="none" stroke={color} strokeWidth={1.2} strokeDasharray="2 2" />
          <line x1={14} y1={24} x2={50} y2={24} stroke={color} strokeWidth={1} opacity={0.6} />
          <line x1={32} y1={6} x2={32} y2={42} stroke={color} strokeWidth={1} opacity={0.6} />
          <path d="M32,24 L45,12 A18,18 0 0,1 50,24 Z" fill={color} opacity={0.28} />
          <circle cx={40} cy={18} r={2.4} fill={color} />
        </>
      );
    case 'magnifier':
      return (
        <>
          <rect x={8} y={8} width={26} height={32} rx={2} fill="none" stroke={color} strokeWidth={1.6} />
          <line x1={13} y1={15} x2={29} y2={15} stroke={color} strokeWidth={1.4} />
          <line x1={13} y1={22} x2={26} y2={22} stroke={color} strokeWidth={1.4} />
          <line x1={13} y1={29} x2={22} y2={29} stroke={color} strokeWidth={1.4} />
          <circle cx={38} cy={24} r={10} fill="var(--bg-surface, #ffffff)" fillOpacity={0.7} stroke={color} strokeWidth={2} />
          <line x1={45} y1={31} x2={55} y2={41} stroke={color} strokeWidth={2.8} strokeLinecap="round" />
        </>
      );
    case 'lab':
      return (
        <>
          <path
            d="M24,8 L36,8 M27,8 L27,18 L16,38 Q15,41 19,41 L41,41 Q45,41 44,38 L33,18 L33,8"
            fill="none"
            stroke={color}
            strokeWidth={1.8}
          />
          <path d="M21,31 L39,31 L42,39 L18,39 Z" fill={color} opacity={0.28} />
          <circle cx={28} cy={35} r={1.6} fill={color} />
          <circle cx={34} cy={34} r={1.3} fill={color} />
        </>
      );
    case 'ledger':
      return (
        <>
          <path d="M8,10 Q20,8 32,13 Q44,8 56,10 L56,38 Q44,36 32,41 Q20,36 8,38 Z" fill="none" stroke={color} strokeWidth={1.8} />
          <line x1={32} y1={13} x2={32} y2={41} stroke={color} strokeWidth={1.6} />
          <line x1={13} y1={18} x2={27} y2={19} stroke={color} strokeWidth={1.3} />
          <line x1={13} y1={25} x2={27} y2={26} stroke={color} strokeWidth={1.3} />
          <line x1={37} y1={19} x2={51} y2={18} stroke={color} strokeWidth={1.3} />
          <line x1={37} y1={26} x2={51} y2={25} stroke={color} strokeWidth={1.3} />
        </>
      );
    case 'shield':
      return (
        <>
          <path d="M32,6 L50,13 L50,25 C50,34 42,40 32,44 C22,40 14,34 14,25 L14,13 Z" fill="none" stroke={color} strokeWidth={1.9} />
          <path d="M24,24 L30,30 L42,18" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    default:
      return null;
  }
}

/** 建筑平面图 90° 门扇开启弧线 */
function DoorSwing({
  node,
  doorSide,
  color,
}: {
  node: PalaceRoomLayout;
  doorSide: PalaceDoorSide;
  color: string;
}) {
  const r = 10;
  let lineProps: { x1: number; y1: number; x2: number; y2: number };
  let d: string;

  if (doorSide === 'bottom') {
    const x = node.x + node.width / 2 - r / 2;
    const y = node.y + node.height;
    lineProps = { x1: x, y1: y, x2: x + r, y2: y };
    d = `M ${x} ${y} L ${x} ${y + r} A ${r} ${r} 0 0,0 ${x + r} ${y}`;
  } else if (doorSide === 'top') {
    const x = node.x + node.width / 2 - r / 2;
    const y = node.y;
    lineProps = { x1: x, y1: y, x2: x + r, y2: y };
    d = `M ${x} ${y} L ${x} ${y - r} A ${r} ${r} 0 0,1 ${x + r} ${y}`;
  } else if (doorSide === 'right') {
    const x = node.x + node.width;
    const y = node.y + node.height / 2 - r / 2;
    lineProps = { x1: x, y1: y, x2: x, y2: y + r };
    d = `M ${x} ${y} L ${x + r} ${y} A ${r} ${r} 0 0,1 ${x} ${y + r}`;
  } else {
    const x = node.x;
    const y = node.y + node.height / 2 - r / 2;
    lineProps = { x1: x, y1: y, x2: x, y2: y + r };
    d = `M ${x} ${y} L ${x - r} ${y} A ${r} ${r} 0 0,0 ${x} ${y + r}`;
  }

  return (
    <g pointerEvents="none">
      <line {...lineProps} stroke="var(--bg-surface, #ffffff)" strokeWidth={3.5} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.2} opacity={0.78} />
    </g>
  );
}

function ArchLayerItem({ layer }: { layer: PalaceArchLayer }) {
  if (layer.type === 'courtyard') {
    const tone = getPalaceToneStyle(layer.tone);
    const pillars: Array<[number, number]> = [
      [layer.cx - 10, layer.cy - 10],
      [layer.cx + layer.cw + 10, layer.cy - 10],
      [layer.cx - 10, layer.cy + layer.ch + 10],
      [layer.cx + layer.cw + 10, layer.cy + layer.ch + 10],
    ];
    return (
      <g>
        <rect
          x={layer.x}
          y={layer.y}
          width={layer.w}
          height={layer.h}
          rx={8}
          fill="var(--bg-tint, #f4f4f5)"
          fillOpacity={0.55}
          stroke="var(--line-hairline, #d4d4d8)"
          strokeWidth={1.2}
          strokeDasharray="6 4"
        />
        {pillars.map(([px, py], i) => (
          <rect
            key={i}
            x={px - 3.5}
            y={py - 3.5}
            width={7}
            height={7}
            rx={1}
            fill={tone.bd}
          />
        ))}
        <text
          x={layer.x + 24}
          y={layer.y + layer.h / 2 + 4}
          fontSize={10}
          fontWeight={700}
          fill="#71717a"
          opacity={0.75}
          style={{ writingMode: 'vertical-rl' }}
          textAnchor="middle"
        >
          {layer.westLabel}
        </text>
        <text
          x={layer.x + layer.w - 24}
          y={layer.y + layer.h / 2 + 4}
          fontSize={10}
          fontWeight={700}
          fill="#71717a"
          opacity={0.75}
          style={{ writingMode: 'vertical-rl' }}
          textAnchor="middle"
        >
          {layer.eastLabel}
        </text>
      </g>
    );
  }

  if (layer.type === 'rail') {
    const tone = getPalaceToneStyle(layer.tone);
    const midY = layer.y + layer.h / 2;
    return (
      <g>
        <rect
          x={layer.x}
          y={layer.y}
          width={layer.w}
          height={layer.h}
          rx={5}
          fill={tone.bg}
          stroke={tone.bd}
          strokeWidth={1.4}
        />
        <text
          x={layer.x + layer.w / 2}
          y={midY - (layer.title ? 8 : -4)}
          textAnchor="middle"
          fontSize={12.5}
          fontWeight={800}
          fill={tone.c}
        >
          {layer.badge}
        </text>
        {layer.title && (
          <text
            x={layer.x + layer.w / 2}
            y={midY + 9}
            textAnchor="middle"
            fontSize={10.5}
            fontWeight={700}
            fill="currentColor"
          >
            {clipText(layer.title, layer.w - 6, 10.5)}
          </text>
        )}
        {layer.subtitle && (
          <text
            x={layer.x + layer.w / 2}
            y={midY + 23}
            textAnchor="middle"
            fontSize={9}
            fill="#71717a"
          >
            {clipText(layer.subtitle, layer.w - 6, 9)}
          </text>
        )}
      </g>
    );
  }

  if (layer.type === 'slab') {
    const tone = layer.tone ? getPalaceToneStyle(layer.tone) : null;
    const pillW = layer.label && tone ? measureSlabPillWidth(layer.label, layer.w) : 0;
    const px = layer.x + (layer.w - pillW) / 2;
    const rightStart = px + pillW + 6;
    const rightW = Math.max(0, layer.x + layer.w - rightStart);
    const leftW = Math.max(0, px - 6 - layer.x);
    return (
      <g>
        {layer.label && tone ? (
          <>
            {leftW > 0 && (
              <line
                x1={layer.x}
                y1={layer.y}
                x2={layer.x + leftW}
                y2={layer.y}
                stroke="var(--line-hairline, #d4d4d8)"
                strokeWidth={2}
                strokeDasharray="4 3"
                opacity={0.85}
              />
            )}
            {rightW > 0 && (
              <line
                x1={rightStart}
                y1={layer.y}
                x2={rightStart + rightW}
                y2={layer.y}
                stroke="var(--line-hairline, #d4d4d8)"
                strokeWidth={2}
                strokeDasharray="4 3"
                opacity={0.85}
              />
            )}
            <rect
              x={px}
              y={layer.y - 9}
              width={pillW}
              height={18}
              rx={4}
              fill="var(--bg-surface, #ffffff)"
            />
            <rect
              x={px}
              y={layer.y - 9}
              width={pillW}
              height={18}
              rx={4}
              fill={tone.bg}
              stroke={tone.bd}
              strokeWidth={0.9}
              strokeDasharray="3 2"
            />
            <text
              x={layer.x + layer.w / 2}
              y={layer.y + 3.5}
              textAnchor="middle"
              fontSize={9.2}
              fontWeight={600}
              fill={tone.c}
            >
              {clipText(layer.label, pillW - 14, 9.2)}
            </text>
          </>
        ) : (
          <rect
            x={layer.x}
            y={layer.y - 1.5}
            width={layer.w}
            height={3}
            fill="var(--line-hairline, #d4d4d8)"
            opacity={0.6}
          />
        )}
      </g>
    );
  }

  if (layer.type === 'stairwell') {
    const steps: number[] = [];
    for (let sy = layer.y + 12; sy < layer.y + layer.h - 10; sy += 12) {
      steps.push(sy);
    }
    const dividerX = layer.x + Math.max(14, layer.w - 18);
    const labelX = layer.x + layer.w - 9;
    return (
      <g>
        <rect
          x={layer.x}
          y={layer.y}
          width={layer.w}
          height={layer.h}
          rx={4}
          fill="var(--bg-tint, #f4f4f5)"
          fillOpacity={0.55}
          stroke="var(--line-hairline, #d4d4d8)"
        />
        {/* 左侧管线竖井分隔虚线：跨层连线走左侧竖井，右侧保留楼梯踏步与标识 */}
        <line
          x1={dividerX}
          y1={layer.y + 4}
          x2={dividerX}
          y2={layer.y + layer.h - 4}
          stroke="var(--line-hairline, #d4d4d8)"
          strokeWidth={0.9}
          strokeDasharray="3 3"
        />
        {steps.map((sy) => (
          <line
            key={sy}
            x1={dividerX + 3}
            y1={sy}
            x2={layer.x + layer.w - 4}
            y2={sy}
            stroke="currentColor"
            opacity={0.14}
            strokeWidth={1.1}
          />
        ))}
        <text
          x={labelX}
          y={layer.y + layer.h / 2}
          textAnchor="middle"
          fontSize={8.8}
          fill="#71717a"
          style={{ writingMode: 'vertical-rl' }}
        >
          楼梯动线井
        </text>
      </g>
    );
  }

  if (layer.type === 'wingHeader') {
    const tone = getPalaceToneStyle(layer.tone);
    return (
      <g>
        <rect
          x={layer.x}
          y={layer.y}
          width={layer.w}
          height={layer.h}
          rx={5}
          fill={tone.bg}
          stroke={tone.bd}
        />
        <text
          x={layer.x + layer.w / 2}
          y={layer.y + 15.5}
          textAnchor="middle"
          fontSize={11}
          fontWeight={800}
          fill={tone.c}
        >
          {clipText(layer.label, layer.w - 14, 11)}
        </text>
      </g>
    );
  }

  if (layer.type === 'corridorShaft') {
    return (
      <rect
        x={layer.x}
        y={layer.y}
        width={layer.w}
        height={layer.h}
        rx={4}
        fill="var(--bg-tint, #f4f4f5)"
        fillOpacity={0.65}
        stroke="var(--line-hairline, #d4d4d8)"
        strokeDasharray="3 3"
      />
    );
  }

  if (layer.type === 'track') {
    const pathD = layer.points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
      .join(' ');
    return (
      <g>
        <path
          d={pathD}
          fill="none"
          stroke="var(--line-hairline, #d4d4d8)"
          strokeWidth={16}
          strokeLinejoin="round"
          opacity={0.45}
        />
        <path
          d={pathD}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.2}
          strokeDasharray="6 6"
          opacity={0.25}
        />
      </g>
    );
  }

  return null;
}

function RoomNode({
  node,
  room,
  selected,
  highlightedByLink,
  revealed,
  occluded,
  weak,
  clean,
  dimmed,
  pulse,
  linkBadge,
  hatchId,
  onSelect,
  onHover,
}: {
  node: PalaceRoomLayout;
  room: PalaceRoom;
  selected: boolean;
  highlightedByLink?: boolean;
  revealed: boolean;
  occluded: boolean;
  weak: boolean;
  clean: boolean;
  dimmed: boolean;
  pulse: boolean;
  linkBadge?: string;
  hatchId: string;
  onSelect: (roomId: string) => void;
  onHover?: (roomId: string | null) => void;
}) {
  const tone = getPalaceToneStyle(node.tone);
  const isQuizHidden = occluded && !revealed;
  const rad = node.isCenter ? 14 : 6;
  const statusKind: 'ok' | 'blur' | null = clean ? 'ok' : weak ? 'blur' : null;

  const locusFont = node.width < 220 ? 11.4 : 12.2;
  const linkBadgeReserve = linkBadge ? Math.ceil(measureTextPx(linkBadge, 9.5)) + 10 : 0;
  const statusReserve = statusKind ? 24 : 0;
  const locusAvail = Math.max(48, node.width - 46 - Math.max(statusReserve, linkBadgeReserve));

  const scScale = node.height >= 100 ? 0.86 : 0.72;
  const scW = 64 * scScale;
  const scH = 48 * scScale;
  const scX = node.x + node.width - scW - 7;
  const scY = node.y + node.height - scH - 5;

  // 主标题位于中上部，不与右下角线稿重叠，可享完整卡片宽度；副标题避让右下角线稿
  const titleSafeW = node.width - 20;
  const cueSafeW = room.scene
    ? Math.max(node.width - scW - 18, node.width * 0.66)
    : node.width - 20;
  const y2 = node.y + (node.height >= 100 ? 49 : node.height >= 82 ? 44 : 42);
  const y3 = node.y + (node.height >= 100 ? 71 : node.height >= 82 ? 65 : 59);

  const tFont = node.width < 220 ? 11.4 : 12;
  const badgeW =
    room.badge && node.height >= 94
      ? Math.min(cueSafeW, Math.max(82, room.badge.length * 10 + 16))
      : 0;

  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`房间 ${room.locusName}`}
      aria-pressed={selected}
      onClick={() => onSelect(room.id)}
      onMouseEnter={() => onHover?.(room.id)}
      onMouseLeave={() => onHover?.(null)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(room.id);
        }
      }}
      className={`mp-room-group cursor-pointer focus:outline-none${selected ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}`}
      data-id={room.id}
    >
      {/* 房间底面 */}
      <rect
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={rad}
        fill="var(--bg-surface, #ffffff)"
      />
      {node.highlight && (
        <rect
          x={node.x}
          y={node.y}
          width={node.width}
          height={node.height}
          rx={rad}
          fill={`url(#${hatchId})`}
        />
      )}
      <rect
        className="mp-room-wall"
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={rad}
        fill={tone.bg}
        stroke={selected || highlightedByLink || node.highlight ? tone.c : tone.bd}
        strokeWidth={selected ? 2.8 : highlightedByLink ? 2.4 : node.highlight ? 2.2 : 1.5}
      />
      {(node.isCenter || node.highlight) && (
        <rect
          x={node.x + 4}
          y={node.y + 4}
          width={node.width - 8}
          height={node.height - 8}
          rx={Math.max(3, rad - 3)}
          fill="none"
          stroke={tone.bd}
          strokeWidth={0.9}
          strokeDasharray="3 3"
          opacity={0.75}
        />
      )}

      {/* 右下角微缩场景道具线稿（盲讲模式下保持可见） */}
      {room.scene && (
        <g
          className="mp-room-scene"
          transform={`translate(${scX.toFixed(1)},${scY.toFixed(1)}) scale(${scScale})`}
          opacity={selected ? 0.42 : 0.2}
          pointerEvents="none"
        >
          <SceneProp scene={room.scene} color={tone.c} />
        </g>
      )}

      {/* 面向走廊/中庭的建筑门扇弧线 */}
      {node.doorSide && (
        <DoorSwing node={node} doorSide={node.doorSide} color={tone.c} />
      )}

      {/* 故事动线脉冲外框 */}
      {pulse && (
        <rect
          className="mp-pulse-outline"
          x={node.x - 2.5}
          y={node.y - 2.5}
          width={node.width + 5}
          height={node.height + 5}
          rx={rad + 2}
          fill="none"
          stroke={tone.c}
          pointerEvents="none"
        />
      )}

      {/* 房间编号牌 */}
      <rect
        x={node.x + 9}
        y={node.y + 9}
        width={22}
        height={18}
        rx={4}
        fill={tone.c}
      />
      <text
        x={node.x + 20}
        y={node.y + 21.5}
        textAnchor="middle"
        fontSize={10.5}
        fontWeight={800}
        fill="#ffffff"
      >
        {node.index + 1}
      </text>

      {/* 物理地点名 */}
      <text
        x={node.x + 37}
        y={node.y + 22}
        fontSize={locusFont}
        fontWeight={700}
        fill="currentColor"
      >
        {clipText(`${room.icon || '📍'} ${room.locusName}`, locusAvail, locusFont)}
      </text>

      {linkBadge && (
        <text
          x={node.x + node.width - 10}
          y={node.y + 21.5}
          textAnchor="end"
          fontSize={9.5}
          fontWeight={700}
          fill={tone.c}
        >
          {linkBadge}
        </text>
      )}

      {/* 房间内容区 */}
      {isQuizHidden ? (
        <>
          <rect
            x={node.x + 10}
            y={y2 - 14}
            width={Math.min(cueSafeW, 166)}
            height={22}
            rx={5}
            fill="var(--bg-tint, #e4e4e7)"
            stroke={tone.c}
            strokeDasharray="3 2"
            strokeWidth={1}
          />
          <text
            x={node.x + 10 + Math.min(cueSafeW, 166) / 2}
            y={y2 + 1}
            textAnchor="middle"
            fontSize={10.2}
            fontWeight={700}
            fill={tone.c}
          >
            🔒 凭场景道具盲答
          </text>
        </>
      ) : (
        <>
          <text
            x={node.x + 10}
            y={y2}
            fontSize={tFont}
            fontWeight={800}
            fill={tone.c}
          >
            {clipText(room.svgTitle || room.techTitle, titleSafeW, tFont)}
          </text>
          {room.shortCue && node.height >= 70 && (
            <text x={node.x + 10} y={y3} fontSize={10.2} fill="#71717a">
              {clipText(room.shortCue, cueSafeW, 10.2)}
            </text>
          )}
          {room.badge && node.height >= 94 && badgeW > 0 && (
            <>
              <rect
                x={node.x + 10}
                y={node.y + node.height - 24}
                width={badgeW}
                height={17}
                rx={4}
                fill={tone.c}
              />
              <text
                x={node.x + 10 + badgeW / 2}
                y={node.y + node.height - 12.5}
                textAnchor="middle"
                fontSize={9.5}
                fontWeight={700}
                fill="#ffffff"
              >
                {clipText(room.badge, badgeW - 8, 9.5)}
              </text>
            </>
          )}
        </>
      )}

      {/* 掌握状态 / 模糊标记 */}
      {statusKind && (
        <>
          <circle
            cx={node.x + node.width - 15}
            cy={node.y + 17}
            r={9}
            fill={statusKind === 'ok' ? '#059669' : '#d97706'}
          />
          <text
            x={node.x + node.width - 15}
            y={node.y + 20.5}
            textAnchor="middle"
            fontSize={10}
            fontWeight={800}
            fill="#ffffff"
          >
            {statusKind === 'ok' ? '✓' : '?'}
          </text>
        </>
      )}
    </g>
  );
}

/**
 * 原生 React + SVG 建筑蓝图。几何完全来自 `computePalaceGeometry`，
 * 同一份宫殿在 explore / journey / quiz 中共享同一组坐标。
 */
export function PalaceBlueprint({
  palace,
  mode = 'explore',
  selectedRoomId,
  revealedRoomIds,
  occluded,
  weakRoomIds,
  cleanRoomIds,
  dimmedRoomIds,
  linkBadges,
  onSelectRoom,
}: {
  palace: Palace;
  mode?: PalaceView;
  selectedRoomId: string | null;
  revealedRoomIds: ReadonlySet<string>;
  occluded: boolean;
  weakRoomIds: ReadonlySet<string>;
  cleanRoomIds?: ReadonlySet<string>;
  dimmedRoomIds?: ReadonlySet<string>;
  /** 房间 docRef 的简短徽标：断链 / 未学 / 在学 · 到期 等。 */
  linkBadges?: ReadonlyMap<string, string>;
  onSelectRoom: (roomId: string) => void;
}) {
  const geometry = useMemo(() => computePalaceGeometry(palace), [palace]);
  const roomById = useMemo(
    () => new Map(palace.rooms.map((room) => [String(room.id), room])),
    [palace.rooms]
  );

  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [hoveredEdgeIdx, setHoveredEdgeIdx] = useState<number | null>(null);
  const [pinnedEdgeKey, setPinnedEdgeKey] = useState<string | null>(null);
  const [showAllLinks, setShowAllLinks] = useState(false);

  const pinnedEdgeIdx = useMemo(() => {
    if (!pinnedEdgeKey) return null;
    const prefix = `${palace.id}:`;
    if (!pinnedEdgeKey.startsWith(prefix)) return null;
    const parsed = Number(pinnedEdgeKey.slice(prefix.length));
    return Number.isInteger(parsed) && parsed >= 0 && parsed < geometry.edges.length
      ? parsed
      : null;
  }, [pinnedEdgeKey, palace.id, geometry.edges.length]);

  const activeEdgeIdx = hoveredEdgeIdx ?? pinnedEdgeIdx;
  const focusRoomId = hoveredRoomId ?? selectedRoomId;

  const idPrefix = `mp-${palace.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const gridId = `${idPrefix}-grid`;
  const hatchId = `${idPrefix}-hatch`;
  const foundId = `${idPrefix}-found`;
  const roofTone = getPalaceToneStyle(palace.roofTone || 'amber');

  const taggedEdges = useMemo(() => {
    return geometry.edges.map((edge, idx) => {
      const isFocused =
        activeEdgeIdx !== null
          ? idx === activeEdgeIdx
          : focusRoomId !== null &&
            (edge.from === focusRoomId || edge.to === focusRoomId);
      return { edge, idx, isFocused };
    });
  }, [geometry.edges, activeEdgeIdx, focusRoomId]);

  const backgroundEdges = useMemo(
    () => taggedEdges.filter((item) => !item.isFocused),
    [taggedEdges]
  );
  const foregroundEdges = useMemo(
    () => taggedEdges.filter((item) => item.isFocused),
    [taggedEdges]
  );
  const visiblePillEdges = useMemo(
    () => (showAllLinks ? taggedEdges : foregroundEdges),
    [showAllLinks, taggedEdges, foregroundEdges]
  );

  const focusedEdgeRoomIds = useMemo(() => {
    if (activeEdgeIdx === null) return null;
    const edge = geometry.edges[activeEdgeIdx];
    if (!edge) return null;
    return new Set([edge.from, edge.to]);
  }, [activeEdgeIdx, geometry.edges]);

  const hasAnyFocus = foregroundEdges.length > 0;

  const handleSelectRoom = (roomId: string) => {
    setPinnedEdgeKey(null);
    onSelectRoom(roomId);
  };

  const togglePinEdge = (idx: number) => {
    const key = `${palace.id}:${idx}`;
    setPinnedEdgeKey((prev) => (prev === key ? null : key));
  };

  const markerForTone = (tone?: PalaceTone) =>
    tone && tone in PALACE_TONE_STYLES
      ? `url(#${idPrefix}-arr-${tone})`
      : `url(#${idPrefix}-arr-default)`;

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-3 sm:p-4">
        <svg
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          className="mx-auto block h-auto w-full select-none text-[var(--ink-primary)]"
          role="img"
          aria-label={`${palace.title} 蓝图`}
        >
        <defs>
          <pattern id={gridId} width={20} height={20} patternUnits="userSpaceOnUse">
            <path
              d="M 20 0 L 0 0 0 20"
              fill="none"
              stroke="currentColor"
              strokeWidth={0.5}
              opacity={0.065}
            />
          </pattern>
          <pattern
            id={hatchId}
            width={8}
            height={8}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1={0} y1={0} x2={0} y2={8} stroke="#e11d48" strokeWidth={1.3} opacity={0.16} />
          </pattern>
          <pattern
            id={foundId}
            width={10}
            height={10}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1={0} y1={0} x2={0} y2={10} stroke="currentColor" strokeWidth={1} opacity={0.14} />
          </pattern>
          {(Object.entries(PALACE_TONE_STYLES) as Array<[PalaceTone, (typeof PALACE_TONE_STYLES)[PalaceTone]]>).map(
            ([name, style]) => (
              <marker
                key={name}
                id={`${idPrefix}-arr-${name}`}
                viewBox="0 0 10 10"
                refX={8}
                refY={5}
                markerWidth={6}
                markerHeight={6}
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={style.c} />
              </marker>
            )
          )}
          <marker
            id={`${idPrefix}-arr-default`}
            viewBox="0 0 10 10"
            refX={8}
            refY={5}
            markerWidth={6}
            markerHeight={6}
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#71717a" />
          </marker>
        </defs>

        {/* 建筑外框与蓝图方格底纹 */}
        <rect
          x={12}
          y={40}
          width={geometry.width - 24}
          height={geometry.height - 52}
          rx={6}
          fill={`url(#${gridId})`}
          stroke="var(--line-hairline, #a1a1aa)"
          strokeWidth={2.2}
        />
        <rect
          x={16}
          y={44}
          width={geometry.width - 32}
          height={geometry.height - 60}
          rx={4}
          fill="none"
          stroke="var(--line-hairline, #d4d4d8)"
          strokeWidth={0.9}
        />

        {/* 底部地基剖面条 */}
        <rect
          x={8}
          y={geometry.height - 12}
          width={geometry.width - 16}
          height={9}
          rx={2}
          fill={`url(#${foundId})`}
          stroke="var(--line-hairline, #a1a1aa)"
          strokeWidth={1}
        />

        {/* 建筑坡屋顶与檐口 */}
        <path
          d={`M 8 40 L ${geometry.width / 2} 7 L ${geometry.width - 8} 40 Z`}
          fill={roofTone.bg}
          stroke={roofTone.bd}
          strokeWidth={1.8}
        />
        <line
          x1={6}
          y1={40}
          x2={geometry.width - 6}
          y2={40}
          stroke={roofTone.c}
          strokeWidth={2.2}
        />
        <text
          x={geometry.width / 2}
          y={32}
          textAnchor="middle"
          fontSize={11.8}
          fontWeight={700}
          fill="currentColor"
        >
          {clipText(palace.roofLabel || `▲ ${palace.title} ▲`, 580, 11.8)}
        </text>

        {/* 建筑结构层（庭院回廊 / 楼层标尺 / 楼板管道 / 楼梯井 / 传送带） */}
        {geometry.archLayers.map((layer, index) => (
          <ArchLayerItem key={`arch-${layer.type}-${index}`} layer={layer} />
        ))}

        {/* 布局自带的结构动线箭头 */}
        {geometry.connectors.map((connector, index) => {
          const style = getPalaceToneStyle(connector.tone);
          return (
            <path
              key={`conn-${index}`}
              d={connector.path}
              fill="none"
              stroke={style.c}
              strokeWidth={1.7}
              strokeDasharray={connector.dashed ? '4 3' : undefined}
              markerEnd={markerForTone(connector.tone)}
              opacity={0.82}
            />
          );
        })}

        {/* 背景因果连线层：走廊与竖井走线默认沉底，零穿房且不挡正文 */}
        {backgroundEdges.length > 0 && (
          <g className="mp-links-bg-layer" pointerEvents="none">
            {backgroundEdges.map(({ edge, idx }) => {
              const style = edge.tone ? getPalaceToneStyle(edge.tone) : null;
              const col = style ? style.c : '#71717a';
              const bgOpacity = showAllLinks ? (hasAnyFocus ? 0.26 : 0.68) : hasAnyFocus ? 0.12 : 0.3;
              return (
                <path
                  key={`link-bg-${edge.from}-${edge.to}-${idx}`}
                  d={edge.path}
                  fill="none"
                  stroke={col}
                  strokeWidth={showAllLinks ? 1.5 : 1.3}
                  strokeDasharray={edge.dashed ? '4 3' : undefined}
                  markerEnd={markerForTone(edge.tone)}
                  opacity={bgOpacity}
                />
              );
            })}
          </g>
        )}

        {/* 房间层 */}
        {geometry.nodes.map((node) => {
          const room = roomById.get(node.roomId);
          if (!room) return null;
          const isSelected = node.roomId === selectedRoomId;
          const isLinkedRoom = Boolean(focusedEdgeRoomIds?.has(node.roomId));
          const isDimmed =
            (focusedEdgeRoomIds !== null && !isLinkedRoom) ||
            (mode === 'journey' && !isSelected) ||
            Boolean(dimmedRoomIds?.has(node.roomId));
          return (
            <RoomNode
              key={node.roomId}
              node={node}
              room={room}
              selected={isSelected}
              highlightedByLink={isLinkedRoom}
              revealed={revealedRoomIds.has(node.roomId)}
              occluded={occluded}
              weak={weakRoomIds.has(node.roomId)}
              clean={Boolean(cleanRoomIds?.has(node.roomId))}
              dimmed={isDimmed}
              pulse={mode === 'journey' && isSelected}
              linkBadge={linkBadges?.get(node.roomId)}
              hatchId={hatchId}
              onSelect={handleSelectRoom}
              onHover={setHoveredRoomId}
            />
          );
        })}

        {/* 前景高亮因果连线层：仅聚焦/悬停的连线置顶并带白边描底 */}
        {foregroundEdges.length > 0 && (
          <g className="mp-links-layer" pointerEvents="none">
            {foregroundEdges.map(({ edge, idx }) => {
              const style = edge.tone ? getPalaceToneStyle(edge.tone) : null;
              const col = style ? style.c : '#71717a';
              return (
                <g key={`link-fg-${edge.from}-${edge.to}-${idx}`}>
                  <path
                    d={edge.path}
                    fill="none"
                    stroke="var(--bg-surface, #ffffff)"
                    strokeWidth={4.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.78}
                  />
                  <path
                    d={edge.path}
                    fill="none"
                    stroke={col}
                    strokeWidth={2.2}
                    strokeDasharray={edge.dashed ? '5 3' : undefined}
                    markerEnd={markerForTone(edge.tone)}
                    opacity={0.96}
                  />
                  {edge.label && edge.needsLeader && (
                    <line
                      x1={edge.anchorX}
                      y1={edge.anchorY}
                      x2={edge.labelX}
                      y2={edge.labelY}
                      stroke={col}
                      strokeWidth={1.1}
                      strokeDasharray="2 2"
                      opacity={0.68}
                    />
                  )}
                </g>
              );
            })}
          </g>
        )}

        {/* 紧凑因果短标层：默认仅在聚焦态显示，开启“全部显示”时显示所有紧凑短标 */}
        {visiblePillEdges.length > 0 && (
          <g className="mp-link-pills-layer">
            {visiblePillEdges.map(
              ({
                edge,
                idx,
                isFocused,
              }: {
                edge: PalaceEdgeLayout;
                idx: number;
                isFocused: boolean;
              }) => {
                if (!edge.label || edge.labelWidth <= 0) return null;
                const style = edge.tone ? getPalaceToneStyle(edge.tone) : null;
                const col = style ? style.c : '#71717a';
                const bd = style ? style.bd : 'var(--line-hairline, #a1a1aa)';
                const px = edge.labelX - edge.labelWidth / 2;
                const py = edge.labelY - edge.labelHeight / 2;
                const displayLabel = `${edge.index} · ${edge.shortLabel || edge.label}`;
                return (
                  <g
                    key={`link-pill-${edge.from}-${edge.to}-${idx}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredEdgeIdx(idx)}
                    onMouseLeave={() => setHoveredEdgeIdx(null)}
                    onClick={(event) => {
                      event.stopPropagation();
                      togglePinEdge(idx);
                    }}
                  >
                    <title>{edge.label}</title>
                    <rect
                      x={px}
                      y={py}
                      width={edge.labelWidth}
                      height={edge.labelHeight}
                      rx={9}
                      fill="var(--bg-surface, #ffffff)"
                      stroke={isFocused ? col : bd}
                      strokeWidth={isFocused ? 1.6 : 1.1}
                      opacity={isFocused ? 1 : 0.92}
                    />
                    <text
                      x={edge.labelX}
                      y={py + 12.5}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={700}
                      fill={col}
                    >
                      {displayLabel}
                    </text>
                  </g>
                );
              }
            )}
          </g>
        )}
      </svg>
    </div>

    {/* 底部可交互跨层因果图例栏：完整文案零截断，与蓝图双向联动高亮 */}
    {geometry.edges.length > 0 && (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[var(--ink-primary)]">
            <span>跨层因果连线（{geometry.edges.length}）</span>
            <span className="font-normal text-[11px] text-[var(--ink-secondary)]">
              悬停房间或条目高亮对应连线
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {pinnedEdgeIdx !== null && (
              <button
                type="button"
                onClick={() => setPinnedEdgeKey(null)}
                className="rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)]"
              >
                取消锁定
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAllLinks((prev) => !prev)}
              aria-pressed={showAllLinks}
              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                showAllLinks
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {showAllLinks ? '隐藏非聚焦连线' : '显示全部短标'}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {taggedEdges.map(({ edge, idx, isFocused }) => {
            const style = edge.tone ? getPalaceToneStyle(edge.tone) : null;
            const col = style ? style.c : '#71717a';
            const fromNode = geometry.roomsById[edge.from];
            const toNode = geometry.roomsById[edge.to];
            const fromRoom = roomById.get(edge.from);
            const toRoom = roomById.get(edge.to);
            const isPinned = pinnedEdgeIdx === idx;
            return (
              <button
                key={`legend-edge-${edge.from}-${edge.to}-${idx}`}
                type="button"
                onMouseEnter={() => setHoveredEdgeIdx(idx)}
                onMouseLeave={() => setHoveredEdgeIdx(null)}
                onClick={() => togglePinEdge(idx)}
                aria-pressed={isPinned}
                className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                  isFocused
                    ? 'bg-[var(--bg-canvas)] shadow-xs'
                    : 'border-[var(--line-hairline)] bg-transparent hover:bg-[var(--bg-canvas)]'
                }`}
                style={
                  isFocused
                    ? {
                        borderColor: col,
                      }
                    : undefined
                }
              >
                <span
                  className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                  style={{ backgroundColor: col }}
                >
                  {edge.index}
                </span>
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-[11.5px] font-medium leading-snug text-[var(--ink-primary)]">
                    {edge.label || `${fromRoom?.locusName ?? edge.from} → ${toRoom?.locusName ?? edge.to}`}
                  </span>
                  <span className="block truncate text-[10.5px] text-[var(--ink-secondary)]">
                    {fromNode ? `#${fromNode.index + 1} ` : ''}
                    {fromRoom?.locusName ?? edge.from} → {toNode ? `#${toNode.index + 1} ` : ''}
                    {toRoom?.locusName ?? edge.to}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    )}
  </div>
  );
}
