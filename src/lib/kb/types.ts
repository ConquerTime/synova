export type KbLayer = 'sources' | 'wiki' | 'self' | 'spaces';

export type KbDocKind = 'md' | 'html';

export type DocStatus = 'inbox' | 'digesting' | 'evergreen' | 'stale';

export type MasteryLevel = 'untested' | 'gap' | 'partial' | 'strong';

export type EdgeKind = 'source' | 'prereq' | 'related' | 'mention';

export type FsrsRatingKey = 'again' | 'hard' | 'good' | 'easy';

export interface HeadingSection {
  id: string;
  level: 2 | 3;
  heading: string;
  bodyMarkdown: string;
  anchors: string[];
}

export interface MermaidBlock {
  id: string;
  heading: string;
  code: string;
}

export interface ClozeToken {
  text: string;
  kind: 'metric' | 'tradeoff' | 'keyword';
}

export interface OralSegment {
  id: string;
  cueLabel: string;
  rawMarkdown: string;
  plainText: string;
  anchors: string[];
  clozeTokens: ClozeToken[];
}

export interface RawLinkRef {
  rawTarget: string;
  resolvedId: string | null;
  wikiTarget?: string;
  kind: EdgeKind;
  label?: string;
}

/** One item of a map's `## 阅读路线` ordered list, before existence resolution. */
export interface RouteLinkRef {
  label: string;
  rawTarget: string;
  resolvedId: string | null;
}

export interface KbRouteMember {
  /** Resolved document id; null when the route link is broken. */
  docId: string | null;
  title: string;
  rawTarget: string;
  layer: KbLayer | null;
  broken: boolean;
}

export interface KbRoute {
  id: string;
  mapDocId: string;
  title: string;
  members: KbRouteMember[];
}

export interface KbDocSummary {
  id: string;
  relPath: string;
  fileUri: string;
  title: string;
  kind: KbDocKind;
  layer: KbLayer;
  domain: string;
  status: DocStatus;
  tags: string[];
  excerpt: string;
  mtimeMs: number;
  mtimeIso: string;
  wordCount: number;
  sectionCount: number;
  mermaidCount: number;
  oralSegmentCount: number;
  outboundCount: number;
  backlinkCount: number;
  outboundIds: string[];
}

export interface KbDocDetail extends KbDocSummary {
  bodyMarkdown: string;
  frontmatter: Record<string, unknown>;
  sections: HeadingSection[];
  mermaidBlocks: MermaidBlock[];
  oralSegments: OralSegment[];
  rawLinks: RawLinkRef[];
  /** Ordered members parsed from `## 阅读路线`; empty when the doc has no route section. */
  routeLinks: RouteLinkRef[];
}

export interface KbEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
}

export interface BrokenLink {
  fromId: string;
  fromTitle: string;
  rawTarget: string;
  kind: EdgeKind;
}

export interface DomainCoverageRow {
  domain: string;
  sources: KbDocSummary[];
  wiki: KbDocSummary[];
  self: KbDocSummary[];
  spaces: KbDocSummary[];
  total: number;
  strongCount: number;
  partialCount: number;
  gapCount: number;
  untestedCount: number;
}

export interface ReviewLogEntry {
  timestamp: string;
  rating: FsrsRatingKey;
  note?: string;
  scheduledDays: number;
}

export interface SerializedFsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  learning_steps: number;
  state: number;
  last_review?: string;
}

export interface DocReviewRecord {
  docId: string;
  mastery: MasteryLevel;
  statusOverride?: DocStatus;
  dueDate: string; // YYYY-MM-DD
  dueAt: string; // ISO timestamp
  lastReviewedAt?: string;
  reviewCount: number;
  streak: number;
  fsrsCard: SerializedFsrsCard;
  logs: ReviewLogEntry[];
}

export interface ReviewStateFile {
  version: number;
  updatedAt: string;
  docs: Record<string, DocReviewRecord>;
}

export interface KbHealthSummary {
  undigestedSources: KbDocSummary[];
  wikiMissingSelf: KbDocSummary[];
  orphanDocs: KbDocSummary[];
  staleDocs: KbDocSummary[];
  brokenLinks: BrokenLink[];
}

export interface KbCorpusResponse {
  kbRoot: string;
  updatedAt: string;
  docs: KbDocSummary[];
  /** Markdown-only slice for graph surfaces; HTML raw materials stay out of the knowledge graph. */
  graphDocs: KbDocSummary[];
  edges: KbEdge[];
  brokenLinks: BrokenLink[];
  domainCoverage: DomainCoverageRow[];
  health: KbHealthSummary;
  reviewState: ReviewStateFile;
  dueIds: string[];
  recentIds: string[];
  /** Derived read-only routes: one per map with a non-empty `## 阅读路线` section. */
  routes: KbRoute[];
}

export interface SearchHit {
  id: string;
  title: string;
  kind: KbDocKind;
  layer: KbLayer;
  domain: string;
  status: DocStatus;
  tags: string[];
  score: number;
  snippet: string;
}

export type AiProviderKind = 'openai-compatible' | 'anthropic';

export type LocalOpenMode = 'file' | 'cursor' | 'orca' | 'vscode';

export interface AiRuntimeOverride {
  provider?: AiProviderKind;
  apiKey?: string;
  baseURL?: string;
  model?: string;
}

export interface AiStatusPayload {
  activeProvider: AiProviderKind;
  defaultOpenMode: LocalOpenMode;
  providers: {
    'openai-compatible': {
      configured: boolean;
      baseURL: string;
      model: string;
    };
    anthropic: {
      configured: boolean;
      baseURL: string;
      model: string;
    };
  };
}

export type StudyMode = 'read' | 'outline' | 'mermaid' | 'oral';

export type DocTab = 'read' | 'meta' | 'context' | 'ai';

export interface DocContextResponse {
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
  reviewRecord: DocReviewRecord | null;
}
