import fs from 'node:fs';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import MiniSearch from 'minisearch';
import { QUEUE_DIR_REL, QUEUE_FILE_REL } from '../../../cli/src/lib/revision-queue/core.js';
import { parseHtmlDoc, parseMarkdownDoc, MAX_HTML_BYTES, resolveRelativeDocId, stripMarkdownFormatting, toPosixPath } from './parser';
import { ReviewStore } from './review-store';
import { buildWeakSpotSummary } from './weak-spots';
import { resolveKbRoot } from './kb-root-resolver';
import { parseStudyPlans } from './study-plan';
import { learningCore, reviewDisabledDocIds } from './learning-state';
import type {
  BrokenLink,
  DocPalaceEntry,
  DomainCoverageRow,
  EdgeKind,
  KbCorpusResponse,
  KbDocDetail,
  KbDocSummary,
  KbEdge,
  KbLayer,
  KbRoute,
  KbRouteMember,
  LearningStateFile,
  MasteryLevel,
  ReviewStateFile,
  SearchHit,
  StudyPlan,
} from './types';

const LEARNING_STATE_FILE_REL = '.kb/learning-state.json';

const LAYERS: KbLayer[] = ['sources', 'wiki', 'self', 'spaces'];
const EDGE_PRIORITY: Record<EdgeKind, number> = {
  source: 3,
  prereq: 3,
  related: 2,
  mention: 1,
};

export interface KbEventPayload {
  type: 'kb-updated';
  file: string;
  updatedAt: string;
}

/** Independent event for the revision queue's single local state file. */
export interface QueueEventPayload {
  type: 'queue-updated';
  file: string;
  updatedAt: string;
}

/** Independent event for `.kb/learning-state.json` (no Markdown reindex). */
export interface LearningEventPayload {
  type: 'learning-updated';
  file: string;
  updatedAt: string;
}

type Subscriber = (event: KbEventPayload) => void;
type QueueSubscriber = (event: QueueEventPayload) => void;
type LearningSubscriber = (event: LearningEventPayload) => void;

interface SearchDocumentRecord {
  id: string;
  title: string;
  tagsText: string;
  headingsText: string;
  bodyText: string;
}

/**
 * Splits English identifiers/words and produces CJK unigrams + bigrams
 * so both single-character and multi-character Chinese queries match cleanly.
 */
export function tokenizeText(text: string): string[] {
  const lower = text.toLowerCase();
  const tokens: string[] = [];
  const latinMatches = lower.match(/[a-z0-9][a-z0-9._-]{0,40}/g);
  if (latinMatches) {
    tokens.push(...latinMatches);
  }
  const cjkRuns = lower.match(/[\u4e00-\u9fff]+/g);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      for (let i = 0; i < run.length; i++) {
        tokens.push(run[i]);
        if (i + 1 < run.length) {
          tokens.push(run.slice(i, i + 2));
        }
      }
      if (run.length > 2 && run.length <= 8) {
        tokens.push(run);
      }
    }
  }
  return tokens;
}

export function getKbRoot(): string {
  return resolveKbRoot().kbRoot;
}

export class KbIndexManager {
  readonly kbRoot: string;
  readonly reviewStore: ReviewStore;
  private watchEnabled: boolean;
  private watcher: FSWatcher | null = null;
  private rebuildTimer: NodeJS.Timeout | null = null;
  private subscribers = new Set<Subscriber>();
  private queueWatcher: FSWatcher | null = null;
  private queueTimer: NodeJS.Timeout | null = null;
  private queueSubscribers = new Set<QueueSubscriber>();
  private learningWatcher: FSWatcher | null = null;
  private learningTimer: NodeJS.Timeout | null = null;
  private learningSubscribers = new Set<LearningSubscriber>();

  private docsById = new Map<string, KbDocDetail>();
  private edges: KbEdge[] = [];
  private routes: KbRoute[] = [];
  private plans: StudyPlan[] = [];
  private backlinksById = new Map<string, Set<string>>();
  private brokenLinks: BrokenLink[] = [];
  private palaces: DocPalaceEntry[] = [];
  private searchIndex: MiniSearch<SearchDocumentRecord> | null = null;
  private updatedAt = new Date().toISOString();

