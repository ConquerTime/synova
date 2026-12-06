import type { EdgeKind, KbDocSummary, KbEdge } from './types';

export const EDGE_KINDS: readonly EdgeKind[] = ['source', 'prereq', 'related', 'mention'];

export type EdgeKindFilter = Record<EdgeKind, boolean>;

export interface ScopedGraphResult {
  scopedDocs: KbDocSummary[];
  scopedEdges: KbEdge[];
  edgeCountsByKind: Record<EdgeKind, number>;
  centerDirectNeighborIds: Set<string>;
}

export interface SpotlightState {
  active: boolean;
  focusId: string | null;
  neighborIds: Set<string>;
  incidentEdgeIds: Set<string>;
}

/**
 * Resolves active edge-kind filters, defaulting `mention` off in full-graph mode
 * and on in focused 1-hop/2-hop views unless the user explicitly overrides it.
 */
export function resolveEffectiveEdgeKinds(
  baseKinds: Record<Exclude<EdgeKind, 'mention'>, boolean>,
  focusHops: 0 | 1 | 2,
  mentionOverride: boolean | null
): EdgeKindFilter {
  return {
    ...baseKinds,
    mention: mentionOverride ?? focusHops > 0,
  };
}

function collectHopNeighborhoodIds(
  centerId: string,
  candidateEdges: KbEdge[],
  hops: 1 | 2
): Set<string> {
  const keep = new Set<string>([centerId]);
  let frontier = new Set<string>([centerId]);

  for (let step = 0; step < hops; step++) {
    const next = new Set<string>();
    for (const edge of candidateEdges) {
      if (frontier.has(edge.source) && !keep.has(edge.target)) {
        keep.add(edge.target);
        next.add(edge.target);
      }
      if (frontier.has(edge.target) && !keep.has(edge.source)) {
        keep.add(edge.source);
        next.add(edge.source);
      }
    }
    frontier = next;
    if (frontier.size === 0) break;
  }

  return keep;
}

function countEdgesByKind(edges: KbEdge[]): Record<EdgeKind, number> {
  const counts: Record<EdgeKind, number> = {
    source: 0,
    prereq: 0,
    related: 0,
    mention: 0,
  };
  for (const edge of edges) {
    counts[edge.kind] += 1;
  }
  return counts;
}

/**
 * Computes the visible subgraph (nodes, enabled edges, per-kind counts in scope,
 * and 1-hop neighbors of the center node) for full or N-hop neighborhood views.
 */
export function filterAndScopeGraph(
  docs: KbDocSummary[],
  edges: KbEdge[],
  focusHops: 0 | 1 | 2,
  centerId: string | null,
  enabledKinds: EdgeKindFilter
): ScopedGraphResult {
  const allowedIds = new Set(docs.map((d) => d.id));
  const allowedEdges = edges.filter(
    (e) => allowedIds.has(e.source) && allowedIds.has(e.target)
  );
  const enabledAllowedEdges = allowedEdges.filter((e) => enabledKinds[e.kind]);

  let scopedDocs: KbDocSummary[];
  let scopedEdges: KbEdge[];
  let edgeCountsByKind: Record<EdgeKind, number>;

  if (focusHops === 0 || !centerId || !allowedIds.has(centerId)) {
    scopedDocs = docs;
    scopedEdges = enabledAllowedEdges;
    edgeCountsByKind = countEdgesByKind(allowedEdges);
  } else {
    const allKindsHopIds = collectHopNeighborhoodIds(centerId, allowedEdges, focusHops);
    const allKindsScopeEdges = allowedEdges.filter(
      (e) => allKindsHopIds.has(e.source) && allKindsHopIds.has(e.target)
    );
    edgeCountsByKind = countEdgesByKind(allKindsScopeEdges);

    const enabledHopIds = collectHopNeighborhoodIds(
      centerId,
      enabledAllowedEdges,
      focusHops
    );
    scopedDocs = docs.filter((d) => enabledHopIds.has(d.id));
    scopedEdges = enabledAllowedEdges.filter(
      (e) => enabledHopIds.has(e.source) && enabledHopIds.has(e.target)
    );
  }

  const centerDirectNeighborIds = new Set<string>();
  if (centerId) {
    for (const edge of scopedEdges) {
      if (edge.source === centerId && edge.target !== centerId) {
        centerDirectNeighborIds.add(edge.target);
      } else if (edge.target === centerId && edge.source !== centerId) {
        centerDirectNeighborIds.add(edge.source);
      }
    }
  }

  return {
    scopedDocs,
    scopedEdges,
    edgeCountsByKind,
    centerDirectNeighborIds,
  };
}

/**
 * Computes 1-hop spotlight membership (center node, direct neighbors, incident edges)
 * within the currently visible edge set.
 */
export function computeSpotlight(
  focusId: string | null,
  scopedEdges: KbEdge[]
): SpotlightState {
  if (!focusId) {
    return {
      active: false,
      focusId: null,
      neighborIds: new Set<string>(),
      incidentEdgeIds: new Set<string>(),
    };
  }

  const neighborIds = new Set<string>();
  const incidentEdgeIds = new Set<string>();

  for (const edge of scopedEdges) {
    if (edge.source === focusId) {
      incidentEdgeIds.add(edge.id);
      if (edge.target !== focusId) neighborIds.add(edge.target);
    } else if (edge.target === focusId) {
      incidentEdgeIds.add(edge.id);
      if (edge.source !== focusId) neighborIds.add(edge.source);
    }
  }

  return {
    active: true,
    focusId,
    neighborIds,
    incidentEdgeIds,
  };
}
