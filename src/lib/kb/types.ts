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

export interface HeadingGroupChild {
  anchorId: string;
  level: 3;
  heading: string;
  bodyMarkdown: string;
  anchors: string[];
}

/**
 * 大纲盲讲与卡壳弱点共用的 H2 分组：
 * 保留无直属正文但含非空 H3 的父级 H2，聚合正文与锚点用于盲讲核对。
 */
export interface HeadingGroup {
  key: string;
  anchorId: string;
  level: 2 | 3;
  heading: string;
  bodyMarkdown: string;
  combinedBodyMarkdown: string;
  anchors: string[];
  children: HeadingGroupChild[];
}

export interface MermaidBlock {
  id: string;
  heading: string;
  code: string;
  /** 所属 H2 的锚点 id；首个 H2 之前的图块为 '__root__'。 */
  parentH2AnchorId: string;
  /** 同一父 H2 内 0-based 顺序，用于稳定 key。 */
  localIndex: number;
  /** 归一化代码的确定性 8 位十六进制指纹。 */
  fingerprint: string;
  /** 'mermaid:<parentH2AnchorId>:<localIndex>' */
  weakSpotKey: string;
}

/** `palace` 与 `palace-json` 围栏共用同一份声明契约（ADR-0007）。 */
export type PalaceFenceLanguage = 'palace' | 'palace-json';

export type PalaceLayout = 'stack' | 'wings' | 'hub' | 'pipeline';

export type PalaceScene =
  | 'scale'
  | 'elevator'
  | 'buckets'
  | 'compressor'
  | 'disk'
  | 'factory'
  | 'vault'
  | 'gate'
  | 'bookshelf'
  | 'glassroom'
  | 'conveyor'
  | 'radar'
  | 'magnifier'
  | 'lab'
  | 'ledger'
  | 'shield';

export type PalaceTone =
  | 'cyan'
  | 'violet'
  | 'amber'
  | 'emerald'
  | 'rose'
  | 'blue';

export interface PalaceRoom {
  id: string;
  locusName: string;
  icon?: string;
  scene?: PalaceScene;
  highlight?: boolean;
  zone?: string;
  tone?: PalaceTone;
  techTitle: string;
  svgTitle?: string;
  shortCue?: string;
  badge?: string;
  story: string;
  points: string[];
  code?: string;
  chips?: string[];
  calloutLabel?: string;
  callout?: string;
  quizPrompt: string;
  docRef?: string;
}

export interface PalaceWing {
  label: string;
  shortLabel?: string;
  tone?: PalaceTone;
  rooms: string[];
}

export interface PalaceWingsPlacement {
  topLabel?: string;
  topTone?: PalaceTone;
  top?: string[];
  left?: PalaceWing;
  right?: PalaceWing;
  bridgeLabel?: string;
  bottomLabel?: string;
  bottomTone?: PalaceTone;
  bottom?: string[];
}

export interface PalaceStackFloor {
  badge?: string;
  title?: string;
  subtitle?: string;
  tone?: PalaceTone;
  height?: number;
  rooms: string[];
}

export interface PalaceStackPipe {
  afterFloor: number;
  tone?: PalaceTone;
  label?: string;
}

export interface PalaceHubPlacement {
  center: string;
  centerLabel?: string;
  centerTone?: PalaceTone;
  westHallLabel?: string;
  eastHallLabel?: string;
  satellites: string[];
}

export interface PalacePipelinePlacement {
  /** 省略时按 rooms[] 顺序蛇形铺开。 */
  order?: string[];
}

export interface PalaceCheatStripItem {
  title: string;
  tag?: string;
  tone?: PalaceTone;
  body: string;
}

export interface PalaceCheatStrip {
  /** 可选：渲染层以 `title || '🧭 高频防混速查'` 回退。 */
  title?: string;
  items: PalaceCheatStripItem[];
}

export interface PalaceLink {
  from: string;
  to: string;
  label?: string;
  tone?: PalaceTone;
  dashed?: boolean;
}