  constructor(kbRoot = getKbRoot(), options?: { watchEnabled?: boolean }) {
    this.kbRoot = path.resolve(kbRoot);
    this.reviewStore = new ReviewStore(this.kbRoot);
    this.watchEnabled = options?.watchEnabled ?? true;
    this.rebuild();
    if (this.watchEnabled) {
      this.startWatcher();
      this.startQueueWatcher();
      this.startLearningWatcher();
    }
  }

  private walkLayerFiles(layerDir: string, layer: KbLayer): string[] {
    if (!fs.existsSync(layerDir)) return [];
    const results: string[] = [];
    const stack = [layerDir];
    while (stack.length > 0) {
      const current = stack.pop()!;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') && entry.name !== '.keep') {
          if (entry.isDirectory()) continue;
        }
        if (entry.name === 'node_modules') continue;
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile()) {
          const isMarkdown = entry.name.endsWith('.md');
          const isHtml = layer === 'sources' && /\.html?$/i.test(entry.name);
          if (isMarkdown || isHtml) {
            results.push(full);
          }
        }
      }
    }
    return results.sort();
  }

  rebuild(): void {
    const rawDocs: KbDocDetail[] = [];
    for (const layer of LAYERS) {
      const files = this.walkLayerFiles(path.join(/*turbopackIgnore: true*/ this.kbRoot, layer), layer);
      for (const filePath of files) {
        try {
          const stat = fs.statSync(filePath);
          const isHtml = /\.html?$/i.test(filePath);
          if (isHtml && stat.size > MAX_HTML_BYTES) {
            console.warn(
              `[kb] skip oversized HTML (${stat.size} bytes): ${toPosixPath(path.relative(this.kbRoot, filePath))}`
            );
            continue;
          }
          const content = fs.readFileSync(filePath, 'utf8');
          const parser = isHtml ? parseHtmlDoc : parseMarkdownDoc;
          rawDocs.push(parser(filePath, this.kbRoot, content, stat.mtimeMs));
        } catch {
          // Ignore transient partial file reads during atomic IDE saves
        }
      }
    }

    const docsMap = new Map<string, KbDocDetail>();
    const byBasename = new Map<string, string[]>();
    const byTitle = new Map<string, string>();
    for (const doc of rawDocs) {
      docsMap.set(doc.id, doc);
      const base = path.posix.basename(doc.id).toLowerCase();
      const arr = byBasename.get(base) ?? [];
      arr.push(doc.id);
      byBasename.set(base, arr);
      byTitle.set(doc.title.trim().toLowerCase(), doc.id);
    }

    const resolveWikiTarget = (wikiTarget: string): string | null => {
      const clean = wikiTarget.trim().replace(/\.md$/i, '');
      if (docsMap.has(clean)) return clean;
      const baseMatches = byBasename.get(clean.toLowerCase());
      if (baseMatches && baseMatches.length === 1) return baseMatches[0];
      const titleMatch = byTitle.get(clean.toLowerCase());
      return titleMatch ?? null;
    };

    const edgeCandidates = new Map<string, KbEdge>();
    const backlinksMap = new Map<string, Set<string>>();
    const outboundSets = new Map<string, Set<string>>();
    const broken: BrokenLink[] = [];

    for (const doc of rawDocs) {
      backlinksMap.set(doc.id, new Set());
      outboundSets.set(doc.id, new Set());
    }

    for (const doc of rawDocs) {
      for (const link of doc.rawLinks) {
        let targetId = link.resolvedId;
        if (!targetId && link.wikiTarget) {
          targetId = resolveWikiTarget(link.wikiTarget);
        }

        if (!targetId || !docsMap.has(targetId)) {
          broken.push({
            fromId: doc.id,
            fromTitle: doc.title,
            rawTarget: link.rawTarget,
            kind: link.kind,
          });
          continue;
        }

        link.resolvedId = targetId;
        if (targetId === doc.id) continue;

        outboundSets.get(doc.id)!.add(targetId);
        backlinksMap.get(targetId)!.add(doc.id);

        // Edge orientation keeps left-to-right knowledge flow:
        // sources/prereqs flow INTO the referencing document; related/mention flow OUT.
        const source = link.kind === 'source' || link.kind === 'prereq' ? targetId : doc.id;
        const target = link.kind === 'source' || link.kind === 'prereq' ? doc.id : targetId;
        const edgeId = `${source}|${target}|${link.kind}`;
        if (!edgeCandidates.has(edgeId)) {
          edgeCandidates.set(edgeId, { id: edgeId, source, target, kind: link.kind });
        }
      }
    }

    // Drop redundant 'mention' edges when a stronger semantic edge already connects the same pair
    const pairBestPriority = new Map<string, number>();
    for (const edge of edgeCandidates.values()) {
      const pairKey = [edge.source, edge.target].sort().join('<>');
      const prev = pairBestPriority.get(pairKey) ?? 0;
      const curr = EDGE_PRIORITY[edge.kind];
      if (curr > prev) pairBestPriority.set(pairKey, curr);
    }

    const finalEdges: KbEdge[] = [];
    for (const edge of edgeCandidates.values()) {
      const pairKey = [edge.source, edge.target].sort().join('<>');
      const best = pairBestPriority.get(pairKey) ?? 0;
      if (edge.kind === 'mention' && best > EDGE_PRIORITY.mention) {
        continue;
      }
      finalEdges.push(edge);
    }

    for (const doc of rawDocs) {
      const out = Array.from(outboundSets.get(doc.id) ?? []);
      const backs = backlinksMap.get(doc.id) ?? new Set();
      doc.outboundIds = out;
      doc.outboundCount = out.length;
      doc.backlinkCount = backs.size;
    }

    // 领域总宫殿摘要：只保留合法宫殿，docRef 解析到真实文档才算成功；
    // 缺失目标是断链，由上面的 rawLinks 流程统一进入健康台账。
    const palaceEntries: DocPalaceEntry[] = [];
    for (const doc of rawDocs) {
      if (doc.kind !== 'md') continue;
      const palaces = doc.palaceBlocks
        .filter((block) => block.palace !== null)
        .map((block) => {
          const palace = block.palace!;
          return {
            id: palace.id,
            title: palace.title,
            rooms: palace.rooms.map((room) => {
              const resolvedId = room.docRef
                ? resolveRelativeDocId(doc.relPath, room.docRef).resolvedId
                : null;
              return {
                id: room.id,
                docRef: room.docRef ?? null,
                docRefTargetId:
                  resolvedId && docsMap.has(resolvedId) ? resolvedId : null,
              };
            }),
          };
        });
      if (palaces.length === 0) continue;
      palaceEntries.push({
        docId: doc.id,
        relPath: doc.relPath,
        title: doc.title,
        domain: doc.domain,
        status: doc.status,
        palaces,
      });
    }
    this.palaces = palaceEntries;

    // Route members are derived only from theme maps under `wiki/_maps/`.
    // Other layers may contain the same H2 for human navigation, but they are
    // not order sources (spaces/ is a projection, sources/ is raw material).
    const routes: KbRoute[] = [];
    for (const doc of rawDocs) {
      if (
        doc.kind !== 'md' ||
        !doc.relPath.startsWith('wiki/_maps/') ||
        doc.routeLinks.length === 0
      ) {
        continue;
      }
      const members: KbRouteMember[] = doc.routeLinks.map((ref) => {
        const target = ref.resolvedId ? docsMap.get(ref.resolvedId) : undefined;
        if (target) {
          return {
            docId: target.id,
            title: target.title,
            rawTarget: ref.rawTarget,
            layer: target.layer,
            broken: false,
          };
        }
        return {
          docId: null,
          title: ref.label,
          rawTarget: ref.rawTarget,
          layer: null,
          broken: true,
        };
      });
      routes.push({
        id: doc.id,
        mapDocId: doc.id,
        title: doc.title,
        members,
      });
    }
    this.routes = routes.sort((a, b) => a.id.localeCompare(b.id));
    this.plans = parseStudyPlans(rawDocs, this.routes);

    const mini = new MiniSearch<SearchDocumentRecord>({
      fields: ['title', 'tagsText', 'headingsText', 'bodyText'],
      storeFields: ['id', 'title'],
      tokenize: tokenizeText,
      searchOptions: {
        boost: { title: 4, tagsText: 3, headingsText: 2, bodyText: 1 },
        prefix: true,
        combineWith: 'AND',
      },
    });

    mini.addAll(
      rawDocs.map((doc) => ({
        id: doc.id,
        title: doc.title,
        tagsText: doc.tags.join(' '),
        headingsText: doc.sections.map((s) => `${s.heading} ${s.anchors.join(' ')}`).join(' '),
        bodyText: stripMarkdownFormatting(doc.bodyMarkdown),
      }))
    );

    this.docsById = docsMap;
    this.edges = finalEdges;
    this.backlinksById = backlinksMap;
    this.brokenLinks = broken;
    this.searchIndex = mini;
    this.updatedAt = new Date().toISOString();
  }

  private startWatcher(): void {
    const watchTargets = LAYERS.map((layer) => path.join(/*turbopackIgnore: true*/ this.kbRoot, layer)).filter((dir) =>
      fs.existsSync(/*turbopackIgnore: true*/ dir)
    );
    if (watchTargets.length === 0) return;

    this.watcher = chokidar.watch(watchTargets, {
      ignoreInitial: true,
      ignored: /(^|[/\\])\../,
      awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 },
    });

    const handleChange = (changedPath: string) => {
      const rel = toPosixPath(path.relative(this.kbRoot, changedPath));
      const isMarkdown = changedPath.endsWith('.md');
      const isHtml = /\.html?$/i.test(changedPath) && rel.startsWith('sources/');
      if (!isMarkdown && !isHtml) return;
      if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
      this.rebuildTimer = setTimeout(() => {
        this.rebuild();
        const event: KbEventPayload = {
          type: 'kb-updated',
          file: rel,
          updatedAt: this.updatedAt,
        };
        for (const cb of this.subscribers) {
          try {
            cb(event);
          } catch {
            // Ignore closed subscribers
          }
        }
      }, 200);
    };

    this.watcher.on('add', handleChange);
    this.watcher.on('change', handleChange);
    this.watcher.on('unlink', handleChange);
  }

  /**
   * Watches only `.kb/revision-queue.json`. Queue writes are local state and
   * must push `queue-updated` without touching the four-layer Markdown index.
   */
  private startQueueWatcher(): void {
    const queueDir = path.join(/*turbopackIgnore: true*/ this.kbRoot, QUEUE_DIR_REL);
    try {
      fs.mkdirSync(queueDir, { recursive: true });
    } catch {
      return;
    }
    const queueFile = path.resolve(path.join(queueDir, path.basename(QUEUE_FILE_REL)));

    this.queueWatcher = chokidar.watch(queueDir, {
      ignoreInitial: true,
      depth: 0,
      awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 },
    });

    const handleChange = (changedPath: string) => {
      if (path.resolve(changedPath) !== queueFile) return;
      if (this.queueTimer) clearTimeout(this.queueTimer);
      this.queueTimer = setTimeout(() => {
        const event: QueueEventPayload = {
          type: 'queue-updated',
          file: QUEUE_FILE_REL,
          updatedAt: new Date().toISOString(),
        };
        for (const cb of this.queueSubscribers) {
          try {
            cb(event);
          } catch {
            // Ignore closed subscribers
          }
        }
      }, 50);
    };

    this.queueWatcher.on('add', handleChange);
    this.queueWatcher.on('change', handleChange);
    this.queueWatcher.on('unlink', handleChange);
    this.queueWatcher.on('error', () => {
      // A transient watcher error must not crash the App or the index.
    });
  }

  /**
   * Watches only `.kb/learning-state.json`; learning progress is a sidecar and
   * must push `learning-updated` without rebuilding the Markdown index.
   */
  private startLearningWatcher(): void {
    const dir = path.join(/*turbopackIgnore: true*/ this.kbRoot, '.kb');
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      return;
    }
    const learningFile = path.resolve(
      path.join(dir, path.basename(LEARNING_STATE_FILE_REL))
    );

    this.learningWatcher = chokidar.watch(dir, {
      ignoreInitial: true,
      depth: 0,
      awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 },
    });

    const handleChange = (changedPath: string) => {
      if (path.resolve(changedPath) !== learningFile) return;
      if (this.learningTimer) clearTimeout(this.learningTimer);
      this.learningTimer = setTimeout(() => {
        const event: LearningEventPayload = {
          type: 'learning-updated',
          file: LEARNING_STATE_FILE_REL,
          updatedAt: new Date().toISOString(),
        };
        for (const cb of this.learningSubscribers) {
          try {
            cb(event);
          } catch {
            // Ignore closed subscribers
          }
        }
      }, 50);
    };

    this.learningWatcher.on('add', handleChange);
    this.learningWatcher.on('change', handleChange);
    this.learningWatcher.on('unlink', handleChange);
    this.learningWatcher.on('error', () => {
      // A transient watcher error must not crash the App or the index.
    });
  }

  subscribe(cb: Subscriber): () => void {
    this.subscribers.add(cb);
    return () => {
      this.subscribers.delete(cb);
    };
  }

  subscribeQueue(cb: QueueSubscriber): () => void {
    this.queueSubscribers.add(cb);
    return () => {
      this.queueSubscribers.delete(cb);
    };
  }

  subscribeLearning(cb: LearningSubscriber): () => void {
    this.learningSubscribers.add(cb);
    return () => {
      this.learningSubscribers.delete(cb);
    };
  }

  close(): void {
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    if (this.queueTimer) clearTimeout(this.queueTimer);
    if (this.learningTimer) clearTimeout(this.learningTimer);
    if (this.watcher) {
      void this.watcher.close();
      this.watcher = null;
    }
    if (this.queueWatcher) {
      void this.queueWatcher.close();
      this.queueWatcher = null;
    }
    if (this.learningWatcher) {
      void this.learningWatcher.close();
      this.learningWatcher = null;
    }
  }

  private toSummary(doc: KbDocDetail, state: ReviewStateFile): KbDocSummary {
    const override = doc.kind === 'md' ? state.docs[doc.id]?.statusOverride : undefined;
    return {
      id: doc.id,
      relPath: doc.relPath,
      fileUri: doc.fileUri,
      title: doc.title,
      kind: doc.kind,
      layer: doc.layer,
      domain: doc.domain,
      status: override ?? doc.status,
      tags: doc.tags,
      excerpt: doc.excerpt,
      mtimeMs: doc.mtimeMs,
      mtimeIso: doc.mtimeIso,
      wordCount: doc.wordCount,
      sectionCount: doc.sectionCount,
      mermaidCount: doc.mermaidCount,
      oralSegmentCount: doc.oralSegmentCount,
      outboundCount: doc.outboundCount,
      backlinkCount: doc.backlinkCount,
      outboundIds: doc.outboundIds,
    };
  }

  getCorpus(): KbCorpusResponse {
    const reviewState = this.reviewStore.loadState();
    const learningState = learningCore.loadLearningStateFile(this.kbRoot).state;
    const disabledReviewDocIds = reviewDisabledDocIds(learningState);
    const docs = Array.from(this.docsById.values())
      .map((d) => this.toSummary(d, reviewState))
      .sort((a, b) => a.id.localeCompare(b.id));

    const docsMap = new Map(docs.map((d) => [d.id, d]));
    const knowledgeDocs = docs.filter((d) => d.kind === 'md');
    const knowledgeDocIds = new Set(knowledgeDocs.map((d) => d.id));

    // Build domain coverage matrix (Markdown knowledge docs only).
    const domainGroups = new Map<string, DomainCoverageRow>();
    for (const doc of knowledgeDocs) {
      let row = domainGroups.get(doc.domain);
      if (!row) {
        row = {
          domain: doc.domain,
          sources: [],
          wiki: [],
          self: [],
          spaces: [],
          total: 0,
          strongCount: 0,
          partialCount: 0,
          gapCount: 0,
          untestedCount: 0,
        };
        domainGroups.set(doc.domain, row);
      }
      row[doc.layer].push(doc);
      row.total++;
      const mastery: MasteryLevel = reviewState.docs[doc.id]?.mastery ?? 'untested';
      if (mastery === 'strong') row.strongCount++;
      else if (mastery === 'partial') row.partialCount++;
      else if (mastery === 'gap') row.gapCount++;
      else row.untestedCount++;
    }

    const domainCoverage = Array.from(domainGroups.values()).sort((a, b) => b.total - a.total);

    // Health checks (Markdown only: HTML raw materials are read-only references).
    const connectedById = new Map<string, Set<string>>();
    for (const d of knowledgeDocs) connectedById.set(d.id, new Set());
    for (const e of this.edges) {
      if (!knowledgeDocIds.has(e.source) || !knowledgeDocIds.has(e.target)) continue;
      connectedById.get(e.source)?.add(e.target);
      connectedById.get(e.target)?.add(e.source);
    }

    const undigestedSources = knowledgeDocs.filter(
      (d) => d.layer === 'sources' && (d.status === 'inbox' || d.status === 'digesting')
    );

    const wikiMissingSelf = knowledgeDocs.filter((d) => {
      if (d.layer !== 'wiki' || d.relPath.startsWith('wiki/_maps/')) return false;
      const neighbors = connectedById.get(d.id);
      if (!neighbors) return true;
      return !Array.from(neighbors).some((nid) => docsMap.get(nid)?.layer === 'self');
    });

    const orphanDocs = knowledgeDocs.filter((d) => (connectedById.get(d.id)?.size ?? 0) === 0);
    const staleDocs = knowledgeDocs.filter((d) => d.status === 'stale');

    const recentIds = [...docs]
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, 6)
      .map((d) => d.id);

    const coreDocs = Array.from(this.docsById.values()).filter(
      (doc) => doc.kind === 'md'
    );
    const weakSpots = buildWeakSpotSummary(coreDocs, reviewState.docs);
    const activeWeakSpotDocIds = new Set(
      weakSpots.spots.map((spot) => spot.docId)
    );

    const dueIds = this.reviewStore.getDueDocIds(
      knowledgeDocs.map((d) => d.id),
      reviewState,
      new Date(),
      { activeWeakSpotDocIds, reviewDisabledDocIds: disabledReviewDocIds }
    );

    return {
      kbRoot: this.kbRoot,
      updatedAt: this.updatedAt,
      docs,
      graphDocs: knowledgeDocs,
      edges: this.edges,
      brokenLinks: this.brokenLinks,
      domainCoverage,
      health: {
        undigestedSources,
        wikiMissingSelf,
        orphanDocs,
        staleDocs,
        brokenLinks: this.brokenLinks,
      },
      reviewState,
      dueIds,
      recentIds,
      routes: this.routes,
      weakSpots,
      palaces: this.palaces,
      plans: this.plans,
      learningState,
    };
  }

  getPlans(): StudyPlan[] {
    return this.plans;
  }

  getDocContext(docId: string): {
    doc: KbDocDetail;
    neighbors: {
      sources: KbDocSummary[];
      prereqs: KbDocSummary[];
      related: KbDocSummary[];
      backlinks: KbDocSummary[];
    };
    subgraphNodes: KbDocSummary[];
    subgraphEdges: KbEdge[];
    brokenLinks: BrokenLink[];
    reviewRecord: ReviewStateFile['docs'][string] | null;
  } | null {
    const rawDoc = this.docsById.get(docId);
    if (!rawDoc) return null;

    const reviewState = this.reviewStore.loadState();
    const isHtml = rawDoc.kind === 'html';
    const statusOverride = isHtml ? undefined : reviewState.docs[docId]?.statusOverride;
    const doc: KbDocDetail = statusOverride ? { ...rawDoc, status: statusOverride } : rawDoc;

    const sourcesSet = new Set<string>();
    const prereqsSet = new Set<string>();
    const relatedSet = new Set<string>();

    for (const link of rawDoc.rawLinks) {
      if (!link.resolvedId || !this.docsById.has(link.resolvedId) || link.resolvedId === docId) {
        continue;
      }
      if (link.kind === 'source') sourcesSet.add(link.resolvedId);
      else if (link.kind === 'prereq') prereqsSet.add(link.resolvedId);
      else relatedSet.add(link.resolvedId);
    }

    const backlinkIds = Array.from(this.backlinksById.get(docId) ?? []);
    const toSummaries = (ids: Iterable<string>) =>
      Array.from(ids)
        .map((id) => this.docsById.get(id))
        .filter((d): d is KbDocDetail => Boolean(d))
        .map((d) => this.toSummary(d, reviewState));

    const neighborhoodIds = new Set<string>([docId, ...sourcesSet, ...prereqsSet, ...relatedSet, ...backlinkIds]);
    const subgraphNodes = toSummaries(neighborhoodIds);
    const subgraphEdges = this.edges.filter(
      (e) => neighborhoodIds.has(e.source) && neighborhoodIds.has(e.target)
    );

    const docBroken = this.brokenLinks.filter((b) => b.fromId === docId);

    return {
      doc,
      neighbors: {
        sources: toSummaries(sourcesSet),
        prereqs: toSummaries(prereqsSet),
        related: toSummaries(relatedSet),
        backlinks: toSummaries(backlinkIds),
      },
      subgraphNodes,
      subgraphEdges,
      brokenLinks: docBroken,
      reviewRecord: isHtml ? null : (reviewState.docs[docId] ?? null),
    };
  }

  search(query: string, filters?: { layer?: KbLayer; domain?: string }): SearchHit[] {
    const trimmed = query.trim();
    const reviewState = this.reviewStore.loadState();

    if (!trimmed) {
      return Array.from(this.docsById.values())
        .filter((d) => (!filters?.layer || d.layer === filters.layer) && (!filters?.domain || d.domain === filters.domain))
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, 20)
        .map((d) => ({
          id: d.id,
          title: d.title,
          kind: d.kind,
          layer: d.layer,
          domain: d.domain,
          status:
            d.kind === 'md'
              ? reviewState.docs[d.id]?.statusOverride ?? d.status
              : d.status,
          tags: d.tags,
          score: 1,
          snippet: d.excerpt,
        }));
    }

    if (!this.searchIndex) return [];
    let results = this.searchIndex.search(trimmed);
    if (results.length === 0) {
      results = this.searchIndex.search(trimmed, { combineWith: 'OR' });
    }

    const hits: SearchHit[] = [];
    for (const res of results) {
      const doc = this.docsById.get(String(res.id));
      if (!doc) continue;
      if (filters?.layer && doc.layer !== filters.layer) continue;
      if (filters?.domain && doc.domain !== filters.domain) continue;

      const plain = stripMarkdownFormatting(doc.bodyMarkdown);
      const idx = plain.toLowerCase().indexOf(trimmed.toLowerCase());
      let snippet = doc.excerpt;
      if (idx >= 0) {
        const start = Math.max(0, idx - 45);
        const end = Math.min(plain.length, idx + trimmed.length + 115);
        snippet = (start > 0 ? '…' : '') + plain.slice(start, end) + (end < plain.length ? '…' : '');
      }

      hits.push({
        id: doc.id,
        title: doc.title,
        kind: doc.kind,
        layer: doc.layer,
        domain: doc.domain,
        status:
          doc.kind === 'md'
            ? reviewState.docs[doc.id]?.statusOverride ?? doc.status
            : doc.status,
        tags: doc.tags,
        score: res.score,
        snippet,
      });
      if (hits.length >= 25) break;
    }

    return hits;
  }
}

declare global {
  var __secondBrainIndexManager: KbIndexManager | undefined;
}

export function getIndexManager(): KbIndexManager {
  if (!globalThis.__secondBrainIndexManager) {
    globalThis.__secondBrainIndexManager = new KbIndexManager();
  }
  return globalThis.__secondBrainIndexManager;
}
