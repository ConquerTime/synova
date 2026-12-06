import type { DocStatus, KbLayer } from '@/lib/kb/types';

export type StudioStage =
  | 'idea'
  | 'brief'
  | 'article'
  | 'video-scripting'
  | 'animating'
  | 'published'
  | 'retrospect';

export const STUDIO_STAGES: readonly StudioStage[] = [
  'idea',
  'brief',
  'article',
  'video-scripting',
  'animating',
  'published',
  'retrospect',
];

export const STUDIO_STAGE_META: Record<
  StudioStage,
  { label: string; order: number; badgeClass: string }
> = {
  idea: {
    label: '选题构思',
    order: 0,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  brief: {
    label: '简报契约',
    order: 1,
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  article: {
    label: '技术长文',
    order: 2,
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  'video-scripting': {
    label: '双轨分镜',
    order: 3,
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  animating: {
    label: '动画渲染',
    order: 4,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  published: {
    label: '已发布',
    order: 5,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  retrospect: {
    label: '回流复盘',
    order: 6,
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
};

export type RedactionProfile = 'strict' | 'generalized' | 'public';

export const REDACTION_PROFILE_META: Record<
  RedactionProfile,
  { label: string; badgeClass: string }
> = {
  strict: {
    label: '严格脱敏 (strict)',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  generalized: {
    label: '泛化表达 (generalized)',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  public: {
    label: '公开项目 (public)',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

export type StudioTrack = 'video' | 'demo';

export interface StudioWorkspaceSpec {
  subpath: string;
  tracks: StudioTrack[];
}

export interface StudioExternalUrls {
  demo_repo?: string;
  wechat?: string;
  bilibili?: string;
  xiaohongshu?: string;
  x?: string;
  [key: string]: string | undefined;
}

export interface StudioBasedOnEdge {
  rawTarget: string;
  resolvedDocId: string | null;
  existsInKb: boolean;
}

export interface StudioPacketFileInfo {
  exists: boolean;
  relPath: string;
  title: string;
  mtimeMs: number;
  mtimeIso: string;
  wordCount: number;
  headings: string[];
  codeBlockCount: number;
  mermaidCount: number;
  hasSubstantiveContent: boolean;
  frontmatter: Record<string, unknown>;
}

export interface StudioPacketSummary {
  slug: string;
  briefSlug: string;
  dirRelPath: string;
  briefRelPath: string;
  title: string;
  stage: StudioStage;
  redactionProfile: RedactionProfile;
  basedOn: StudioBasedOnEdge[];
  basedOnDocIds: string[];
  brokenBasedOn: string[];
  workspace: StudioWorkspaceSpec;
  workspacePathValid: boolean;
  externalUrls: StudioExternalUrls;
  hasBrief: boolean;
  briefMtimeMs: number;
  briefMtimeIso: string;
  updatedAt: string;
  files: {
    brief: StudioPacketFileInfo;
    article: StudioPacketFileInfo;
    videoScript: StudioPacketFileInfo;
    derivatives: StudioPacketFileInfo;
  };
  sceneCount: number;
  targetTotalSec: number;
  storyboard?: PacketStoryboard;
  gate?: PublishGateReport;
  workspaceStatus?: WorkspaceStatus;
}

export interface StudioKbDocRef {
  id: string;
  relPath: string;
  title: string;
  layer: KbLayer;
  domain: string;
  status: DocStatus;
  tags: string[];
  excerpt: string;
  wordCount: number;
  sectionCount: number;
  mermaidCount: number;
  codeBlockCount: number;
  projectPolicy?: ProjectPolicyRule;
  outboundIds: string[];
  backlinkCount: number;
}

export type OpportunityStatus =
  | 'unshipped-moat'
  | 'in-production'
  | 'shipped'
  | 'theory-ready'
  | 'accumulating';

export interface OpportunityRadarDomainRow {
  domain: string;
  evergreenWikiCount: number;
  totalWikiCount: number;
  evergreenWikiDocs: StudioKbDocRef[];
  selfProjectsCount: number;
  selfProjectDocs: StudioKbDocRef[];
  selfDocsCount: number;
  sourcesCount: number;
  spacesCount: number;
  linkedPackets: Array<{
    slug: string;
    title: string;
    stage: StudioStage;
  }>;
  publishedPacketCount: number;
  activePacketCount: number;
  opportunityStatus: OpportunityStatus;
  suggestedDocIds: string[];
}

export interface OpportunityRadarQueueItem {
  docId: string;
  title: string;
  domain: string;
  relPath: string;
  mermaidCount: number;
  wordCount: number;
  domainEvergreenWikiCount: number;
  relatedEvergreenWikiIds: string[];
  preselectedDocIds: string[];
  reason: string;
}

export interface OpportunityRadarPendingVideoItem {
  slug: string;
  title: string;
  stage: StudioStage;
  redactionProfile: RedactionProfile;
  hasArticle: boolean;
  hasVideoScript: boolean;
  articleWordCount: number;
  articleMermaidCount: number;
  articleCodeBlockCount: number;
  sceneCount: number;
  basedOnDocIds: string[];
  reason: string;
}

export interface OpportunityRadarData {
  domainMatrix: OpportunityRadarDomainRow[];
  unshippedMoatQueue: OpportunityRadarQueueItem[];
  articlePendingVideoQueue: OpportunityRadarPendingVideoItem[];
  summary: {
    totalPackets: number;
    publishedPackets: number;
    activePackets: number;
    unshippedMoatCount: number;
    articlePendingVideoCount: number;
    totalDomains: number;
  };
}

export interface StudioCorpusPayload {
  kbRoot: string;
  generatedAt: string;
  packets: StudioPacketSummary[];
  kbDocs: StudioKbDocRef[];
  radar: OpportunityRadarData;
  state: StudioStateFile;
  redactionConfigStatus?: RedactionConfigStatusInfo;
}

// ── Gate 1 & Gate 2 Publish Gate Types (Ticket #5) ──

export type RedactionConfigStatus = 'loaded' | 'missing' | 'invalid';

export interface SensitivePatternRule {
  id: string;
  label: string;
  pattern: string;
  flags?: string;
  severity?: 'block' | 'warn';
}

export type ProjectPolicyKind = 'forbid' | 'abstract_only' | 'public';

export interface ProjectPolicyRule {
  policy: ProjectPolicyKind;
  reason?: string;
}

export interface RedactionConfig {
  version: number;
  blocked_terms: string[];
  alias_map: Record<string, string>;
  sensitive_patterns: SensitivePatternRule[];
  project_policies: Record<string, ProjectPolicyRule>;
}

export interface RedactionConfigStatusInfo {
  status: RedactionConfigStatus;
  configPath: string;
  guidance: string;
  error?: string;
  loadedTermCount: number;
  loadedPatternCount: number;
  builtInPatternCount: number;
}

export type StudioScanRegion = 'prose' | 'code' | 'mermaid' | 'yaml-visual';

export type Gate1RuleKind =
  | 'blocked_term'
  | 'sensitive_pattern'
  | 'builtin_pattern'
  | 'project_policy'
  | 'absolute_path';

export interface Gate1Hit {
  id: string;
  fileRelPath: string;
  line: number;
  column: number;
  region: StudioScanRegion;
  ruleKind: Gate1RuleKind;
  matchedText: string;
  patternOrTerm: string;
  snippet: string;
  severity: 'block' | 'warn';
  suggestion?: string;
  label?: string;
}

export type Gate2Classification = 'verified' | 'generalized' | 'external' | 'unverified';

export interface Gate2Finding {
  id: string;
  fileRelPath: string;
  line: number;
  column: number;
  region: StudioScanRegion;
  classification: Gate2Classification;
  matchedText: string;
  snippet: string;
  reason: string;
  sourceDocId?: string;
  sourceDocTitle?: string;
  externalUrl?: string;
  catalogRuleId?: string;
  catalogTier?: 'A' | 'B' | 'C' | 'D';
  catalogRule?: string;
}

export type TrafficLightStatus = 'red' | 'yellow' | 'green';

export type Gate3L3Status = 'not-run' | 'passed' | 'flagged';

export interface Gate2SummaryCounts {
  verified: number;
  generalized: number;
  external: number;
  unverified: number;
  total: number;
}

export interface PublishGateSummary {
  gate1BlockCount: number;
  gate1WarnCount: number;
  gate2: Gate2SummaryCounts;
  brokenBasedOnCount: number;
  hasUpstreamDrift?: boolean;
  canExportHandoff: boolean;
  headline: string;
  l3Status?: Gate3L3Status;
  l3AuditCount?: number;
}

export interface PublishGateReport {
  slug: string;
  auditedAt: string;
  trafficLight: TrafficLightStatus;
  configStatus: RedactionConfigStatus;
  configGuidance: string;
  configError?: string;
  gate1Hits: Gate1Hit[];
  gate2Findings: Gate2Finding[];
  summary: PublishGateSummary;
  l3Status?: Gate3L3Status;
  latestL3Audit?: StudioL3AuditRecord;
}

export interface StudioScannedDocument {
  fileName: string;
  fileRelPath: string;
  exists: boolean;
  content: string;
  lines: Array<{
    lineNumber: number;
    text: string;
    region: StudioScanRegion;
  }>;
}

export interface StudioAuditResponse {
  packet: StudioPacketSummary;
  gate: PublishGateReport;
  documents: StudioScannedDocument[];
}

export type ArticleAssetKind = 'section' | 'code' | 'mermaid';

export interface ArticleAsset {
  kind: ArticleAssetKind;
  assetId: string;
  localId: string;
  title: string;
  level?: 2 | 3;
  language?: string;
  headingAnchor?: string;
  content: string;
  lineStart: number;
  lineEnd: number;
  hash: string;
}

export interface StudioVisualStep {
  at: string;
  atSec: number | null;
  action: string;
  target: string | string[];
  raw: string;
}

export interface StudioSceneVisualSpec {
  layout: string | null;
  sourceAsset: string | null;
  steps: StudioVisualStep[];
  codeHighlight: string | null;
  audioSfx: string | null;
  rawYaml: string;
}

export interface SceneAssetDrift {
  refKind: 'article_ref' | 'source_asset';
  assetId: string;
  status: 'modified' | 'missing';
  baselineHash: string;
  currentHash: string | null;
}

export interface StudioSceneSpec {
  id: string;
  order: number;
  heading: string;
  type: string;
  articleRef: string | null;
  resolvedArticleRefId: string | null;
  targetSec: number;
  estimatedSec: number;
  narrationMarkdown: string;
  narrationText: string;
  anchors: string[];
  visual: StudioSceneVisualSpec;
  resolvedSourceAssetId: string | null;
  referencedAssetHashes: Record<string, string>;
  upstreamDrifted: boolean;
  driftedAssets: SceneAssetDrift[];
  lineStart: number;
  lineEnd: number;
}

export interface AssetClaimEntry {
  assetId: string;
  kind: ArticleAssetKind;
  title: string;
  hash: string;
  claimedBySceneIds: string[];
  claimed: boolean;
}

export interface BrokenAssetRefEntry {
  sceneId: string;
  refKind: 'article_ref' | 'source_asset';
  target: string;
}

export interface PacketStoryboard {
  articleAssets: ArticleAsset[];
  scenes: StudioSceneSpec[];
  assetClaims: AssetClaimEntry[];
  unclaimedAssetIds: string[];
  brokenAssetRefs: BrokenAssetRefEntry[];
  driftedSceneIds: string[];
  hasUpstreamDrift: boolean;
  targetTotalSec: number;
  estimatedTotalSec: number;
  scriptSourceHash: string;
  articleAssetHashes: Record<string, string>;
}

// ── Gate 0 Pre-Redaction Context Packer Types (Ticket #10) ──

export interface StudioPackRequest {
  slug: string;
  title?: string;
  docIds: string[];
  redactionProfile: RedactionProfile;
  tracks?: StudioTrack[];
  createPacket?: boolean;
  stripForbidden?: boolean;
  allowAbstractOnly?: boolean;
}

export interface StudioPackPolicyCheck {
  docId: string;
  relPath: string;
  title: string;
  policy: ProjectPolicyKind;
  matchedKey?: string;
  reason?: string;
  action: 'included' | 'stripped' | 'blocked';
}

export interface StudioPackAppliedAlias {
  original: string;
  replacement: string;
  count: number;
}

export interface StudioPackDocSummary {
  docId: string;
  relPath: string;
  title: string;
  layer: KbLayer;
  wordCount: number;
  mermaidCount: number;
  codeBlockCount: number;
  policy: ProjectPolicyKind;
  action: 'included' | 'stripped' | 'blocked';
  strippedPrivateBlocks: number;
  maskedTermsCount: number;
  appliedAliasCount: number;
}

export interface StudioPackResponse {
  slug: string;
  title: string;
  redactionProfile: RedactionProfile;
  tracks: StudioTrack[];
  blocked: boolean;
  contextPackMarkdown: string;
  briefMarkdown: string;
  createdRelPath?: string;
  warnings: string[];
  policyChecks: StudioPackPolicyCheck[];
  appliedAliases: StudioPackAppliedAlias[];
  blockedDocs: StudioPackPolicyCheck[];
  docs: StudioPackDocSummary[];
}

export interface StudioRehearsalRun {
  id: string;
  timestamp: string;
  durationSec: number;
  targetTotalSec: number;
  overtimeSec: number;
  stumbleSceneIds: string[];
  stumbleNotes?: Record<string, string> | string;
  perSceneActualSec?: Record<string, number>;
}

export type StudioPublishChannelStatus =
  | 'planned'
  | 'drafting'
  | 'ready'
  | 'published'
  | 'skipped';

export const STUDIO_PUBLISH_CHANNEL_STATUSES: ReadonlyArray<StudioPublishChannelStatus> = [
  'planned',
  'drafting',
  'ready',
  'published',
  'skipped',
];

export const STUDIO_PUBLISH_CHANNELS = [
  { key: 'wechat', label: '微信公众号', placeholder: 'https://mp.weixin.qq.com/s/...' },
  { key: 'bilibili', label: 'B 站视频', placeholder: 'https://www.bilibili.com/video/...' },
  { key: 'xiaohongshu', label: '小红书图文', placeholder: 'https://www.xiaohongshu.com/explore/...' },
  { key: 'x', label: 'X / Twitter', placeholder: 'https://x.com/...' },
  { key: 'demo_repo', label: '配套 Demo 仓', placeholder: 'https://github.com/...' },
] as const;

export const STUDIO_PUBLISH_STATUS_META: Record<
  StudioPublishChannelStatus,
  { label: string; badgeClass: string }
> = {
  planned: {
    label: '计划中',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  drafting: {
    label: '制作中',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  ready: {
    label: '待发布',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  published: {
    label: '已发布',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  skipped: {
    label: '已跳过',
    badgeClass: 'border-slate-200 bg-slate-50 text-slate-400',
  },
};

export interface StudioPublishChannelRecord {
  /** Supports canonical channel statuses plus legacy `'draft'` from early state fixtures. */
  status?: StudioPublishChannelStatus | 'draft';
  url?: string;
  publishedAt?: string;
  notes?: string;
}

export type StudioFlywheelKind = 'question' | 'challenge' | 'empirical-finding';

export const STUDIO_FLYWHEEL_KIND_META: Record<
  StudioFlywheelKind,
  { label: string; badgeClass: string }
> = {
  question: {
    label: '读者提问',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-700',
  },
  challenge: {
    label: '观点质疑',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  'empirical-finding': {
    label: '实测结论',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
};

export interface StudioFlywheelItem {
  id: string;
  question: string;
  kind?: StudioFlywheelKind;
  targetDocId?: string;
  status?: 'open' | 'resolved';
  notes?: string;
  createdAt: string;
  resolvedAt?: string;
}

export type StudioL3RiskSeverity = 'high' | 'medium' | 'low';

export interface StudioL3FingerprintRisk {
  severity: StudioL3RiskSeverity;
  location?: string;
  combination: string;
  reason: string;
  suggestion: string;
}

export interface StudioL3DriftRisk {
  severity: StudioL3RiskSeverity;
  articleClaim: string;
  scriptClaim: string;
  reason: string;
  suggestion: string;
}

export interface StudioL3AuditVerdict {
  passed: boolean;
  summary: string;
  fingerprintRisks: StudioL3FingerprintRisk[];
  driftRisks: StudioL3DriftRisk[];
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export interface StudioL3AuditRecord {
  id: string;
  timestamp: string;
  summary: string;
  passed: boolean;
  redactionProfile?: RedactionProfile;
  provider?: string;
  modelId?: string;
  fingerprintRisks?: StudioL3FingerprintRisk[];
  driftRisks?: StudioL3DriftRisk[];
  sessionArchiveRelPath?: string;
}

export interface RecordStudioL3AuditInput {
  summary: string;
  passed: boolean;
  redactionProfile: RedactionProfile;
  basedOnDocIds?: string[];
  provider?: string;
  modelId?: string;
  fingerprintRisks: StudioL3FingerprintRisk[];
  driftRisks: StudioL3DriftRisk[];
  rawMarkdown: string;
}

export interface StudioL3SessionArchive {
  version: 1;
  id: string;
  slug: string;
  timestamp: string;
  redactionProfile: RedactionProfile;
  provider?: string;
  modelId?: string;
  basedOnDocIds: string[];
  verdict: StudioL3AuditVerdict;
  rawMarkdown: string;
  record: StudioL3AuditRecord;
}

export interface StudioL3AuditSseEvent {
  delta?: string;
  done?: boolean;
  error?: string;
  record?: StudioL3AuditRecord;
  l3Audit?: StudioL3AuditRecord;
  state?: StudioStateFile;
  gate?: PublishGateReport;
}

export interface StudioPacketState {
  rehearsals: StudioRehearsalRun[];
  confirmedAssetHashes: Record<string, string>;
  publishChannels?: Record<string, StudioPublishChannelRecord>;
  flywheel?: StudioFlywheelItem[];
  l3Audits?: StudioL3AuditRecord[];
  [key: string]: unknown;
}

export interface StudioStateFile {
  version: number;
  updatedAt: string;
  packets: Record<string, StudioPacketState>;
}

export interface RecordStudioRehearsalInput {
  action: 'record_rehearsal';
  slug: string;
  durationSec: number;
  targetTotalSec: number;
  stumbleSceneIds: string[];
  stumbleNotes?: Record<string, string> | string;
  perSceneActualSec?: Record<string, number>;
}

export interface AckStudioAssetDriftInput {
  action: 'ack_asset_drift';
  slug: string;
  assetHashes: Record<string, string>;
}

export interface UpdateStudioPublishChannelInput {
  action: 'update_publish_channel';
  slug: string;
  channel: string;
  status: StudioPublishChannelStatus;
  url?: string;
  publishedAt?: string;
  notes?: string;
}

export interface AddStudioFlywheelItemInput {
  action: 'add_flywheel_item';
  slug: string;
  question: string;
  kind?: StudioFlywheelKind;
  targetDocId?: string;
  notes?: string;
}

export interface UpdateStudioFlywheelItemInput {
  action: 'update_flywheel_item';
  slug: string;
  id: string;
  status?: 'open' | 'resolved';
  question?: string;
  kind?: StudioFlywheelKind;
  targetDocId?: string;
  notes?: string;
}

export interface DeleteStudioFlywheelItemInput {
  action: 'delete_flywheel_item';
  slug: string;
  id: string;
}

export type StudioStateMutationInput =
  | RecordStudioRehearsalInput
  | AckStudioAssetDriftInput
  | UpdateStudioPublishChannelInput
  | AddStudioFlywheelItemInput
  | UpdateStudioFlywheelItemInput
  | DeleteStudioFlywheelItemInput;

export interface StudioStateMutationResponse {
  state: StudioStateFile;
  packet: StudioPacketSummary;
}

// ── External Workspace Bridge & Handoff Types (Ticket #8) ──

export type WorkspaceConfigStatus = 'loaded' | 'missing' | 'invalid' | 'unmounted';

export type DriftState =
  | 'unmounted'
  | 'uninitialized'
  | 'synced'
  | 'script-drifted'
  | 'render-stale'
  | 'up-to-date';

export const STUDIO_DRIFT_META: Record<
  DriftState,
  { label: string; compactLabel: string; badgeClass: string; compactBadgeClass: string; desc: string }
> = {
  unmounted: {
    label: '未挂载工作区 (unmounted)',
    compactLabel: '未挂载工作区 / 仅仓内进度',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-700',
    compactBadgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
    desc: '本机未配置或未挂载外部重资产目录，所有仓内功能与复制 storyboard.json 正常可用。',
  },
  uninitialized: {
    label: '未初始化 (uninitialized)',
    compactLabel: '工作区已挂载 · 待初始化',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
    compactBadgeClass: 'border-slate-200 bg-slate-50 text-slate-700',
    desc: '已挂载外部工作区根目录，尚未创建 .studio-handoff/storyboard.json。',
  },
  synced: {
    label: '已同步待渲染 (synced)',
    compactLabel: '已同步 · 待渲染成片',
    badgeClass: 'border-teal-200 bg-teal-50 text-teal-800',
    compactBadgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
    desc: '外部 .studio-handoff/storyboard.json 已对齐最新分镜脚本，尚未检测到 render-manifest.json 渲染回执。',
  },
  'script-drifted': {
    label: '脚本已变更 (script-drifted)',
    compactLabel: '脚本已漂移 · 待同步',
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-900',
    compactBadgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    desc: '上游长文或分镜脚本已修改，外部动画工作区 storyboard.json 落后于最新版本。',
  },
  'render-stale': {
    label: '成片落后于最新分镜 (render-stale)',
    compactLabel: '成片待重渲染 (render-stale)',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    compactBadgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    desc: 'storyboard.json 已同步最新脚本，但外部 render-manifest.json 消费哈希落后于最新分镜或缺失校验哈希。',
  },
  'up-to-date': {
    label: '完全一致 (up-to-date)',
    compactLabel: '成片已就绪',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    compactBadgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    desc: '外部 storyboard.json 与 render-manifest.json 均已对齐最新分镜脚本，可直接流式审片与核对配音时长。',
  },
};

export type WorkspaceTarget = 'root' | StudioTrack;

export type WorkspaceOpenApp = 'finder' | 'cursor' | 'vscode' | 'orca';

export interface WorkspaceConfig {
  workspaceRoot?: string;
  overrides?: Record<string, Partial<Record<WorkspaceTarget, string>>>;
}

export interface WorkspaceTrackStatus {
  track: WorkspaceTarget;
  overridden: boolean;
  logicalPath: string;
  exists: boolean;
  sandboxError?: string;
}

export interface RenderManifestSceneSummary {
  actualSec?: number;
  audioPath?: string | null;
  thumbnailPath?: string | null;
}

export interface WorkspaceRenderManifestSummary {
  generatedAt?: string;
  consumedSourceHash?: string;
  previewAudioRelPath?: string | null;
  scenes: Record<string, RenderManifestSceneSummary>;
}

export interface WorkspaceStatus {
  configStatus: WorkspaceConfigStatus;
  configPath: string;
  configGuidance: string;
  configError?: string;
  mounted: boolean;
  initialized: boolean;
  driftState: DriftState;
  sandboxSafe: boolean;
  sandboxError?: string;
  scriptSourceHash: string;
  exportedSourceHash: string | null;
  exportedGeneratedAt: string | null;
  consumedSourceHash: string | null;
  previewVideoAvailable: boolean;
  previewVideoRelPath: string | null;
  renderManifest?: WorkspaceRenderManifestSummary;
  tracks: Record<WorkspaceTarget, WorkspaceTrackStatus>;
  availableOpenTargets: WorkspaceTarget[];
}

export interface StoryboardHandoffInlineAsset {
  assetId: string;
  kind: ArticleAssetKind;
  title: string;
  language?: string;
  hash: string;
  content: string;
}

export interface StoryboardHandoffScene {
  id: string;
  order: number;
  heading: string;
  type: string;
  articleRef: string | null;
  resolvedArticleRefId: string | null;
  targetSec: number;
  estimatedSec: number;
  narrationMarkdown: string;
  narrationText: string;
  anchors: string[];
  visual: {
    layout: string | null;
    sourceAsset: string | null;
    resolvedSourceAssetId: string | null;
    steps: Array<{
      at: string;
      atSec: number | null;
      action: string;
      target: string | string[];
    }>;
    codeHighlight: string | null;
    audioSfx: string | null;
  };
  articleAsset: StoryboardHandoffInlineAsset | null;
  referencedAssets: StoryboardHandoffInlineAsset[];
}

export interface StoryboardHandoff {
  version: 1;
  slug: string;
  title: string;
  stage: StudioStage;
  redactionProfile: RedactionProfile;
  generatedAt: string;
  sourceHash: string;
  targetTotalSec: number;
  estimatedTotalSec: number;
  workspace: StudioWorkspaceSpec;
  scenes: StoryboardHandoffScene[];
}

export interface RenderManifest {
  version?: number;
  slug?: string;
  consumedSourceHash?: string;
  previewVideo?: string;
  previewVideoRelPath?: string;
  previewAudio?: string;
  previewAudioRelPath?: string;
  generatedAt?: string;
  scenes?: Array<{
    id: string;
    actualSec?: number;
    audioPath?: string;
    thumbnailPath?: string;
  }>;
}

export interface StudioHandoffResponse {
  ok?: boolean;
  action?: 'init_and_sync' | 'refresh';
  blocked?: boolean;
  unmounted?: boolean;
  error?: string;
  gate?: PublishGateReport;
  storyboard?: StoryboardHandoff;
  workspaceStatus?: WorkspaceStatus;
}

export interface StudioOpenWorkspaceResponse {
  ok: boolean;
  target: WorkspaceTarget;
  app: WorkspaceOpenApp;
  resolvedLogicalPath: string;
  overridden?: boolean;
  error?: string;
}