export interface Palace {
  version: 1;
  id: string;
  title: string;
  icon?: string;
  subtitle?: string;
  storyBadge?: string;
  roofLabel?: string;
  roofTone?: PalaceTone;
  spatialMnemonic?: string;
  journeyLabel?: string;
  journeyHint?: string;
  defaultRoomId?: string;
  layout: PalaceLayout;
  /** stack：自上而下的楼层，每层若干房间。 */
  floors?: PalaceStackFloor[];
  /** stack：楼层之间的跨层管道标注。 */
  pipes?: PalaceStackPipe[];
  /** wings：对称双翼与中轴。 */
  wings?: PalaceWingsPlacement;
  /** hub：围合庭院，center 居中、satellites 沿周边。 */
  hub?: PalaceHubPlacement;
  /** pipeline：蛇形流水线，按 order 每排 3 个。 */
  pipeline?: PalacePipelinePlacement;
  links?: PalaceLink[];
  cheatStrip?: PalaceCheatStrip;
  rooms: PalaceRoom[];
}

export interface PalaceBlock {
  /** 文档内稳定顺序 id：palace-1、palace-2… */
  id: string;
  index: number;
  language: PalaceFenceLanguage;
  raw: string;
  /** 非法块为 null，诊断文本见 errors。 */
  palace: Palace | null;
  errors: string[];
}

export type PalaceView = 'explore' | 'journey' | 'quiz';

/** 索引层为领域总宫殿与大厅提供的轻量房间摘要。 */
export interface PalaceRoomBrief {
  id: string;
  docRef: string | null;
  /** 已解析且确实存在的目标文档 id；断链为 null。 */
  docRefTargetId: string | null;
}

export interface PalaceBrief {
  id: string;
  title: string;
  rooms: PalaceRoomBrief[];
}

/** 一篇文档的合法宫殿摘要；大厅与房间徽标共用这一份解析结果。 */
export interface DocPalaceEntry {
  docId: string;
  relPath: string;
  title: string;
  domain: string;
  status: DocStatus;
  palaces: PalaceBrief[];
}

export type WeakSpotKind = 'h2' | 'mermaid' | 'palace-room';
export type WeakSpotStatus = 'active' | 'resolved';
export type WeakSpotResolvedBy = 'ai' | 'manual';

export interface WeakSpotRecord {
  /** 'h2:<anchorId>' | 'mermaid:<parentH2AnchorId>:<localIndex>' | 'palace:<palaceId>:<roomId>' */
  key: string;
  kind: WeakSpotKind;
  anchorId: string;
  titleSnapshot: string;
  fingerprint?: string;
  status: WeakSpotStatus;
  stuckCount: number;
  markedAt: string;
  lastTestedAt?: string;
  resolvedAt?: string;
  resolvedBy?: WeakSpotResolvedBy;
}

export interface WeakSpotMarkInput {
  key: string;
  kind: WeakSpotKind;
  anchorId: string;
  titleSnapshot: string;
  fingerprint?: string;
  /** 宫殿房间重复标「模糊」时累计 stuckCount；其它弱点保持幂等。 */
  incrementActive?: boolean;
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
  /** H2 分组（含无直属正文但有 H3 子节的父级；无 H2 时以非空 H3 兜底）。 */
  headingGroups: HeadingGroup[];
  mermaidBlocks: MermaidBlock[];
  /** 文档内所有 ```palace / ```palace-json 围栏；非法块保留诊断。 */
  palaceBlocks: PalaceBlock[];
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
  /** 标记「学完并加入复习」时写入；尚未评分但已排入次日到期。 */
  enrolledAt?: string;
  /** 附着在文档复习记录上的 H2 / Mermaid 卡壳弱点，不独立拥有 FSRS 卡片。 */
  weakSpots?: Record<string, WeakSpotRecord>;
}

export type DocLearningStatus = 'not_started' | 'in_progress' | 'learned' | 'archived';

export type PlanStatus = 'active' | 'paused' | 'completed';

export interface DocLearningRecord {
  status: DocLearningStatus;
  startedAt?: string;
  learnedAt?: string;
  reviewEnabled: boolean;
  lastPlanId: string | null;
  updatedAt: string;
}

export interface PlanProgressRecord {
  pinned: boolean;
  lastDocId: string | null;
  completedCheckpoints: string[];
  statusOverride: PlanStatus | null;
  updatedAt: string;
}

export interface LearningStateFile {
  version: number;
  updatedAt: string;
  docs: Record<string, DocLearningRecord>;
  plans: Record<string, PlanProgressRecord>;
}

export type PlanStructureMode = 'explicit' | 'fallback';

