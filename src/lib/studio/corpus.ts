import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { getIndexManager, getKbRoot } from '@/lib/kb/index-manager';
import {
  parseMarkdownDoc,
  resolveRelativeDocId,
  stripMarkdownFormatting,
  toPosixPath,
} from '@/lib/kb/parser';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import type { KbCorpusResponse, KbDocSummary, KbEdge, KbLayer, ReviewStateFile } from '@/lib/kb/types';
import { auditStudioPacket } from './provenance-checker';
import {
  findMatchingProjectPolicy,
  inspectMarkdownStructure,
  loadRedactionConfig,
  REDACTION_LOCAL_CONFIG_REL_PATH,
} from './redaction-engine';
import type {
  OpportunityRadarData,
  OpportunityRadarDomainRow,
  OpportunityRadarPendingVideoItem,
  OpportunityRadarQueueItem,
  OpportunityStatus,
  RedactionProfile,
  StudioAuditResponse,
  StudioBasedOnEdge,
  StudioCorpusPayload,
  StudioExternalUrls,
  StudioKbDocRef,
  StudioPacketFileInfo,
  StudioPacketSummary,
  StudioStage,
  StudioStateFile,
  StudioTrack,
} from './types';
import { StudioStore } from './store';
import { parsePacketStoryboard, sha256Hex } from './storyboard-parser';
import { extractH1Title, isPlainObject } from './utils';
import {
  isValidWorkspaceSubpath,
  loadWorkspaceConfig,
  probeWorkspaceStatusWithConfig,
} from './workspace-bridge';

export { isValidWorkspaceSubpath };

const CORE_LAYERS: readonly KbLayer[] = ['sources', 'wiki', 'self', 'spaces'];
const VALID_STAGES = new Set<StudioStage>([
  'idea',
  'brief',
  'article',
  'video-scripting',
  'animating',
  'published',
  'retrospect',
]);
const VALID_PROFILES = new Set<RedactionProfile>(['strict', 'generalized', 'public']);
const VALID_TRACKS = new Set<StudioTrack>(['video', 'demo']);

export interface KbCorpusReader {
  readonly kbRoot: string;
  getCorpus(): Pick<KbCorpusResponse, 'docs' | 'edges'>;
  getDocContext?(docId: string): { doc: { bodyMarkdown: string } } | null;
  rebuild?(): void;
  subscribe?(cb: () => void): () => void;
}

export interface StudioCorpusManagerOptions {
  kbManager?: KbCorpusReader;
  store?: StudioStore;
  getRecordedAssetHashes?: (slug: string) => Record<string, string> | undefined;
  /**
   * Optional review-status overrides (docId -> status). When provided, they are
   * used instead of reading `.kb/review-state.json`; tests pass `{}` to assert
   * against Markdown frontmatter alone. Omitted keeps the production behavior.
   * Ignored when `kbManager` is supplied: the injected reader's corpus already
   * carries its own statuses.
   */
  reviewOverrides?: Record<string, KbDocSummary['status']>;
}

function emptyFileInfo(relPath: string): StudioPacketFileInfo {
  return {
    exists: false,
    relPath,
    title: '',
    mtimeMs: 0,
    mtimeIso: '',
    wordCount: 0,
    headings: [],
    codeBlockCount: 0,
    mermaidCount: 0,
    hasSubstantiveContent: false,
    frontmatter: {},
  };
}

function parseStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((s) => s.trim());
}

function parsePacketMarkdownFileWithRaw(
  kbRoot: string,
  relPath: string
): { info: StudioPacketFileInfo; raw: string } {
  const safeAbs = resolveSafeKbFile(kbRoot, relPath);
  if (!safeAbs) {
    return { info: emptyFileInfo(relPath), raw: '' };
  }
  let raw = '';
  let stat: fs.Stats;
  try {
    stat = fs.statSync(safeAbs);
    if (!stat.isFile()) return { info: emptyFileInfo(relPath), raw: '' };
    raw = fs.readFileSync(safeAbs, 'utf8');
  } catch {
    return { info: emptyFileInfo(relPath), raw: '' };
  }

  let data: Record<string, unknown> = {};
  let body = raw.replace(/\r\n/g, '\n');
  try {
    const parsed = matter(body);
    data = (parsed.data ?? {}) as Record<string, unknown>;
    body = parsed.content.replace(/^\n+/, '');
  } catch {
    // Graceful fallback for malformed frontmatter
  }

  const { headings, codeBlockCount, mermaidCount } = inspectMarkdownStructure(body);
  const plain = stripMarkdownFormatting(body);
  const wordCount = plain.replace(/\s+/g, '').length;
  const title =
    (typeof data.title === 'string' && data.title.trim()) ||
    extractH1Title(body) ||
    path.posix.basename(relPath, '.md');

  const hasSubstantiveContent =
    wordCount >= 20 || headings.length > 0 || codeBlockCount > 0 || mermaidCount > 0;

  return {
    raw,
    info: {
      exists: true,
      relPath,
      title,
      mtimeMs: stat.mtimeMs,
      mtimeIso: new Date(stat.mtimeMs).toISOString(),
      wordCount,
      headings,
      codeBlockCount,
      mermaidCount,
      hasSubstantiveContent,
      frontmatter: data,
    },
  };
}

