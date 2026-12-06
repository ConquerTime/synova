import { ALL_LAYERS } from './ui-meta';
import type {
  KbDocSummary,
  KbEdge,
  KbLayer,
  MasteryLevel,
  ReviewStateFile,
} from './types';

export type TreeSortMode = 'name' | 'mtime' | 'mastery';
export type TreeLabelMode = 'title' | 'filename';
export type MasteryCounts = Record<MasteryLevel, number>;

export interface FolderTreeNode {
  id: string;
  kind: 'folder';
  name: string;
  path: string;
  parentPath: string | null;
  depth: number;
  layer: KbLayer;
  docCount: number;
  masteryCounts: MasteryCounts;
  latestMtimeMs: number;
  children: DirectoryTreeNode[];
}

export interface DocTreeNode {
  id: string;
  kind: 'doc';
  name: string;
  filename: string;
  path: string;
  parentPath: string;
  depth: number;
  layer: KbLayer;
  doc: KbDocSummary;
  mastery: MasteryLevel;
}

export type DirectoryTreeNode = FolderTreeNode | DocTreeNode;

export interface FlatTreeRow {
  node: DirectoryTreeNode;
  depth: number;
  isExpanded: boolean;
  hasChildren: boolean;
}

export interface DocNeighborGroups {
  sources: KbDocSummary[];
  prereqs: KbDocSummary[];
  related: KbDocSummary[];
  backlinks: KbDocSummary[];
}

export interface HighlightSegment {
  text: string;
  matched: boolean;
}

export interface DirectoryTreeBuildResult {
  roots: FolderTreeNode[];
  autoExpandedPaths: Set<string>;
  folderByPath: Map<string, FolderTreeNode>;
  docById: Map<string, DocTreeNode>;
  totalVisibleDocs: number;
}

export const MAPS_FOLDER_PATH = 'wiki/_maps';

export function folderNodeId(folderPath: string): string {
  return `folder:${folderPath}`;
}

export function docNodeId(docId: string): string {
  return `doc:${docId}`;
}

export function isMapsFolder(folderPath: string): boolean {
  return folderPath === MAPS_FOLDER_PATH;
}

export function isMapsDoc(relPath: string): boolean {
  return relPath.startsWith(`${MAPS_FOLDER_PATH}/`);
}

export const MASTERY_PRIORITY: Record<MasteryLevel, number> = {
  gap: 0,
  partial: 1,
  untested: 2,
  strong: 3,
};

const naturalCollator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base',
});

export function naturalCompare(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

function emptyMasteryCounts(): MasteryCounts {
  return {
    untested: 0,
    gap: 0,
    partial: 0,
    strong: 0,
  };
}

function tokenizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export function getFilenameFromRelPath(relPath: string): string {
  const parts = relPath.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : relPath;
}

/**
 * Splits a relative document or folder path on `/` and returns all cumulative ancestor
 * folder paths from outermost to immediate parent.
 * Example: `'wiki/ai-agent/05-memory.md'` -> `['wiki', 'wiki/ai-agent']`
 */
export function getAncestorFolderPaths(relPathOrFolderPath: string): string[] {
  const segments = relPathOrFolderPath.split('/').filter(Boolean);
  if (segments.length <= 1) return [];
  const ancestors: string[] = [];
  let acc = '';
  for (let i = 0; i < segments.length - 1; i++) {
    acc = acc ? `${acc}/${segments[i]}` : segments[i];
    ancestors.push(acc);
  }
  return ancestors;
}

export function matchesTreeQuery(doc: KbDocSummary, query: string): boolean {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return true;

  const filename = getFilenameFromRelPath(doc.relPath);
  const fields = [
    doc.title.toLowerCase(),
    filename.toLowerCase(),
    doc.relPath.toLowerCase(),
    ...doc.tags.map((t) => t.toLowerCase()),
  ];

  return tokens.every((token) => fields.some((field) => field.includes(token)));
}

export function highlightMatchSegments(
  text: string,
  query: string
): HighlightSegment[] {
  const tokens = Array.from(new Set(tokenizeQuery(query))).sort(
    (a, b) => b.length - a.length
  );
  if (!text || tokens.length === 0) {
    return [{ text, matched: false }];
  }

  const lower = text.toLowerCase();
  const ranges: Array<[number, number]> = [];

  for (const token of tokens) {
    let startIdx = 0;
    while (startIdx < lower.length) {
      const idx = lower.indexOf(token, startIdx);
      if (idx === -1) break;
      ranges.push([idx, idx + token.length]);
      startIdx = idx + token.length;
    }
  }

  if (ranges.length === 0) {
    return [{ text, matched: false }];
  }

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const prev = merged[merged.length - 1];
    if (!prev || start > prev[1]) {
      merged.push([start, end]);
    } else if (end > prev[1]) {
      prev[1] = end;
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), matched: false });
    }
    segments.push({ text: text.slice(start, end), matched: true });
    cursor = end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), matched: false });
  }

  return segments;
}

