export type ProvenanceTier = 'A' | 'B' | 'C' | 'D';

export type MasteryStatus = 'untested' | 'gap' | 'partial' | 'strong';

/** 项目标识由 Interview profile 提供，代码不枚举具体项目。 */
export type ProjectSlug = string;

export interface ProvenanceEntry {
  id: string;
  projectSlug: ProjectSlug;
  pattern: string;
  tier: ProvenanceTier;
  label: string;
  rule: string;
}

export interface ClozeToken {
  text: string;
  kind: 'metric' | 'tradeoff' | 'keyword';
  provenance?: ProvenanceEntry;
}

export interface ScriptSegment {
  id: string;
  cueLabel: string;
  rawMarkdown: string;
  plainText: string;
  anchors: string[];
  clozeTokens: ClozeToken[];
}

export interface ScriptHook {
  hook: string;
  leadsTo: string;
  coreAnswer: string;
}

export interface HonestBoundary {
  gap: string;
  howToSay: string;
  improvement: string;
}

export interface CheatSheetBlock {
  metrics: string[];
  tradeoffs: string[];
  oneLineSummary: string;
  mainLine?: string;
}

export interface OralScript {
  id: string;
  projectSlug: ProjectSlug;
  projectTitle: string;
  variant: '60s' | '2min' | 'deep-dive';
  title: string;
  subtitle?: string;
  targetSeconds: number;
  pacingHint?: string;
  calibrations: string[];
  roleVerbs: string;
  segments: ScriptSegment[];
  hooks: ScriptHook[];
  honestBoundaries: HonestBoundary[];
  cheatSheet: CheatSheetBlock;
  sourceFile: string;
  docId?: string;
  isPlannedOnly?: boolean;
}

export interface ProjectOverview {
  slug: ProjectSlug;
  title: string;
  cvName: string;
  roleVerbs: string;
  cvMetricsSummary: string;
  sixtySecondPitch: string;
  oneLineClosing: string;
  dTierWarnings: string[];
  cheatSheet: CheatSheetBlock;
  hooks: ScriptHook[];
  honestBoundaries: HonestBoundary[];
  crossFaqRoutes: Array<{
    question: string;
    location: string;
  }>;
  sourceFiles: string[];
}

export type CardCategory =
  | 'project-followup'
  | 'baguwen'
  | 'fullstack'
  | 'interview'
  | 'hello-agents'
  | 'question-bank';

export interface HistoricalEvidence {
  weaknessSummary: string;
  lastTested?: string;
  nextRetest?: string;
  detailFeedbackMarkdown?: string;
}

export interface ReviewCard {
  id: string;
  category: CardCategory;
  projectSlug?: ProjectSlug;
  topic: string;
  subTopic?: string;
  tags: string[];
  question: string;
  followUpPrompt?: string;
  answerMarkdown: string;
  mermaidBlocks: string[];
  historicalEvidence?: HistoricalEvidence;
  seedStatus?: MasteryStatus;
  seedNextReview?: string;
  chapterId?: string;
  sourceFile: string;
  docId?: string;
}

export interface ChapterDoc {
  id: string;
  category: 'baguwen' | 'fullstack' | 'projects';
  title: string;
  subtitle?: string;
  sourceFile: string;
  docId?: string;
  markdown: string;
}

export interface RehearsalRun {
  id: string;
  scriptId: string;
  timestamp: string;
  durationSeconds: number;
  targetSeconds: number;
  mode: 'read' | 'skeleton' | 'cloze';
  checkedHooks: string[];
  hardSegmentIds: string[];
}

export interface ScriptProgress {
  scriptId: string;
  hardSegmentIds: string[];
  runs: RehearsalRun[];
}

export interface CardProgress {
  cardId: string;
  status: MasteryStatus;
  dueDate?: string;
  lastReviewedAt?: string;
  reviewCount: number;
  streak: number;
  sameDayRetry?: boolean;
  lastDurationSeconds?: number;
  notes?: string;
}

export interface InterviewReviewState {
  version: number;
  updatedAt: string;
  cards: Record<string, CardProgress>;
  scripts: Record<string, ScriptProgress>;
}

export interface MockSessionTurn {
  cardId: string;
  topic: string;
  question: string;
  userAnswer: string;
  durationSeconds: number;
  selfRating: MasteryStatus;
  aiReviewMarkdown?: string;
  aiCoachMarkdown?: string;
  aiFollowUps?: Array<{
    prompt: string;
    userReply: string;
    aiReply: string;
  }>;
}

export interface MockSession {
  id: string;
  preset: 'due-weak' | 'project-stress' | 'interview' | 'full-45min';
  title: string;
  startedAt: string;
  completedAt: string;
  totalSeconds: number;
  turns: MockSessionTurn[];
}

export interface StarStory {
  id: string;
  title: string;
  situational: string;
  task: string;
  action: string;
  result: string;
  reflection: string;
  /** 「适用追问」原始 Markdown，保留加粗、行内代码、链接、列表与表格标记。 */
  followUpMarkdown: string;
  scenes: string[];
  provenanceTier: ProvenanceTier;
  /** 原始 `**Provenance:**` 文本；缺省时为空串。 */
  provenanceRaw: string;
  sourceFile: string;
  docId?: string;
}

export interface StorySceneRow {
  storyTitle: string;
  scenes: string[];
}

export interface StoryBankCorpus {
  stories: StarStory[];
  sceneIndex: StorySceneRow[];
}

export interface StatedPriority {
  speaker: string;
  quote: string;
}

export type DebriefOutcome = 'pending' | 'pass' | 'reject' | 'unknown';

export interface InterviewDebriefSections {
  priorities: string;
  questions: string;
  gaps: string;
  nextSteps: string;
}

export interface InterviewDebrief {
  id: string;
  company: string;
  role: string;
  round: string;
  date: string;
  outcome: DebriefOutcome;
  inputSource: string;
  interviewerRole: string;
  statedPriorities: StatedPriority[];
  related: string[];
  sections: InterviewDebriefSections;
  bodyMarkdown: string;
  sourceFile: string;
  docId?: string;
}

export interface InterviewCorpusPayload {
  generatedAt: string;
  lanUrls: string[];
  provenanceCatalog: ProvenanceEntry[];
  profile: {
    configured: boolean;
    path: string;
    projectCount: number;
    provenanceCount: number;
    companyTags: string[];
  };
  projectOverviews: ProjectOverview[];
  scripts: OralScript[];
  cards: ReviewCard[];
  chapters: ChapterDoc[];
  stories: StarStory[];
  storySceneIndex: StorySceneRow[];
  debriefs: InterviewDebrief[];
  state: InterviewReviewState;
}