export interface StudyPlanLinkRef {
  label: string;
  rawTarget: string;
  relPath: string;
  docId: string | null;
  kind: 'md' | 'html';
  layer: string | null;
  broken: boolean;
}

export interface StudyPlanCoreDoc extends StudyPlanLinkRef {
  orderNumber: number | null;
}

export interface StudyPlanCheckpoint {
  /** `<stageIndex>.<checkpointIndex>`，例如 `1.2`；持久化到 learning-state。 */
  key: string;
  label: string;
}

export interface StudyPlanStage {
  index: number;
  title: string;
  upstream: StudyPlanLinkRef[];
  coreDocs: StudyPlanCoreDoc[];
  checkpoints: StudyPlanCheckpoint[];
}

export interface StudyPlan {
  id: string;
  relPath: string;
  title: string;
  domain: string;
  status: PlanStatus;
  statusSource: 'plan_status' | 'status' | 'default';
  structureMode: PlanStructureMode;
  journal: string | null;
  labRef: string | null;
  map: string | null;
  related: string[];
  stages: StudyPlanStage[];
}

export interface PlanDocProgressView {
  docId: string;
  title: string;
  relPath: string;
  stageIndex: number;
  stageTitle: string;
  orderNumber: number | null;
  status: DocLearningStatus;
  mastery: MasteryLevel;
  due: boolean;
  weakCount: number;
}

export interface PlanCheckpointProgressView extends StudyPlanCheckpoint {
  stageIndex: number;
  stageTitle: string;
  done: boolean;
}

export interface PlanProgressSummary {
  planId: string;
  status: PlanStatus;
  pinned: boolean;
  learning: {
    learned: number;
    total: number;
    ratio: number;
    checkpointsDone: number;
    checkpointsTotal: number;
    currentStage: { index: number; title: string } | null;
    nextDoc: {
      docId: string;
      title: string;
      relPath: string;
      stageIndex: number;
      stageTitle: string;
    } | null;
    allLearned: boolean;
  };
  review: {
    learnedTotal: number;
    strong: number;
    partial: number;
    gap: number;
    enrolledPending: number;
    dueCount: number;
    weakCount: number;
  };
  checkpoints: PlanCheckpointProgressView[];
  docs: Record<string, PlanDocProgressView>;
}

export interface LearningDocUpdateInput {
  docId: string;
  status: DocLearningStatus;
  reviewEnabled?: boolean;
  planId?: string | null;
  enrollReview?: boolean;
}

export type PlanProgressUpdateInput =
  | { action: 'toggle-checkpoint'; planId: string; key: string; done: boolean }
  | { action: 'set-last-doc'; planId: string; docId: string | null }
  | { action: 'set-pin'; planId: string; pinned: boolean }
  | { action: 'set-status'; planId: string; status: PlanStatus | null };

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
  /** 派生轻量弱点汇总，避免首页与复习中心逐文档请求。 */
  weakSpots: WeakSpotSummary;
  /** 含合法宫殿的 Markdown 文档摘要；docRef 已解析到存在目标或标记断链。 */
  palaces: DocPalaceEntry[];
  /** `spaces/study-plans/*.md` 解析出的阶段性学习计划。 */
  plans: StudyPlan[];
  /** `.kb/learning-state.json` 的跨端学习状态侧车。 */
  learningState: LearningStateFile;
}

export interface WeakSpotSummaryItem {
  docId: string;
  key: string;
  currentKey: string;
  kind: WeakSpotKind;
  anchorId: string;
  title: string;
  titleSnapshot: string;
  fingerprint?: string;
  stuckCount: number;
  markedAt: string;
  lastTestedAt?: string;
}

export interface DriftedWeakSpotItem {
  docId: string;
  key: string;
  kind: WeakSpotKind;
  titleSnapshot: string;
  stuckCount: number;
  markedAt: string;
}

export interface WeakSpotSummary {
  /** 已对账（仍匹配当前文档结构）的未消红弱点总数。 */
  activeCount: number;
  /** 涉及文档数（仅统计已对账弱点）。 */
  docCount: number;
  /** 原文标题变更/删除导致无法匹配的旧条目数。 */
  driftedCount: number;
  spots: WeakSpotSummaryItem[];
  drifted: DriftedWeakSpotItem[];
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

export type StudyMode = 'read' | 'outline' | 'mermaid' | 'oral' | 'palace';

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