function folderWeaknessScore(folder: FolderTreeNode): number {
  const c = folder.masteryCounts;
  const total = Math.max(1, c.gap + c.partial + c.untested + c.strong);
  return (c.gap * 3 + c.partial * 2 + c.untested) / total;
}

function compareFolders(
  a: FolderTreeNode,
  b: FolderTreeNode,
  sortMode: TreeSortMode
): number {
  if (sortMode === 'mtime') {
    const diff = b.latestMtimeMs - a.latestMtimeMs;
    if (diff !== 0) return diff;
  } else if (sortMode === 'mastery') {
    const diff = folderWeaknessScore(b) - folderWeaknessScore(a);
    if (Math.abs(diff) > 1e-9) return diff > 0 ? 1 : -1;
  }
  return naturalCompare(a.name, b.name);
}

function compareDocs(
  a: DocTreeNode,
  b: DocTreeNode,
  sortMode: TreeSortMode
): number {
  if (sortMode === 'mtime') {
    const diff = b.doc.mtimeMs - a.doc.mtimeMs;
    if (diff !== 0) return diff;
  } else if (sortMode === 'mastery') {
    const aHtml = a.doc.kind === 'html';
    const bHtml = b.doc.kind === 'html';
    if (aHtml !== bHtml) return aHtml ? 1 : -1;
    const diff = MASTERY_PRIORITY[a.mastery] - MASTERY_PRIORITY[b.mastery];
    if (diff !== 0) return diff;
  }
  return naturalCompare(a.filename, b.filename);
}

export function buildDirectoryTree(
  docs: KbDocSummary[],
  reviewState: ReviewStateFile,
  options: { sortMode: TreeSortMode; query?: string }
): DirectoryTreeBuildResult {
  const query = options.query?.trim() ?? '';
  const filteredDocs = query
    ? docs.filter((doc) => matchesTreeQuery(doc, query))
    : docs;

  const folderByPath = new Map<string, FolderTreeNode>();
  const docById = new Map<string, DocTreeNode>();
  const autoExpandedPaths = new Set<string>();
  const rootsByLayer = new Map<KbLayer, FolderTreeNode>();

  const ensureFolder = (
    folderPath: string,
    name: string,
    parentPath: string | null,
    depth: number,
    layer: KbLayer
  ): FolderTreeNode => {
    const existing = folderByPath.get(folderPath);
    if (existing) return existing;

    const node: FolderTreeNode = {
      id: folderNodeId(folderPath),
      kind: 'folder',
      name,
      path: folderPath,
      parentPath,
      depth,
      layer,
      docCount: 0,
      masteryCounts: emptyMasteryCounts(),
      latestMtimeMs: 0,
      children: [],
    };
    folderByPath.set(folderPath, node);

    if (parentPath === null) {
      rootsByLayer.set(layer, node);
    } else {
      const parent = folderByPath.get(parentPath);
      if (parent) {
        parent.children.push(node);
      }
    }
    return node;
  };

  for (const doc of filteredDocs) {
    const segments = doc.relPath.split('/').filter(Boolean);
    if (segments.length === 0) continue;

    // Ensure root layer folder exists even if relPath somehow had only 1 segment
    let parentFolder: FolderTreeNode;
    if (segments.length === 1) {
      parentFolder = ensureFolder(doc.layer, doc.layer, null, 0, doc.layer);
      autoExpandedPaths.add(doc.layer);
    } else {
      let currentPath = '';
      let prevPath: string | null = null;
      let lastFolder: FolderTreeNode | null = null;

      for (let i = 0; i < segments.length - 1; i++) {
        const seg = segments[i];
        currentPath = currentPath ? `${currentPath}/${seg}` : seg;
        lastFolder = ensureFolder(currentPath, seg, prevPath, i, doc.layer);
        autoExpandedPaths.add(currentPath);
        prevPath = currentPath;
      }
      parentFolder = lastFolder!;
    }

    const filename = segments[segments.length - 1];
    const mastery: MasteryLevel = reviewState.docs[doc.id]?.mastery ?? 'untested';
    const docNode: DocTreeNode = {
      id: docNodeId(doc.id),
      kind: 'doc',
      name: doc.title,
      filename,
      path: doc.relPath,
      parentPath: parentFolder.path,
      depth: parentFolder.depth + 1,
      layer: doc.layer,
      doc,
      mastery,
    };

    parentFolder.children.push(docNode);
    docById.set(doc.id, docNode);
  }

  const finalizeFolder = (folder: FolderTreeNode): void => {
    const childFolders: FolderTreeNode[] = [];
    const childDocs: DocTreeNode[] = [];

    for (const child of folder.children) {
      if (child.kind === 'folder') {
        finalizeFolder(child);
        childFolders.push(child);
        folder.docCount += child.docCount;
        folder.masteryCounts.untested += child.masteryCounts.untested;
        folder.masteryCounts.gap += child.masteryCounts.gap;
        folder.masteryCounts.partial += child.masteryCounts.partial;
        folder.masteryCounts.strong += child.masteryCounts.strong;
        if (child.latestMtimeMs > folder.latestMtimeMs) {
          folder.latestMtimeMs = child.latestMtimeMs;
        }
      } else {
        childDocs.push(child);
        folder.docCount += 1;
        if (child.doc.kind === 'md') {
          folder.masteryCounts[child.mastery] += 1;
        }
        if (child.doc.mtimeMs > folder.latestMtimeMs) {
          folder.latestMtimeMs = child.doc.mtimeMs;
        }
      }
    }

    childFolders.sort((a, b) => compareFolders(a, b, options.sortMode));
    childDocs.sort((a, b) => compareDocs(a, b, options.sortMode));
    folder.children = [...childFolders, ...childDocs];
  };

  const roots: FolderTreeNode[] = [];
  for (const layer of ALL_LAYERS) {
    const root = rootsByLayer.get(layer);
    if (root && root.children.length > 0) {
      finalizeFolder(root);
      roots.push(root);
    }
  }

  return {
    roots,
    autoExpandedPaths,
    folderByPath,
    docById,
    totalVisibleDocs: docById.size,
  };
}

