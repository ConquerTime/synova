'use client';

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import {
  computeFitCamera,
  computePlanetSpotlight,
  hitTestPlanetNode,
  MAX_PLANET_LABEL_CHARS,
  resolvePlanetPalette,
  screenToWorld,
  truncatePlanetLabel,
  worldToScreen,
  type PlanetCamera,
  type PlanetGraphConfig,
  type PlanetLink,
  type PlanetNode,
} from '@/lib/kb/planet-graph';
import { LAYER_META, MASTERY_META } from '@/lib/kb/ui-meta';
import { STUDIO_STAGE_META, type StudioStage } from '@/lib/studio/types';

export interface PlanetCanvasHandle {
  fitView: (durationMs?: number) => void;
  focusNode: (nodeId: string, targetZoom?: number, durationMs?: number) => void;
  zoomBy: (factor: number, durationMs?: number) => void;
  reheat: (alpha?: number) => void;
}

export interface PlanetCanvasProps {
  nodes: PlanetNode[];
  links: PlanetLink[];
  config: PlanetGraphConfig;
  selectedId: string | null;
  pinnedSpotlightId?: string | null;
  searchMatchIds?: ReadonlySet<string>;
  activeSearchId?: string | null;
  visibleNodeIds?: ReadonlySet<string> | null;
  visibleLinkIds?: ReadonlySet<string> | null;
  centerNodeId?: string | null;
  compact?: boolean;
  autoFitTrigger?: string;
  onSelectNode?: (nodeId: string | null) => void;
  onDoubleClickNode?: (nodeId: string) => void;
  onHoverNode?: (nodeId: string | null) => void;
  className?: string;
}

interface SimNode extends SimulationNodeDatum {
  id: string;
  node: PlanetNode;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  bornAt: number;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  id: string;
  kind: PlanetLink['kind'];
  color: string;
  dashed: boolean;
  source: SimNode | string;
  target: SimNode | string;
}

interface CameraAnimation {
  from: PlanetCamera;
  to: PlanetCamera;
  startAt: number;
  durationMs: number;
}

interface PointerState {
  pointerId: number;
  mode: 'none' | 'pan' | 'drag';
  nodeId: string | null;
  startClientX: number;
  startClientY: number;
  lastClientX: number;
  lastClientY: number;
  dragged: boolean;
}

interface StarDot {
  ux: number;
  uy: number;
  size: number;
  alpha: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function hashIdToUnitPair(id: string): [number, number] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const a = ((h >>> 0) % 1000) / 1000;
  const b = (((h >>> 10) ^ h) >>> 0) % 1000 / 1000;
  return [a * 2 - 1, b * 2 - 1];
}

function generateStars(count: number): StarDot[] {
  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const stars: StarDot[] = [];
  for (let i = 0; i < count; i++) {
    stars.push({
      ux: nextRand(),
      uy: nextRand(),
      size: 0.65 + nextRand() * 1.15,
      alpha: 0.18 + nextRand() * 0.56,
    });
  }
  return stars;
}

const FULL_STARS = generateStars(96);
const COMPACT_STARS = generateStars(42);
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const BIRTH_DURATION_MS = 450;