function parsePacketMarkdownFile(kbRoot: string, relPath: string): StudioPacketFileInfo {
  return parsePacketMarkdownFileWithRaw(kbRoot, relPath).info;
}

function readReviewOverridesReadOnly(kbRoot: string): Record<string, KbDocSummary['status']> {
  const reviewPath = path.join(/*turbopackIgnore: true*/ kbRoot, '.kb', 'review-state.json');
  if (!fs.existsSync(reviewPath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(reviewPath, 'utf8')) as Partial<ReviewStateFile>;
    const out: Record<string, KbDocSummary['status']> = {};
    for (const [docId, rec] of Object.entries(parsed.docs ?? {})) {
      if (rec?.statusOverride) {
        out[docId] = rec.statusOverride;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function walkLayerMarkdownFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        results.push(full);
      }
    }
  }
  return results.sort();
}

function scanFourLayersReadOnly(
  kbRoot: string,
  reviewOverrides?: Record<string, KbDocSummary['status']>
): { docs: StudioKbDocRef[]; edges: KbEdge[] } {
  const overrides = reviewOverrides ?? readReviewOverridesReadOnly(kbRoot);
  const parsedDocs = [];
  for (const layer of CORE_LAYERS) {
    const files = walkLayerMarkdownFiles(path.join(/*turbopackIgnore: true*/ kbRoot, layer));
    for (const absPath of files) {
      try {
        const stat = fs.statSync(absPath);
        const content = fs.readFileSync(absPath, 'utf8');
        parsedDocs.push(parseMarkdownDoc(absPath, kbRoot, content, stat.mtimeMs));
      } catch {
        // ignore transient read errors
      }
    }
  }

  const docsMap = new Map(parsedDocs.map((d) => [d.id, d]));
  const outboundSets = new Map<string, Set<string>>();
  const backlinkSets = new Map<string, Set<string>>();
  const edges: KbEdge[] = [];
  const edgeSeen = new Set<string>();

  for (const doc of parsedDocs) {
    outboundSets.set(doc.id, new Set());
    backlinkSets.set(doc.id, new Set());
  }

  for (const doc of parsedDocs) {
    for (const link of doc.rawLinks) {
      const targetId = link.resolvedId;
      if (!targetId || !docsMap.has(targetId) || targetId === doc.id) continue;
      outboundSets.get(doc.id)!.add(targetId);
      backlinkSets.get(targetId)!.add(doc.id);
      const source = link.kind === 'source' || link.kind === 'prereq' ? targetId : doc.id;
      const target = link.kind === 'source' || link.kind === 'prereq' ? doc.id : targetId;
      const edgeId = `${source}|${target}|${link.kind}`;
      if (!edgeSeen.has(edgeId)) {
        edgeSeen.add(edgeId);
        edges.push({ id: edgeId, source, target, kind: link.kind });
      }
    }
  }

  const docs: StudioKbDocRef[] = parsedDocs
    .map((doc) => ({
      id: doc.id,
      relPath: doc.relPath,
      title: doc.title,
      layer: doc.layer,
      domain: doc.domain,
      status: overrides[doc.id] ?? doc.status,
      tags: doc.tags,
      excerpt: doc.excerpt,
      wordCount: doc.wordCount,
      sectionCount: doc.sectionCount,
      mermaidCount: doc.mermaidCount,
      codeBlockCount: inspectMarkdownStructure(doc.bodyMarkdown).codeBlockCount,
      outboundIds: Array.from(outboundSets.get(doc.id) ?? []),
      backlinkCount: backlinkSets.get(doc.id)?.size ?? 0,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return { docs, edges };
}

function toStudioKbDocRef(doc: KbDocSummary, codeBlockCount = 0): StudioKbDocRef {
  return {
    id: doc.id,
    relPath: doc.relPath,
    title: doc.title,
    layer: doc.layer,
    domain: doc.domain,
    status: doc.status,
    tags: doc.tags,
    excerpt: doc.excerpt,
    wordCount: doc.wordCount,
    sectionCount: doc.sectionCount,
    mermaidCount: doc.mermaidCount,
    codeBlockCount,
    outboundIds: doc.outboundIds,
    backlinkCount: doc.backlinkCount,
  };
}

function isSelfProjectDoc(doc: StudioKbDocRef): boolean {
  return (
    doc.layer === 'self' &&
    doc.relPath.startsWith('self/projects/') &&
    doc.id !== 'self/projects/index'
  );
}

function isEvergreenWikiDoc(doc: StudioKbDocRef): boolean {
  return (
    doc.layer === 'wiki' &&
    doc.status === 'evergreen' &&
    !doc.relPath.startsWith('wiki/_maps/')
  );
}

function buildOpportunityRadar(
  kbDocs: StudioKbDocRef[],
  edges: KbEdge[],
  packets: StudioPacketSummary[]
): OpportunityRadarData {
  const docsById = new Map(kbDocs.map((d) => [d.id, d]));

  // Map each KB docId to packets referencing it via basedOnDocIds
  const packetsByDocId = new Map<string, StudioPacketSummary[]>();
  for (const pkt of packets) {
    for (const docId of pkt.basedOnDocIds) {
      const list = packetsByDocId.get(docId) ?? [];
      list.push(pkt);
      packetsByDocId.set(docId, list);
    }
  }

  // Group KB docs by domain
  const byDomain = new Map<string, StudioKbDocRef[]>();
  for (const doc of kbDocs) {
    const arr = byDomain.get(doc.domain) ?? [];
    arr.push(doc);
    byDomain.set(doc.domain, arr);
  }

  const domainMatrix: OpportunityRadarDomainRow[] = [];
  for (const [domain, docs] of byDomain.entries()) {
    const evergreenWikiDocs = docs.filter(isEvergreenWikiDoc);
    const totalWikiCount = docs.filter(
      (d) => d.layer === 'wiki' && !d.relPath.startsWith('wiki/_maps/')
    ).length;
    const selfProjectDocs = docs.filter(isSelfProjectDoc);
    const selfDocsCount = docs.filter((d) => d.layer === 'self').length;
    const sourcesCount = docs.filter((d) => d.layer === 'sources').length;
    const spacesCount = docs.filter((d) => d.layer === 'spaces').length;

    const linkedPacketMap = new Map<string, StudioPacketSummary>();
    for (const doc of docs) {
      for (const pkt of packetsByDocId.get(doc.id) ?? []) {
        linkedPacketMap.set(pkt.slug, pkt);
      }
    }
    const linkedPackets = Array.from(linkedPacketMap.values()).map((pkt) => ({
      slug: pkt.slug,
      title: pkt.title,
      stage: pkt.stage,
    }));

    const publishedPacketCount = linkedPackets.filter(
      (p) => p.stage === 'published' || p.stage === 'retrospect'
    ).length;
    const activePacketCount = linkedPackets.length - publishedPacketCount;

    let opportunityStatus: OpportunityStatus = 'accumulating';
    if (selfProjectDocs.length > 0 && linkedPackets.length === 0) {
      opportunityStatus = 'unshipped-moat';
    } else if (activePacketCount > 0) {
      opportunityStatus = 'in-production';
    } else if (publishedPacketCount > 0) {
      opportunityStatus = 'shipped';
    } else if (evergreenWikiDocs.length > 0) {
      opportunityStatus = 'theory-ready';
    }

    const suggestedDocIds = Array.from(
      new Set([
        ...selfProjectDocs.map((d) => d.id),
        ...evergreenWikiDocs.map((d) => d.id),
      ])
    );

    domainMatrix.push({
      domain,
      evergreenWikiCount: evergreenWikiDocs.length,
      totalWikiCount,
      evergreenWikiDocs,
      selfProjectsCount: selfProjectDocs.length,
      selfProjectDocs,
      selfDocsCount,
      sourcesCount,
      spacesCount,
      linkedPackets,
      publishedPacketCount,
      activePacketCount,
      opportunityStatus,
      suggestedDocIds,
    });
  }

  domainMatrix.sort((a, b) => {
    const scoreA = a.selfProjectsCount * 10 + a.evergreenWikiCount * 2 + a.sourcesCount;
    const scoreB = b.selfProjectsCount * 10 + b.evergreenWikiCount * 2 + b.sourcesCount;
    return scoreB - scoreA || a.domain.localeCompare(b.domain);
  });

  // Build adjacency for finding connected evergreen wiki docs for each self project
  const neighborIdsByDoc = new Map<string, Set<string>>();
  for (const doc of kbDocs) neighborIdsByDoc.set(doc.id, new Set(doc.outboundIds));
  for (const edge of edges) {
    neighborIdsByDoc.get(edge.source)?.add(edge.target);
    neighborIdsByDoc.get(edge.target)?.add(edge.source);
  }

  const referencedDocIds = new Set(packets.flatMap((p) => p.basedOnDocIds));
  const domainRowMap = new Map(domainMatrix.map((row) => [row.domain, row]));

  // Queue 1: self/projects/ not yet referenced by any studio packet's based_on
  const unshippedMoatQueue: OpportunityRadarQueueItem[] = kbDocs
    .filter((doc) => isSelfProjectDoc(doc) && !referencedDocIds.has(doc.id))
    .map((doc) => {
      const directWikiIds = Array.from(neighborIdsByDoc.get(doc.id) ?? []).filter((nid) => {
        const candidate = docsById.get(nid);
        return candidate ? isEvergreenWikiDoc(candidate) : false;
      });
      const domainRow = domainRowMap.get(doc.domain);
      const domainWikiIds = (domainRow?.evergreenWikiDocs ?? []).map((d) => d.id);
      const relatedEvergreenWikiIds = Array.from(
        new Set([...directWikiIds, ...domainWikiIds])
      ).slice(0, 6);
      const domainEvergreenWikiCount = domainRow?.evergreenWikiCount ?? 0;

      const reason =
        relatedEvergreenWikiIds.length > 0
          ? `已有个人实战壁垒与 ${relatedEvergreenWikiIds.length} 篇关联常青 Wiki，尚未关联任何 Studio 制作包`
          : '已有个人实战项目沉淀，尚未关联任何 Studio 制作包';

      return {
        docId: doc.id,
        title: doc.title,
        domain: doc.domain,
        relPath: doc.relPath,
        mermaidCount: doc.mermaidCount,
        wordCount: doc.wordCount,
        domainEvergreenWikiCount,
        relatedEvergreenWikiIds,
        preselectedDocIds: [doc.id, ...relatedEvergreenWikiIds],
        reason,
      };
    })
    .sort((a, b) => {
      const aHasWiki = a.relatedEvergreenWikiIds.length > 0 ? 1 : 0;
      const bHasWiki = b.relatedEvergreenWikiIds.length > 0 ? 1 : 0;
      return (
        bHasWiki - aHasWiki ||
        b.domainEvergreenWikiCount - a.domainEvergreenWikiCount ||
        b.mermaidCount - a.mermaidCount ||
        b.wordCount - a.wordCount ||
        a.docId.localeCompare(b.docId)
      );
    });

  // Queue 2: studio packets with article content pending video script / stage progression
  const articlePendingVideoQueue: OpportunityRadarPendingVideoItem[] = packets
    .filter((pkt) => {
      const hasArticle = pkt.files.article.hasSubstantiveContent || pkt.stage === 'article';
      if (!hasArticle) return false;
      if (pkt.stage === 'published' || pkt.stage === 'retrospect') return false;

      const hasCompletedScript =
        pkt.files.videoScript.exists &&
        pkt.files.videoScript.hasSubstantiveContent &&
        pkt.sceneCount > 0;
      const isPreVideoStage =
        pkt.stage === 'idea' || pkt.stage === 'brief' || pkt.stage === 'article';

      return !hasCompletedScript || isPreVideoStage;
    })
    .map((pkt) => {
      let reason = '已有技术长文母稿，尚未创建 02-video-script.md';
      if (pkt.files.videoScript.exists && pkt.sceneCount === 0) {
        reason = '已有技术长文，02-video-script.md 尚无 studio:scene 分镜节点';
      } else if (pkt.files.videoScript.exists) {
        reason = `长文与分镜草稿已就绪，当前阶段为 ${pkt.stage}，待推进至 video-scripting / animating`;
      }

      return {
        slug: pkt.slug,
        title: pkt.title,
        stage: pkt.stage,
        redactionProfile: pkt.redactionProfile,
        hasArticle: pkt.files.article.exists,
        hasVideoScript: pkt.files.videoScript.exists,
        articleWordCount: pkt.files.article.wordCount,
        articleMermaidCount: pkt.files.article.mermaidCount,
        articleCodeBlockCount: pkt.files.article.codeBlockCount,
        sceneCount: pkt.sceneCount,
        basedOnDocIds: pkt.basedOnDocIds,
        reason,
      };
    })
    .sort((a, b) => Number(a.hasVideoScript) - Number(b.hasVideoScript) || a.slug.localeCompare(b.slug));

  const publishedPackets = packets.filter(
    (p) => p.stage === 'published' || p.stage === 'retrospect'
  ).length;

  return {
    domainMatrix,
    unshippedMoatQueue,
    articlePendingVideoQueue,
    summary: {
      totalPackets: packets.length,
      publishedPackets,
      activePackets: packets.length - publishedPackets,
      unshippedMoatCount: unshippedMoatQueue.length,
      articlePendingVideoCount: articlePendingVideoQueue.length,
      totalDomains: domainMatrix.length,
    },
  };
}

export class StudioCorpusManager {
  readonly kbRoot: string;
  readonly store: StudioStore;
  private kbManager: KbCorpusReader | null;
  private getRecordedAssetHashes?: (slug: string) => Record<string, string> | undefined;
  private reviewOverrides?: Record<string, KbDocSummary['status']>;
  private cached: StudioCorpusPayload | null = null;
  private snapshot = new Map<string, string>();
  private storyboardBaselines = new Map<
    string,
    { videoScriptHash: string; assetHashes: Record<string, string> }
  >();

  constructor(
    kbRootOrOptions?: string | (StudioCorpusManagerOptions & { kbRoot?: string }),
    options?: StudioCorpusManagerOptions
  ) {
    if (typeof kbRootOrOptions === 'string') {
      this.kbRoot = path.resolve(kbRootOrOptions);
      this.kbManager = options?.kbManager ?? null;
      this.store = options?.store ?? new StudioStore(this.kbRoot);
      this.getRecordedAssetHashes = options?.getRecordedAssetHashes;
      this.reviewOverrides = options?.reviewOverrides;
    } else {
      this.kbRoot = path.resolve(kbRootOrOptions?.kbRoot ?? getKbRoot());
      this.kbManager = kbRootOrOptions?.kbManager ?? null;
      this.store = kbRootOrOptions?.store ?? new StudioStore(this.kbRoot);
      this.getRecordedAssetHashes = kbRootOrOptions?.getRecordedAssetHashes;
      this.reviewOverrides = kbRootOrOptions?.reviewOverrides;
    }
  }

  private scanMarkdownSnapshot(): Map<string, string> {
    const out = new Map<string, string>();
    const walk = (dir: string, relPrefix: string) => {
      if (!fs.existsSync(dir)) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.join(dir, entry.name);
        const relPath = `${relPrefix}/${entry.name}`;
        if (entry.isDirectory()) {
          walk(fullPath, relPath);
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          try {
            const st = fs.statSync(fullPath);
            out.set(relPath, `${st.mtimeMs}:${st.size}`);
          } catch {
            // file may be mid-rename during atomic save
          }
        }
      }
    };

    walk(path.join(/*turbopackIgnore: true*/ this.kbRoot, 'studio'), 'studio');
    for (const layer of CORE_LAYERS) {
      walk(path.join(/*turbopackIgnore: true*/ this.kbRoot, layer), layer);
    }
    out.set('.kb/studio-state.json', this.store.getStateSignature());

    const redactionCfgAbs = path.join(
      /*turbopackIgnore: true*/ this.kbRoot,
      REDACTION_LOCAL_CONFIG_REL_PATH
    );
    if (fs.existsSync(redactionCfgAbs)) {
      try {
        const st = fs.statSync(redactionCfgAbs);
        out.set(REDACTION_LOCAL_CONFIG_REL_PATH, `${st.mtimeMs}:${st.size}`);
      } catch {
        out.set(REDACTION_LOCAL_CONFIG_REL_PATH, 'missing');
      }
    } else {
      out.set(REDACTION_LOCAL_CONFIG_REL_PATH, 'missing');
    }

    return out;
  }

  invalidateCache(): void {
    this.cached = null;
    this.snapshot.clear();
  }

  syncIfChanged(): { changed: boolean; changedFiles: string[]; generatedAt: string } {
    const next = this.scanMarkdownSnapshot();
    const changedFiles: string[] = [];

    for (const [relPath, sig] of next) {
      if (this.snapshot.get(relPath) !== sig) {
        changedFiles.push(relPath);
      }
    }
    for (const relPath of this.snapshot.keys()) {
      if (!next.has(relPath)) {
        changedFiles.push(relPath);
      }
    }

    if (this.cached === null || changedFiles.length > 0) {
      const coreChanged = changedFiles.some(
        (f) => !f.startsWith('studio/') && !f.startsWith('.kb/')
      );
      if (coreChanged && this.kbManager?.rebuild) {
        this.kbManager.rebuild();
      }
      const rebuilt = this.rebuild(next);
      return { changed: true, changedFiles, generatedAt: rebuilt.generatedAt };
    }

    return { changed: false, changedFiles: [], generatedAt: this.cached.generatedAt };
  }

  private parseStudioPackets(kbDocsMap: Map<string, StudioKbDocRef>): StudioPacketSummary[] {
    const studioDir = path.join(/*turbopackIgnore: true*/ this.kbRoot, 'studio');
    if (!fs.existsSync(studioDir)) return [];

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(studioDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const packets: StudioPacketSummary[] = [];
    const activeSlugs = new Set<string>();

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.startsWith('_') || entry.name === 'node_modules') {
        continue;
      }
      if (entry.isSymbolicLink() || !entry.isDirectory()) continue;

      const slug = entry.name;
      const dirRelPath = toPosixPath(path.posix.join('studio', slug));

      const briefRel = `${dirRelPath}/00-brief.md`;
      const articleRel = `${dirRelPath}/01-article.md`;
      const scriptRel = `${dirRelPath}/02-video-script.md`;
      const derivativesRel = `${dirRelPath}/03-derivatives.md`;

      const brief = parsePacketMarkdownFile(this.kbRoot, briefRel);
      const { info: article, raw: articleRaw } = parsePacketMarkdownFileWithRaw(
        this.kbRoot,
        articleRel
      );
      const { info: videoScript, raw: videoScriptRaw } = parsePacketMarkdownFileWithRaw(
        this.kbRoot,
        scriptRel
      );
      const derivatives = parsePacketMarkdownFile(this.kbRoot, derivativesRel);

      // Skip directories containing none of the standard packet files
      if (!brief.exists && !article.exists && !videoScript.exists && !derivatives.exists) {
        continue;
      }
      activeSlugs.add(slug);

      const fm = brief.frontmatter;
      const briefSlug =
        typeof fm.slug === 'string' && fm.slug.trim() ? fm.slug.trim() : slug;

      let stage: StudioStage = 'idea';
      if (typeof fm.stage === 'string' && VALID_STAGES.has(fm.stage.trim() as StudioStage)) {
        stage = fm.stage.trim() as StudioStage;
      } else if (videoScript.exists) {
        stage = 'video-scripting';
      } else if (article.hasSubstantiveContent) {
        stage = 'article';
      } else if (brief.exists) {
        stage = 'brief';
      }

      const redactionProfile: RedactionProfile =
        typeof fm.redaction_profile === 'string' &&
        VALID_PROFILES.has(fm.redaction_profile.trim() as RedactionProfile)
          ? (fm.redaction_profile.trim() as RedactionProfile)
          : 'strict';

      // Resolve based_on relative paths from 00-brief.md (fallback to 01-article.md if brief absent)
      const basedOnSourceRel = brief.exists ? briefRel : articleRel;
      const basedOnRaw = brief.exists
        ? parseStringArray(fm.based_on)
        : parseStringArray(article.frontmatter.based_on);

      const basedOn: StudioBasedOnEdge[] = [];
      const basedOnDocIds: string[] = [];
      const brokenBasedOn: string[] = [];
      const seenDocIds = new Set<string>();

      for (const rawTarget of basedOnRaw) {
        const { resolvedId, shouldTrack } = resolveRelativeDocId(basedOnSourceRel, rawTarget);
        const existsInKb = Boolean(resolvedId && kbDocsMap.has(resolvedId));
        if (resolvedId && resolvedId.startsWith(`${dirRelPath}/`)) {
          // Intra-packet pointer (e.g. ./00-brief.md in fallback) is not a KB dependency
          continue;
        }
        basedOn.push({
          rawTarget,
          resolvedDocId: resolvedId,
          existsInKb,
        });
        if (existsInKb && resolvedId) {
          if (!seenDocIds.has(resolvedId)) {
            seenDocIds.add(resolvedId);
            basedOnDocIds.push(resolvedId);
          }
        } else if (shouldTrack) {
          brokenBasedOn.push(rawTarget);
        }
      }

      const rawWs = isPlainObject(fm.workspace) ? fm.workspace : {};
      const subpath =
        typeof rawWs.subpath === 'string' && rawWs.subpath.trim() ? rawWs.subpath.trim() : slug;
      const workspacePathValid = isValidWorkspaceSubpath(subpath);
      const rawTracks = Array.isArray(rawWs.tracks)
        ? rawWs.tracks
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim())
            .filter((t): t is StudioTrack => VALID_TRACKS.has(t as StudioTrack))
        : (['video'] as StudioTrack[]);
      const tracks: StudioTrack[] = Array.from(new Set(rawTracks));

      const rawUrls = isPlainObject(fm.external_urls) ? fm.external_urls : {};
      const externalUrls: StudioExternalUrls = {};
      for (const [key, val] of Object.entries(rawUrls)) {
        if (typeof val === 'string') {
          externalUrls[key] = val.trim();
        }
      }

      const title =
        (typeof fm.title === 'string' && fm.title.trim()) ||
        brief.title ||
        article.title ||
        slug;

      const videoScriptHash = videoScript.exists ? sha256Hex(videoScriptRaw) : '';
      const prevBaseline = this.storyboardBaselines.get(slug);
      const canReuseMemoryBaseline = Boolean(
        prevBaseline &&
          prevBaseline.videoScriptHash &&
          prevBaseline.videoScriptHash === videoScriptHash
      );
      const storeConfirmedHashes = !this.getRecordedAssetHashes
        ? this.store.getConfirmedAssetHashes(slug)
        : undefined;
      const persistedBaseline = this.getRecordedAssetHashes
        ? this.getRecordedAssetHashes(slug)
        : storeConfirmedHashes;
      const hasPersistedBaseline = Boolean(
        persistedBaseline && Object.keys(persistedBaseline).length > 0
      );
      const mergedRecordedAssetHashes =
        canReuseMemoryBaseline || hasPersistedBaseline
          ? {
              ...(canReuseMemoryBaseline ? prevBaseline!.assetHashes : {}),
              ...(persistedBaseline ?? {}),
            }
          : undefined;

      const storyboard = parsePacketStoryboard({
        articleMarkdown: articleRaw,
        videoScriptMarkdown: videoScriptRaw,
        recordedAssetHashes: mergedRecordedAssetHashes,
        confirmedAssetHashes: storeConfirmedHashes,
        targetTotalSecFallback:
          typeof videoScript.frontmatter.target_total_sec === 'number'
            ? videoScript.frontmatter.target_total_sec
            : undefined,
      });

      if (videoScript.exists) {
        if (canReuseMemoryBaseline && prevBaseline) {
          for (const [assetId, hash] of Object.entries(storyboard.articleAssetHashes)) {
            if (!(assetId in prevBaseline.assetHashes)) {
              prevBaseline.assetHashes[assetId] = hash;
            }
          }
          if (storeConfirmedHashes) {
            for (const [assetId, hash] of Object.entries(storeConfirmedHashes)) {
              prevBaseline.assetHashes[assetId] = hash;
            }
          }
        } else {
          this.storyboardBaselines.set(slug, {
            videoScriptHash,
            assetHashes: { ...storyboard.articleAssetHashes },
          });
        }
      } else {
        this.storyboardBaselines.delete(slug);
      }

      const sceneCount = storyboard.scenes.length;
      const targetTotalSec = storyboard.targetTotalSec;

      const maxMtimeMs = Math.max(
        brief.mtimeMs,
        article.mtimeMs,
        videoScript.mtimeMs,
        derivatives.mtimeMs
      );

      packets.push({
        slug,
        briefSlug,
        dirRelPath,
        briefRelPath: briefRel,
        title,
        stage,
        redactionProfile,
        basedOn,
        basedOnDocIds,
        brokenBasedOn,
        workspace: {
          subpath,
          tracks,
        },
        workspacePathValid,
        externalUrls,
        hasBrief: brief.exists,
        briefMtimeMs: brief.mtimeMs,
        briefMtimeIso: brief.mtimeIso,
        updatedAt: maxMtimeMs > 0 ? new Date(maxMtimeMs).toISOString() : new Date().toISOString(),
        files: {
          brief,
          article,
          videoScript,
          derivatives,
        },
        sceneCount,
        targetTotalSec,
        storyboard,
      });
    }

    for (const existingSlug of this.storyboardBaselines.keys()) {
      if (!activeSlugs.has(existingSlug)) {
        this.storyboardBaselines.delete(existingSlug);
      }
    }

    packets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.slug.localeCompare(b.slug));
    return packets;
  }

  rebuild(preScannedSnapshot?: Map<string, string>): StudioCorpusPayload {
    this.snapshot = preScannedSnapshot ?? this.scanMarkdownSnapshot();

    let kbDocs: StudioKbDocRef[];
    let edges: KbEdge[];
    if (this.kbManager) {
      const kbCorpus = this.kbManager.getCorpus();
      const mdDocs = kbCorpus.docs.filter((doc) => doc.kind === 'md');
      kbDocs = mdDocs.map((doc) => {
        let body = this.kbManager?.getDocContext?.(doc.id)?.doc.bodyMarkdown;
        if (body === undefined) {
          const safeAbs = resolveSafeKbFile(this.kbRoot, doc.relPath);
          if (safeAbs) {
            try {
              const raw = fs.readFileSync(safeAbs, 'utf8');
              body = matter(raw).content;
            } catch {
              body = '';
            }
          }
        }
        const codeBlockCount = body ? inspectMarkdownStructure(body).codeBlockCount : 0;
        return toStudioKbDocRef(doc, codeBlockCount);
      });
      const mdIds = new Set(kbDocs.map((doc) => doc.id));
      edges = kbCorpus.edges.filter(
        (edge) => mdIds.has(edge.source) && mdIds.has(edge.target)
      );
    } else {
      const scanned = scanFourLayersReadOnly(this.kbRoot, this.reviewOverrides);
      kbDocs = scanned.docs;
      edges = scanned.edges;
    }

    const loadedConfig = loadRedactionConfig(this.kbRoot);
    for (const doc of kbDocs) {
      const matchedPolicy =
        findMatchingProjectPolicy(doc.relPath, loadedConfig.config.project_policies) ??
        findMatchingProjectPolicy(doc.id, loadedConfig.config.project_policies);
      if (matchedPolicy) {
        doc.projectPolicy = matchedPolicy.rule;
      }
    }

    const kbDocsMap = new Map(kbDocs.map((d) => [d.id, d]));
    const packets = this.parseStudioPackets(kbDocsMap);
    const loadedWsConfig = loadWorkspaceConfig(this.kbRoot);
    const state: StudioStateFile = this.store.loadState();
    for (const pkt of packets) {
      const { gate } = auditStudioPacket(this.kbRoot, pkt, {
        loadedConfig,
        kbDocsMap,
        l3Audits: state.packets[pkt.slug]?.l3Audits,
        hasUpstreamDrift: pkt.storyboard?.hasUpstreamDrift,
      });
      pkt.gate = gate;
      pkt.workspaceStatus = probeWorkspaceStatusWithConfig(loadedWsConfig, pkt);
    }
    const radar = buildOpportunityRadar(kbDocs, edges, packets);

    this.cached = {
      kbRoot: this.kbRoot,
      generatedAt: new Date().toISOString(),
      packets,
      kbDocs,
      radar,
      state,
      redactionConfigStatus: loadedConfig.statusInfo,
    };
    return this.cached;
  }

  private refreshWorkspaceStatuses(payload: StudioCorpusPayload): void {
    const loadedWsConfig = loadWorkspaceConfig(this.kbRoot);
    let anyChanged = false;
    for (const pkt of payload.packets) {
      const nextStatus = probeWorkspaceStatusWithConfig(loadedWsConfig, pkt);
      if (JSON.stringify(pkt.workspaceStatus) !== JSON.stringify(nextStatus)) {
        pkt.workspaceStatus = nextStatus;
        anyChanged = true;
      }
    }
    if (anyChanged) {
      payload.generatedAt = new Date().toISOString();
    }
  }

  getPayload(): StudioCorpusPayload {
    const syncRes = this.syncIfChanged();
    const payload = this.cached ?? this.rebuild();
    if (!syncRes.changed) {
      this.refreshWorkspaceStatuses(payload);
    }
    return payload;
  }

  auditPacket(slug: string): StudioAuditResponse | null {
    const payload = this.getPayload();
    const packet = payload.packets.find((p) => p.slug === slug);
    if (!packet) return null;

    const kbDocsMap = new Map(payload.kbDocs.map((d) => [d.id, d]));
    const loadedConfig = loadRedactionConfig(this.kbRoot);
    const packetState = this.store.getPacketState(slug);
    const { gate, documents } = auditStudioPacket(this.kbRoot, packet, {
      loadedConfig,
      kbDocsMap,
      l3Audits: packetState.l3Audits,
      hasUpstreamDrift: packet.storyboard?.hasUpstreamDrift,
    });
    packet.gate = gate;
    return {
      packet,
      gate,
      documents,
    };
  }
}

declare global {
  var __secondBrainStudioManager: StudioCorpusManager | undefined;
  var __secondBrainStudioSubscribed: boolean | undefined;
}

export function getStudioCorpusManager(): StudioCorpusManager {
  if (!globalThis.__secondBrainStudioManager) {
    let kbManager: KbCorpusReader | undefined;
    try {
      kbManager = getIndexManager();
    } catch {
      kbManager = undefined;
    }
    globalThis.__secondBrainStudioManager = new StudioCorpusManager(getKbRoot(), { kbManager });
  }
  const manager = globalThis.__secondBrainStudioManager;
  if (!globalThis.__secondBrainStudioSubscribed) {
    globalThis.__secondBrainStudioSubscribed = true;
    try {
      getIndexManager().subscribe(() => {
        manager.invalidateCache();
      });
    } catch {
      // safe fallback to snapshot checks
    }
  }
  return manager;
}