/**
 * Default expansion: expand top-level layers (depth 0) so level-2 subfolders are
 * immediately visible while individual files inside subfolders start collapsed.
 */
export function getDefaultExpandedPaths(roots: FolderTreeNode[]): string[] {
  return roots.map((root) => root.path);
}

export function collectAllFolderPaths(roots: FolderTreeNode[]): string[] {
  const paths: string[] = [];
  const walk = (nodes: DirectoryTreeNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'folder') {
        paths.push(node.path);
        walk(node.children);
      }
    }
  };
  walk(roots);
  return paths;
}

export function flattenVisibleTree(
  roots: FolderTreeNode[],
  expandedPaths: ReadonlySet<string>
): FlatTreeRow[] {
  const rows: FlatTreeRow[] = [];

  const walk = (nodes: DirectoryTreeNode[], depth: number) => {
    for (const node of nodes) {
      if (node.kind === 'folder') {
        const hasChildren = node.children.length > 0;
        const isExpanded = hasChildren && expandedPaths.has(node.path);
        rows.push({ node, depth, isExpanded, hasChildren });
        if (isExpanded) {
          walk(node.children, depth + 1);
        }
      } else {
        rows.push({ node, depth, isExpanded: false, hasChildren: false });
      }
    }
  };

  walk(roots, 0);
  return rows;
}

/**
 * Computes directional neighbor groups for `docId` from `KbEdge[]`, matching the exact
 * edge-orientation semantics in `KbIndexManager.rebuild`:
 * - `source` / `prereq`: edge.source -> edge.target (upstream -> referencing doc)
 * - `related` / `mention`: edge.source -> edge.target (referencing doc -> target)
 */
export function computeDocNeighborsFromEdges(
  docId: string,
  edges: readonly KbEdge[],
  docsById: ReadonlyMap<string, KbDocSummary>
): DocNeighborGroups {
  const sources = new Map<string, KbDocSummary>();
  const prereqs = new Map<string, KbDocSummary>();
  const related = new Map<string, KbDocSummary>();
  const backlinks = new Map<string, KbDocSummary>();

  for (const edge of edges) {
    if (edge.source === edge.target) continue;

    if (edge.kind === 'source') {
      if (edge.target === docId) {
        const item = docsById.get(edge.source);
        if (item) sources.set(item.id, item);
      } else if (edge.source === docId) {
        const item = docsById.get(edge.target);
        if (item) backlinks.set(item.id, item);
      }
    } else if (edge.kind === 'prereq') {
      if (edge.target === docId) {
        const item = docsById.get(edge.source);
        if (item) prereqs.set(item.id, item);
      } else if (edge.source === docId) {
        const item = docsById.get(edge.target);
        if (item) backlinks.set(item.id, item);
      }
    } else {
      // 'related' | 'mention'
      if (edge.source === docId) {
        const item = docsById.get(edge.target);
        if (item) related.set(item.id, item);
      } else if (edge.target === docId) {
        const item = docsById.get(edge.source);
        if (item) backlinks.set(item.id, item);
      }
    }
  }

  const sortBucket = (bucket: Map<string, KbDocSummary>): KbDocSummary[] =>
    Array.from(bucket.values()).sort((a, b) =>
      naturalCompare(a.relPath, b.relPath)
    );

  return {
    sources: sortBucket(sources),
    prereqs: sortBucket(prereqs),
    related: sortBucket(related),
    backlinks: sortBucket(backlinks),
  };
}