export const PlanetCanvas = forwardRef<PlanetCanvasHandle, PlanetCanvasProps>(
  function PlanetCanvas(
    {
      nodes,
      links,
      config,
      selectedId,
      pinnedSpotlightId = null,
      searchMatchIds,
      activeSearchId = null,
      visibleNodeIds = null,
      visibleLinkIds = null,
      centerNodeId = null,
      compact = false,
      autoFitTrigger,
      onSelectNode,
      onDoubleClickNode,
      onHoverNode,
      className = '',
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const sizeRef = useRef({ width: 0, height: 0, dpr: 1 });
    const cameraRef = useRef<PlanetCamera>({ x: 0, y: 0, k: 1 });
    const cameraAnimRef = useRef<CameraAnimation | null>(null);
    const hasInitialFitRef = useRef(false);
    const prevAutoFitTriggerRef = useRef<string | undefined>(autoFitTrigger);

    const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
    const simNodeMapRef = useRef<Map<string, SimNode>>(new Map());
    const simNodesRef = useRef<SimNode[]>([]);
    const simLinksRef = useRef<SimLink[]>([]);
    const prevTopologyKeyRef = useRef<string>('');
    const prevPhysicsKeyRef = useRef<string>('');
    const prevVisibleSetRef = useRef<Set<string> | null>(null);

    const hoveredIdRef = useRef<string | null>(null);
    const [hoverBadge, setHoverBadge] = useState<{
      node: PlanetNode;
      x: number;
      y: number;
    } | null>(null);
    const [cursorStyle, setCursorStyle] = useState<'grab' | 'grabbing' | 'pointer'>(
      'grab'
    );

    const pointerRef = useRef<PointerState>({
      pointerId: -1,
      mode: 'none',
      nodeId: null,
      startClientX: 0,
      startClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      dragged: false,
    });
    const lastTapRef = useRef<{ nodeId: string; time: number } | null>(null);
    const rafIdRef = useRef<number | null>(null);

    // Keep latest visual/callback props in refs for zero-rebind rAF rendering.
    const propsRef = useRef({
      nodes,
      links,
      config,
      selectedId,
      pinnedSpotlightId,
      searchMatchIds,
      activeSearchId,
      visibleNodeIds,
      visibleLinkIds,
      centerNodeId,
      compact,
      onSelectNode,
      onDoubleClickNode,
      onHoverNode,
    });
    propsRef.current = {
      nodes,
      links,
      config,
      selectedId,
      pinnedSpotlightId,
      searchMatchIds,
      activeSearchId,
      visibleNodeIds,
      visibleLinkIds,
      centerNodeId,
      compact,
      onSelectNode,
      onDoubleClickNode,
      onHoverNode,
    };

    const drawFrame = useCallback((now: number): boolean => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;

      const { width, height, dpr } = sizeRef.current;
      if (width <= 0 || height <= 0) return false;

      const {
        config: cfg,
        links: curLinks,
        selectedId: selId,
        pinnedSpotlightId: pinId,
        searchMatchIds: matchIds,
        activeSearchId: activeSearch,
        visibleNodeIds: visNodes,
        visibleLinkIds: visLinks,
        centerNodeId: centerId,
        compact: isCompact,
      } = propsRef.current;

      // Advance active camera fly-to animation
      let animatingCamera = false;
      if (cameraAnimRef.current) {
        const anim = cameraAnimRef.current;
        const progress = clamp(
          (now - anim.startAt) / Math.max(1, anim.durationMs),
          0,
          1
        );
        const eased = easeOutCubic(progress);
        cameraRef.current = {
          x: anim.from.x + (anim.to.x - anim.from.x) * eased,
          y: anim.from.y + (anim.to.y - anim.from.y) * eased,
          k: anim.from.k + (anim.to.k - anim.from.k) * eased,
        };
        if (progress >= 1) {
          cameraAnimRef.current = null;
        } else {
          animatingCamera = true;
        }
      }

      const camera = cameraRef.current;
      const palette = resolvePlanetPalette(cfg.theme);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // 1. Background gradient + optional deep-space starfield dust
      const cx = width * 0.5;
      const cy = height * 0.48;
      const maxR = Math.hypot(width, height) * 0.65;
      const bgGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR);
      bgGrad.addColorStop(0, palette.bgInner);
      bgGrad.addColorStop(0.58, palette.bgMid);
      bgGrad.addColorStop(1, palette.bgOuter);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      if (cfg.theme === 'cosmos' && cfg.showStarfield) {
        const stars = isCompact ? COMPACT_STARS : FULL_STARS;
        ctx.fillStyle = palette.starColor;
        for (const star of stars) {
          const sx = (((star.ux * width + camera.x * 0.15) % width) + width) % width;
          const sy =
            (((star.uy * height + camera.y * 0.15) % height) + height) % height;
          ctx.globalAlpha = star.alpha;
          ctx.beginPath();
          ctx.arc(sx, sy, star.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      const simNodes = simNodesRef.current;
      const simLinks = simLinksRef.current;
      const nodeMap = simNodeMapRef.current;

      const visibleLinksForSpotlight = visLinks
        ? curLinks.filter((l) => visLinks.has(l.id))
        : curLinks;

      const hovered = hoveredIdRef.current;
      const activeFocusId =
        hovered && (!visNodes || visNodes.has(hovered))
          ? hovered
          : pinId && (!visNodes || visNodes.has(pinId))
            ? pinId
            : null;
      const spotlight = computePlanetSpotlight(activeFocusId, visibleLinksForSpotlight);
      const hasSearch = Boolean(matchIds && matchIds.size > 0);

      // Identify top hubs so major knowledge maps stay legible slightly earlier
      const topHubIds = new Set<string>();
      const sortedDocs = simNodes
        .filter((sn) => sn.node.kind === 'doc' && (!visNodes || visNodes.has(sn.id)))
        .sort((a, b) => b.node.degree - a.node.degree);
      for (let i = 0; i < Math.min(6, sortedDocs.length); i++) {
        if (sortedDocs[i].node.degree >= 4 || sortedDocs.length <= 15) {
          topHubIds.add(sortedDocs[i].id);
        }
      }

      // 2. World-space Constellation Links
      ctx.save();
      ctx.translate(camera.x, camera.y);
      ctx.scale(camera.k, camera.k);

      const worldLineScale = 1 / Math.pow(Math.max(camera.k, 0.25), 0.68);
      const drawArrowheads = cfg.showArrows;

      for (const link of simLinks) {
        if (visLinks && !visLinks.has(link.id)) continue;
        const src =
          typeof link.source === 'string' ? nodeMap.get(link.source) : link.source;
        const tgt =
          typeof link.target === 'string' ? nodeMap.get(link.target) : link.target;
        if (!src || !tgt) continue;
        if (visNodes && (!visNodes.has(src.id) || !visNodes.has(tgt.id))) continue;

        const isIncident = spotlight.active && spotlight.incidentLinkIds.has(link.id);
        const touchesSearch =
          hasSearch &&
          Boolean(matchIds?.has(src.id) || matchIds?.has(tgt.id));
        const isStudioLink = link.kind === 'studio';

        let alpha =
          cfg.theme === 'cosmos'
            ? isStudioLink
              ? 0.56
              : link.dashed
                ? 0.22
                : 0.34
            : isStudioLink
              ? 0.62
              : link.dashed
                ? 0.28
                : 0.42;
        let widthMult = isStudioLink ? 1.15 : link.dashed ? 0.85 : 1.15;
        let strokeColor =
          link.kind === 'tag' || isStudioLink ? link.color : palette.linkBase;

        if (spotlight.active) {
          if (isIncident) {
            alpha = 0.92;
            widthMult = 1.85;
            strokeColor = link.color;
          } else {
            alpha = 0.045;
            strokeColor = palette.linkMuted;
          }
        } else if (hasSearch) {
          if (touchesSearch) {
            alpha = 0.72;
            widthMult = 1.4;
            strokeColor = link.color;
          } else {
            alpha = 0.05;
            strokeColor = palette.linkMuted;
          }
        }

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = widthMult * cfg.linkThickness * worldLineScale;
        ctx.setLineDash(
          link.dashed ? [4 * worldLineScale, 4 * worldLineScale] : []
        );

        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        ctx.lineTo(tgt.x, tgt.y);
        ctx.stroke();

        if ((drawArrowheads || isStudioLink) && alpha > 0.1) {
          const dx = tgt.x - src.x;
          const dy = tgt.y - src.y;
          const len = Math.hypot(dx, dy);
          const tipOffset =
            tgt.node.kind === 'studio' ? tgt.radius + 4.5 : tgt.radius + 2.5;
          if (len > tipOffset + src.radius + 4) {
            const ux = dx / len;
            const uy = dy / len;
            const tipX = tgt.x - ux * tipOffset;
            const tipY = tgt.y - uy * tipOffset;
            const arrowLen = (isIncident ? 6.5 : 5) * worldLineScale;
            const arrowHalfW = arrowLen * 0.52;
            ctx.setLineDash([]);
            ctx.fillStyle = strokeColor;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(
              tipX - ux * arrowLen - uy * arrowHalfW,
              tipY - uy * arrowLen + ux * arrowHalfW
            );
            ctx.lineTo(
              tipX - ux * arrowLen + uy * arrowHalfW,
              tipY - uy * arrowLen - ux * arrowHalfW
            );
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      // 3. World-space Planet Nodes (ordered dimmed -> normal -> spotlight/selected)
      let hasActiveBirth = false;
      const drawOrder: Array<{ sn: SimNode; priority: number; opacity: number }> = [];

      for (const sn of simNodes) {
        if (visNodes && !visNodes.has(sn.id)) continue;

        let opacity = 1;
        let priority = sn.node.isHub ? 1 : 0;

        if (spotlight.active) {
          if (sn.id === spotlight.focusId) {
            priority = 4;
          } else if (spotlight.neighborIds.has(sn.id)) {
            priority = 3;
          } else {
            opacity = 0.14;
            priority = -1;
          }
        } else if (hasSearch) {
          if (sn.id === activeSearch) {
            priority = 4;
          } else if (matchIds?.has(sn.id)) {
            priority = 3;
          } else {
            opacity = 0.16;
            priority = -1;
          }
        }

        if (sn.id === selId || sn.id === centerId || sn.id === hovered) {
          priority = Math.max(priority, 4);
        }

        drawOrder.push({ sn, priority, opacity });
      }

      drawOrder.sort((a, b) => a.priority - b.priority);

      for (const { sn, opacity } of drawOrder) {
        const { node } = sn;
        let birthScale = 1;
        let birthAlpha = 1;
        let birthProgress = 1;

        if (sn.bornAt > 0) {
          const elapsed = now - sn.bornAt;
          if (elapsed < BIRTH_DURATION_MS) {
            hasActiveBirth = true;
            birthProgress = clamp(elapsed / BIRTH_DURATION_MS, 0, 1);
            const eased = easeOutCubic(birthProgress);
            birthScale = 0.25 + 0.75 * eased;
            birthAlpha = 0.15 + 0.85 * eased;
          } else {
            sn.bornAt = 0;
          }
        }

        const r = node.radius * birthScale;
        const finalOpacity = opacity * birthAlpha;
        const isSelected = sn.id === selId;
        const isHovered = sn.id === hovered;
        const isCenter = sn.id === centerId;
        const isActiveSearch = sn.id === activeSearch;
        const isMatch = Boolean(hasSearch && matchIds?.has(sn.id));
        const isSpotlightCenter =
          spotlight.active && sn.id === spotlight.focusId;

        const showAura =
          finalOpacity > 0.35 &&
          (node.isHub ||
            node.kind === 'studio' ||
            isSelected ||
            isHovered ||
            isCenter ||
            isActiveSearch ||
            isMatch);

        // Soft atmospheric radial aura
        if (showAura) {
          const auraR = r * (isSelected || isHovered || isCenter ? 3.2 : 2.5);
          const aura = ctx.createRadialGradient(
            sn.x,
            sn.y,
            r * 0.25,
            sn.x,
            sn.y,
            auraR
          );
          const auraAlpha =
            cfg.theme === 'cosmos'
              ? isSelected || isHovered || isCenter
                ? 0.44
                : 0.26
              : isSelected || isHovered || isCenter
                ? 0.22
                : 0.12;
          aura.addColorStop(0, node.color);
          aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.globalAlpha = finalOpacity * auraAlpha;
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(sn.x, sn.y, auraR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Birth ripple ring during Timelapse entrance
        if (birthProgress < 1) {
          ctx.globalAlpha = (1 - birthProgress) * 0.65;
          ctx.strokeStyle = node.color;
          ctx.lineWidth = 1.6 * worldLineScale;
          ctx.beginPath();
          ctx.arc(sn.x, sn.y, node.radius * (1 + birthProgress * 2.1), 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.globalAlpha = finalOpacity;

        if (node.kind === 'tag') {
          // Diamond star-marker for shared tag gravity nodes
          const dR = r * 1.12;
          ctx.beginPath();
          ctx.moveTo(sn.x, sn.y - dR);
          ctx.lineTo(sn.x + dR, sn.y);
          ctx.lineTo(sn.x, sn.y + dR);
          ctx.lineTo(sn.x - dR, sn.y);
          ctx.closePath();
          ctx.fillStyle = palette.tagCore;
          ctx.fill();
          ctx.lineWidth = (isHovered || isSelected ? 2.2 : 1.5) * worldLineScale;
          ctx.strokeStyle = node.color;
          ctx.stroke();
        } else if (node.kind === 'studio') {
          // Dashed outbound beacon ring + hexagonal production core for Studio works
          ctx.save();
          ctx.globalAlpha = finalOpacity * (cfg.theme === 'cosmos' ? 0.72 : 0.65);
          ctx.strokeStyle = node.color;
          ctx.lineWidth = 1.2 * worldLineScale;
          ctx.setLineDash([3 * worldLineScale, 2.5 * worldLineScale]);
          ctx.beginPath();
          ctx.arc(sn.x, sn.y, r + 3.6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          ctx.globalAlpha = finalOpacity;

          const hexR = r * 1.14;
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const angle = (Math.PI / 3) * i - Math.PI / 6;
            const hx = sn.x + Math.cos(angle) * hexR;
            const hy = sn.y + Math.sin(angle) * hexR;
            if (i === 0) ctx.moveTo(hx, hy);
            else ctx.lineTo(hx, hy);
          }
          ctx.closePath();
          ctx.fillStyle = palette.studioCore;
          ctx.fill();
          ctx.lineWidth = (isHovered || isSelected ? 2.4 : 1.8) * worldLineScale;
          ctx.strokeStyle = node.color;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(sn.x, sn.y, Math.max(1.6, r * 0.36), 0, Math.PI * 2);
          ctx.fillStyle = node.color;
          ctx.fill();
        } else {
          // Hub orbital ring
          if (node.isHub || isCenter) {
            ctx.save();
            ctx.globalAlpha = finalOpacity * (cfg.theme === 'cosmos' ? 0.36 : 0.28);
            ctx.strokeStyle = node.color;
            ctx.lineWidth = 1 * worldLineScale;
            ctx.beginPath();
            ctx.arc(sn.x, sn.y, r + 3.4, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            ctx.globalAlpha = finalOpacity;
          }

          // Planet core
          ctx.beginPath();
          ctx.arc(sn.x, sn.y, r, 0, Math.PI * 2);
          ctx.fillStyle = node.color;
          ctx.fill();

          // Rim stroke
          ctx.lineWidth = 0.9 * worldLineScale;
          ctx.strokeStyle =
            cfg.theme === 'cosmos'
              ? 'rgba(255, 255, 255, 0.28)'
              : 'rgba(15, 23, 42, 0.2)';
          ctx.stroke();
        }

        // Crisp selection / hover / search focus ring
        if (isSelected || isHovered || isSpotlightCenter || isActiveSearch || isCenter) {
          ctx.save();
          ctx.globalAlpha = Math.max(0.85, finalOpacity);
          ctx.strokeStyle =
            isActiveSearch || isSelected || isCenter
              ? palette.ringHighlight
              : '#ffffff';
          ctx.lineWidth = 2 * worldLineScale;
          ctx.beginPath();
          ctx.arc(sn.x, sn.y, r + 3.2 * worldLineScale, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.restore();
      ctx.globalAlpha = 1;

      // 4. Screen-space crisp typography labels (zoom-threshold fade)
      const fontSize = isCompact ? 11 : 12;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = palette.labelHalo;

      for (const { sn, opacity } of drawOrder) {
        const { node } = sn;
        const isForceVisible =
          sn.id === hovered ||
          sn.id === selId ||
          sn.id === centerId ||
          sn.id === activeSearch ||
          (spotlight.active &&
            (sn.id === spotlight.focusId || spotlight.neighborIds.has(sn.id))) ||
          (hasSearch &&
            Boolean(matchIds?.has(sn.id)) &&
            (matchIds?.size ?? 0) <= 18);

        let labelAlpha = 0;
        if (isForceVisible) {
          labelAlpha = 1;
        } else if (spotlight.active) {
          labelAlpha = 0;
        } else if (hasSearch && !matchIds?.has(sn.id)) {
          labelAlpha = 0;
        } else if (topHubIds.has(sn.id) || node.kind === 'studio') {
          labelAlpha =
            clamp((camera.k - (cfg.textFadeThreshold - 0.35)) / 0.35, 0, 0.88) *
            opacity;
        } else {
          labelAlpha =
            clamp((camera.k - cfg.textFadeThreshold) / 0.55, 0, 1) * opacity;
        }

        if (labelAlpha < 0.04) continue;

        const screenPos = worldToScreen(sn.x, sn.y, camera);
        if (
          screenPos.x < -120 ||
          screenPos.x > width + 120 ||
          screenPos.y < -30 ||
          screenPos.y > height + 30
        ) {
          continue;
        }

        const screenRadius = node.radius * camera.k;
        const displayLabel = truncatePlanetLabel(node.label, MAX_PLANET_LABEL_CHARS);

        ctx.globalAlpha = labelAlpha;
        ctx.font = `${
          isForceVisible || node.isHub ? '600' : '500'
        } ${fontSize}px var(--font-plex-sans), "PingFang SC", system-ui, sans-serif`;

        const ly = screenPos.y + screenRadius + 6;
        ctx.strokeText(displayLabel, screenPos.x, ly);
        ctx.fillStyle = palette.labelColor;
        ctx.fillText(displayLabel, screenPos.x, ly);
      }

      ctx.globalAlpha = 1;

      const sim = simRef.current;
      const simActive = Boolean(sim && sim.alpha() > sim.alphaMin());
      const dragging = pointerRef.current.mode === 'drag';
      return simActive || animatingCamera || dragging || hasActiveBirth;
    }, []);

    const wakeLoop = useCallback(() => {
      if (rafIdRef.current !== null) return;
      const tickFrame = (now: number) => {
        rafIdRef.current = null;
        const keepRunning = drawFrame(now);
        if (keepRunning) {
          rafIdRef.current = requestAnimationFrame(tickFrame);
        }
      };
      rafIdRef.current = requestAnimationFrame(tickFrame);
    }, [drawFrame]);

    // Sync simulation nodes, links, and d3-force configuration
    useEffect(() => {
      const prevMap = simNodeMapRef.current;
      const wasEmpty = prevMap.size === 0;
      const now = performance.now();

      // Build neighbor lookup from incoming links to spawn brand-new nodes near neighbors
      const neighborMap = new Map<string, string[]>();
      for (const l of links) {
        const sList = neighborMap.get(l.sourceId) ?? [];
        sList.push(l.targetId);
        neighborMap.set(l.sourceId, sList);
        const tList = neighborMap.get(l.targetId) ?? [];
        tList.push(l.sourceId);
        neighborMap.set(l.targetId, tList);
      }

      const nextMap = new Map<string, SimNode>();
      const nextSimNodes: SimNode[] = [];

      nodes.forEach((node, index) => {
        const existing = prevMap.get(node.id);
        if (existing) {
          existing.node = node;
          existing.radius = node.radius;
          nextMap.set(node.id, existing);
          nextSimNodes.push(existing);
          return;
        }

        let initX = 0;
        let initY = 0;
        const neighborIds = neighborMap.get(node.id) ?? [];
        let sumX = 0;
        let sumY = 0;
        let posCount = 0;
        for (const nid of neighborIds) {
          const positioned = prevMap.get(nid);
          if (positioned) {
            sumX += positioned.x;
            sumY += positioned.y;
            posCount++;
          }
        }

        if (posCount > 0) {
          const [jx, jy] = hashIdToUnitPair(node.id);
          initX = sumX / posCount + jx * 18;
          initY = sumY / posCount + jy * 18;
        } else {
          const r = 18 * Math.sqrt(index + 1);
          const angle = index * GOLDEN_ANGLE;
          initX = Math.cos(angle) * r;
          initY = Math.sin(angle) * r;
        }

        const created: SimNode = {
          id: node.id,
          node,
          x: initX,
          y: initY,
          vx: 0,
          vy: 0,
          radius: node.radius,
          bornAt: wasEmpty ? 0 : now,
        };
        nextMap.set(node.id, created);
        nextSimNodes.push(created);
      });

      const nextSimLinks: SimLink[] = links
        .filter((l) => nextMap.has(l.sourceId) && nextMap.has(l.targetId))
        .map((l) => ({
          id: l.id,
          kind: l.kind,
          color: l.color,
          dashed: l.dashed,
          source: l.sourceId,
          target: l.targetId,
        }));

      simNodeMapRef.current = nextMap;
      simNodesRef.current = nextSimNodes;
      simLinksRef.current = nextSimLinks;

      const topologyKey = `${nodes
        .map((n) => n.id)
        .sort()
        .join(',')}|${links
        .map((l) => l.id)
        .sort()
        .join(',')}`;
      const physicsKey = [
        config.centerForce,
        config.repelForce,
        config.linkForce,
        config.linkDistance,
        config.nodeSizeScale,
        compact ? '1' : '0',
      ].join('|');

      const topologyChanged = topologyKey !== prevTopologyKeyRef.current;
      const physicsChanged = physicsKey !== prevPhysicsKeyRef.current;
      prevTopologyKeyRef.current = topologyKey;
      prevPhysicsKeyRef.current = physicsKey;

      if (!simRef.current) {
        const sim = forceSimulation<SimNode, SimLink>()
          .alphaDecay(0.028)
          .velocityDecay(0.38)
          .on('tick', () => {
            wakeLoop();
          });
        simRef.current = sim;
      }

      const sim = simRef.current;
      if (topologyChanged || physicsChanged) {
        sim.nodes(nextSimNodes);

        const linkForce = forceLink<SimNode, SimLink>(nextSimLinks)
          .id((d) => d.id)
          .distance((l) =>
            l.kind === 'tag'
              ? config.linkDistance * 0.72
              : l.kind === 'studio'
                ? config.linkDistance * 0.88
                : config.linkDistance
          )
          .strength((l) =>
            l.kind === 'tag'
              ? config.linkForce * 0.55
              : l.kind === 'studio'
                ? config.linkForce * 0.85
                : config.linkForce
          );

        const chargeForce = forceManyBody<SimNode>()
          .strength(-config.repelForce)
          .distanceMax(compact ? 260 : 540);

        const gx = forceX<SimNode>(0).strength(config.centerForce);
        const gy = forceY<SimNode>(0).strength(config.centerForce);
        const collide = forceCollide<SimNode>(
          (d) => d.radius + (compact ? 4 : 6)
        ).iterations(2);

        sim
          .force('link', linkForce)
          .force('charge', chargeForce)
          .force('x', gx)
          .force('y', gy)
          .force('collide', collide);

        if (wasEmpty && nextSimNodes.length > 0) {
          // Warm-start synchronously so the star map opens nicely spread out
          sim.alpha(1);
          sim.tick(45);
          sim.alpha(0.32).restart();
        } else if (nextSimNodes.length > 0) {
          sim.alpha(topologyChanged ? 0.45 : 0.35).restart();
        } else {
          sim.stop();
        }
      }

      wakeLoop();
    }, [
      nodes,
      links,
      config.centerForce,
      config.repelForce,
      config.linkForce,
      config.linkDistance,
      config.nodeSizeScale,
      compact,
      wakeLoop,
    ]);

    // Track newly revealed Timelapse nodes for smooth 450ms entrance bloom
    useEffect(() => {
      if (!visibleNodeIds) {
        prevVisibleSetRef.current = null;
        wakeLoop();
        return;
      }

      const prevSet = prevVisibleSetRef.current;
      const now = performance.now();
      if (prevSet) {
        for (const id of visibleNodeIds) {
          if (!prevSet.has(id)) {
            const sn = simNodeMapRef.current.get(id);
            if (sn) sn.bornAt = now;
          }
        }
      }
      prevVisibleSetRef.current = new Set(visibleNodeIds);
      wakeLoop();
    }, [visibleNodeIds, wakeLoop]);

    // Wake render loop on purely visual prop updates
    useEffect(() => {
      wakeLoop();
    }, [
      config.theme,
      config.colorBy,
      config.showArrows,
      config.showStarfield,
      config.linkThickness,
      config.textFadeThreshold,
      selectedId,
      pinnedSpotlightId,
      searchMatchIds,
      activeSearchId,
      visibleLinkIds,
      centerNodeId,
      wakeLoop,
    ]);

    const animateCameraTo = useCallback(
      (to: PlanetCamera, durationMs = 280) => {
        if (durationMs <= 0) {
          cameraAnimRef.current = null;
          cameraRef.current = to;
          wakeLoop();
          return;
        }
        cameraAnimRef.current = {
          from: { ...cameraRef.current },
          to,
          startAt: performance.now(),
          durationMs,
        };
        wakeLoop();
      },
      [wakeLoop]
    );

    const getVisiblePositionedNodes = useCallback(() => {
      const vis = propsRef.current.visibleNodeIds;
      return simNodesRef.current
        .filter((sn) => !vis || vis.has(sn.id))
        .map((sn) => ({
          id: sn.id,
          x: sn.x,
          y: sn.y,
          radius: sn.radius,
        }));
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        fitView: (durationMs = 280) => {
          const { width, height } = sizeRef.current;
          if (width <= 0 || height <= 0) return;
          const target = computeFitCamera(
            getVisiblePositionedNodes(),
            width,
            height,
            compact ? 26 : 52
          );
          animateCameraTo(target, durationMs);
        },
        focusNode: (nodeId: string, targetZoom?: number, durationMs = 320) => {
          const { width, height } = sizeRef.current;
          if (width <= 0 || height <= 0) return;
          const sn = simNodeMapRef.current.get(nodeId);
          if (!sn) return;
          const nextK =
            targetZoom !== undefined
              ? clamp(targetZoom, 0.25, 3.2)
              : Math.max(cameraRef.current.k, 1.25);
          animateCameraTo(
            {
              x: width / 2 - sn.x * nextK,
              y: height / 2 - sn.y * nextK,
              k: nextK,
            },
            durationMs
          );
        },
        zoomBy: (factor: number, durationMs = 180) => {
          const { width, height } = sizeRef.current;
          if (width <= 0 || height <= 0) return;
          const cur = cameraRef.current;
          const nextK = clamp(cur.k * factor, 0.18, 4.5);
          const worldCenter = screenToWorld(width / 2, height / 2, cur);
          animateCameraTo(
            {
              x: width / 2 - worldCenter.x * nextK,
              y: height / 2 - worldCenter.y * nextK,
              k: nextK,
            },
            durationMs
          );
        },
        reheat: (alpha = 0.65) => {
          if (!simRef.current) return;
          simRef.current.alpha(alpha).restart();
          wakeLoop();
        },
      }),
      [animateCameraTo, compact, getVisiblePositionedNodes, wakeLoop]
    );

    // ResizeObserver for crisp high-DPI backing store + initial centering
    useEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      const updateSize = () => {
        const rect = container.getBoundingClientRect();
        const width = Math.max(0, Math.round(rect.width));
        const height = Math.max(0, Math.round(rect.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        sizeRef.current = { width, height, dpr };
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);

        if (!hasInitialFitRef.current && width > 0 && height > 0) {
          hasInitialFitRef.current = true;
          cameraRef.current = computeFitCamera(
            getVisiblePositionedNodes(),
            width,
            height,
            compact ? 26 : 52
          );
        }
        wakeLoop();
      };

      updateSize();
      const observer = new ResizeObserver(updateSize);
      observer.observe(container);
      return () => observer.disconnect();
    }, [compact, getVisiblePositionedNodes, wakeLoop]);

    // Auto-fit view when structural scope/filter trigger changes after mount
    useEffect(() => {
      if (autoFitTrigger === undefined) return;
      if (prevAutoFitTriggerRef.current === autoFitTrigger) return;
      prevAutoFitTriggerRef.current = autoFitTrigger;
      if (!hasInitialFitRef.current) return;
      const frame = requestAnimationFrame(() => {
        const { width, height } = sizeRef.current;
        if (width <= 0 || height <= 0) return;
        const target = computeFitCamera(
          getVisiblePositionedNodes(),
          width,
          height,
          compact ? 26 : 52
        );
        animateCameraTo(target, 280);
      });
      return () => cancelAnimationFrame(frame);
    }, [autoFitTrigger, animateCameraTo, compact, getVisiblePositionedNodes]);

    // Native non-passive wheel zoom centered on pointer
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const handleWheel = (e: WheelEvent) => {
        e.preventDefault();
        cameraAnimRef.current = null;
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;

        const cur = cameraRef.current;
        const worldPt = screenToWorld(sx, sy, cur);
        const factor = Math.exp(-e.deltaY * 0.0014);
        const nextK = clamp(cur.k * factor, 0.18, 4.5);

        cameraRef.current = {
          x: sx - worldPt.x * nextK,
          y: sy - worldPt.y * nextK,
          k: nextK,
        };
        wakeLoop();
      };

      canvas.addEventListener('wheel', handleWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', handleWheel);
    }, [wakeLoop]);

    // Cleanup simulation & rAF on unmount
    useEffect(() => {
      return () => {
        simRef.current?.stop();
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
      };
    }, []);

    const updateHoverState = useCallback(
      (nextId: string | null) => {
        if (hoveredIdRef.current === nextId) return;
        hoveredIdRef.current = nextId;
        propsRef.current.onHoverNode?.(nextId);

        if (nextId) {
          const sn = simNodeMapRef.current.get(nextId);
          if (sn) {
            const screen = worldToScreen(sn.x, sn.y, cameraRef.current);
            setHoverBadge({
              node: sn.node,
              x: screen.x,
              y: screen.y - sn.radius * cameraRef.current.k - 10,
            });
          }
          setCursorStyle('pointer');
        } else {
          setHoverBadge(null);
          setCursorStyle(pointerRef.current.mode === 'pan' ? 'grabbing' : 'grab');
        }
        wakeLoop();
      },
      [wakeLoop]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      cameraAnimRef.current = null;

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const world = screenToWorld(sx, sy, cameraRef.current);
      const hitId = hitTestPlanetNode(
        world.x,
        world.y,
        getVisiblePositionedNodes(),
        cameraRef.current.k
      );

      canvas.setPointerCapture(e.pointerId);
      pointerRef.current = {
        pointerId: e.pointerId,
        mode: hitId ? 'drag' : 'pan',
        nodeId: hitId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        dragged: false,
      };
      if (!hitId) {
        setCursorStyle('grabbing');
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ptr = pointerRef.current;

      if (ptr.mode === 'pan') {
        const dx = e.clientX - ptr.lastClientX;
        const dy = e.clientY - ptr.lastClientY;
        ptr.lastClientX = e.clientX;
        ptr.lastClientY = e.clientY;
        if (
          Math.hypot(e.clientX - ptr.startClientX, e.clientY - ptr.startClientY) >= 4
        ) {
          ptr.dragged = true;
        }
        cameraRef.current = {
          ...cameraRef.current,
          x: cameraRef.current.x + dx,
          y: cameraRef.current.y + dy,
        };
        wakeLoop();
        return;
      }

      if (ptr.mode === 'drag' && ptr.nodeId) {
        const dist = Math.hypot(
          e.clientX - ptr.startClientX,
          e.clientY - ptr.startClientY
        );
        if (dist >= 4 && !ptr.dragged) {
          ptr.dragged = true;
          setHoverBadge(null);
          setCursorStyle('grabbing');
          simRef.current?.alphaTarget(0.28).restart();
        }
        if (ptr.dragged) {
          const rect = canvas.getBoundingClientRect();
          const world = screenToWorld(
            e.clientX - rect.left,
            e.clientY - rect.top,
            cameraRef.current
          );
          const sn = simNodeMapRef.current.get(ptr.nodeId);
          if (sn) {
            sn.fx = world.x;
            sn.fy = world.y;
          }
          wakeLoop();
        }
        return;
      }

      // Resting hover hit-test
      const rect = canvas.getBoundingClientRect();
      const world = screenToWorld(
        e.clientX - rect.left,
        e.clientY - rect.top,
        cameraRef.current
      );
      const hitId = hitTestPlanetNode(
        world.x,
        world.y,
        getVisiblePositionedNodes(),
        cameraRef.current.k
      );
      updateHoverState(hitId);
    };

    const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      const ptr = pointerRef.current;
      if (ptr.mode === 'none') return;

      if (canvas?.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }

      if (ptr.mode === 'drag' && ptr.nodeId) {
        const sn = simNodeMapRef.current.get(ptr.nodeId);
        if (sn) {
          sn.fx = null;
          sn.fy = null;
        }
        if (ptr.dragged) {
          simRef.current?.alphaTarget(0);
        } else {
          // Click on node
          const now = performance.now();
          const lastTap = lastTapRef.current;
          if (lastTap && lastTap.nodeId === ptr.nodeId && now - lastTap.time < 320) {
            lastTapRef.current = null;
            propsRef.current.onDoubleClickNode?.(ptr.nodeId);
          } else {
            lastTapRef.current = { nodeId: ptr.nodeId, time: now };
            propsRef.current.onSelectNode?.(ptr.nodeId);
          }
        }
      } else if (ptr.mode === 'pan' && !ptr.dragged) {
        propsRef.current.onSelectNode?.(null);
      }

      pointerRef.current = {
        pointerId: -1,
        mode: 'none',
        nodeId: null,
        startClientX: 0,
        startClientY: 0,
        lastClientX: 0,
        lastClientY: 0,
        dragged: false,
      };
      setCursorStyle(hoveredIdRef.current ? 'pointer' : 'grab');
      wakeLoop();
    };

    const isCosmos = config.theme === 'cosmos';
    const showHoverTooltip =
      hoverBadge &&
      pointerRef.current.mode === 'none' &&
      (compact ||
        Array.from(hoverBadge.node.label).length > MAX_PLANET_LABEL_CHARS ||
        hoverBadge.node.kind === 'doc' ||
        hoverBadge.node.kind === 'studio');

    return (
      <div
        ref={containerRef}
        className={`relative h-full w-full overflow-hidden select-none ${className}`}
      >
        <canvas
          ref={canvasRef}
          style={{ cursor: cursorStyle, touchAction: 'none' }}
          className="block h-full w-full"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onPointerLeave={() => {
            if (pointerRef.current.mode === 'none') {
              updateHoverState(null);
            }
          }}
        />

        {showHoverTooltip && (
          <div
            style={{
              left: clamp(
                hoverBadge.x,
                16,
                Math.max(16, sizeRef.current.width - 16)
              ),
              top: clamp(
                hoverBadge.y,
                46,
                Math.max(46, sizeRef.current.height - 20)
              ),
              transform: 'translate(-50%, -100%)',
            }}
            className={`pointer-events-none absolute z-10 max-w-[230px] rounded-lg border px-2.5 py-1.5 text-[11px] shadow-lg backdrop-blur ${
              isCosmos
                ? 'border-slate-700/80 bg-slate-900/92 text-slate-100'
                : 'border-[var(--line-hairline)] bg-white/95 text-[var(--ink-primary)]'
            }`}
          >
            <div className="truncate font-semibold">{hoverBadge.node.label}</div>
            <div
              className={`mt-0.5 flex items-center gap-1.5 text-[10px] ${
                isCosmos ? 'text-slate-400' : 'text-[var(--ink-secondary)]'
              }`}
            >
              {hoverBadge.node.kind === 'doc' && hoverBadge.node.layer ? (
                <>
                  <span>{LAYER_META[hoverBadge.node.layer].shortLabel}</span>
                  <span>·</span>
                  <span className="truncate">{hoverBadge.node.domain}</span>
                  {hoverBadge.node.mastery && (
                    <>
                      <span>·</span>
                      <span>{MASTERY_META[hoverBadge.node.mastery].label}</span>
                    </>
                  )}
                </>
              ) : hoverBadge.node.kind === 'studio' ? (
                <>
                  <span>Studio 出站作品</span>
                  {hoverBadge.node.studioPacket?.stage && (
                    <>
                      <span>·</span>
                      <span>
                        {STUDIO_STAGE_META[
                          hoverBadge.node.studioPacket.stage as StudioStage
                        ]?.label ?? hoverBadge.node.studioPacket.stage}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span>标签引力枢纽</span>
              )}
              <span>·</span>
              <span className="font-mono tabular-nums">
                {hoverBadge.node.degree} 连线
              </span>
            </div>
          </div>
        )}
      </div>
    );
  }
);
