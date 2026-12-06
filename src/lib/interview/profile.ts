import fs from 'node:fs';
import path from 'node:path';
import type { CheatSheetBlock, ProvenanceEntry } from './types';

export const INTERVIEW_PROFILE_REL_PATH = 'self/projects/_interview-profile.json';

export interface InterviewProfileSections {
  pitch60?: string;
  pitch2min?: string;
  oneMin?: string;
  oral?: string;
  hooks?: string;
  followups?: string;
  boundaries?: string;
  closing?: string;
  modules?: string;
  deep?: string;
  memory?: string;
  preview?: string;
  cheatSheet?: string;
  resume?: string;
  crossFaq?: string;
  dWarnings?: string;
}

export interface InterviewProfileDeepDive {
  id: string;
  projectSlug: string;
  file: string;
  kind: 'timed-h2' | 'single-quote' | 'numbered-points' | 'h2-qa' | 'h3-cards';
  section?: string;
  headingPattern?: string;
  qaPattern?: string;
  cardsSection?: string;
  cardsPattern?: string;
  title: string;
  subtitle?: string;
  targetSeconds: number;
  variant?: 'deep-dive';
  calibrations?: string[];
}

export interface InterviewProfileStandaloneScript {
  id: string;
  projectSlug: string;
  title: string;
  subtitle?: string;
  targetSeconds: number;
  file: string;
  section: string;
  variant?: '60s' | '2min' | 'deep-dive';
  calibrations?: string[];
}

export interface InterviewProfileKnowledge {
  /** 默认面经文件（KB 相对路径）；未配置时按目录通用扫描。 */
  defaultInterviewFile?: string;
  /** 面经目录内需要跳过的文件名。 */
  excludeFiles?: string[];
  /** 面经题干中可识别的公司标签。 */
  companyTags?: string[];
  /** Hello-Agents 模拟题文件（KB 相对路径）；未配置时不生成该类卡片。 */
  helloAgentsMockFile?: string;
  /** 基线题库文件（KB 相对路径）；未配置时不生成题库卡片。 */
  questionBankFile?: string;
  /** 旧卡片 ID 的一次性迁移规则（正则 + replacement），仅私有 profile 使用。 */
  cardIdMigrations?: Array<{ pattern: string; replacement: string }>;
}

export interface InterviewProfileProject {
  slug: string;
  title: string;
  /** 可选/预留：当前解析由 sections 与 deepDives 驱动，缺省按 standard 处理。 */
  strategy: 'standard' | 'oral' | 'atlas';
  mainFile: string;
  overviewFile?: string;
  sections?: InterviewProfileSections;
  deepDives?: InterviewProfileDeepDive[];
  questionPrefixes?: string[];
  resumeLine?: {
    cvName?: string;
    roleVerbs?: string;
    cvMetrics?: string;
  };
  cheatSheet?: CheatSheetBlock;
  aliases?: string[];
}

export interface InterviewProfile {
  version?: number;
  projects: InterviewProfileProject[];
  provenance: ProvenanceEntry[];
  standaloneScripts?: InterviewProfileStandaloneScript[];
  knowledge?: InterviewProfileKnowledge;
}

export const EMPTY_INTERVIEW_PROFILE: InterviewProfile = {
  version: 1,
  projects: [],
  provenance: [],
  standaloneScripts: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function migrationArray(
  value: unknown
): Array<{ pattern: string; replacement: string }> | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: Array<{ pattern: string; replacement: string }> = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const pattern = stringValue(item.pattern);
    const replacement = stringValue(item.replacement);
    if (pattern && replacement) out.push({ pattern, replacement });
  }
  return out.length > 0 ? out : undefined;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
  return out.length > 0 ? out : undefined;
}

function cheatSheetValue(value: unknown): CheatSheetBlock | undefined {
  if (!isRecord(value)) return undefined;
  const metrics = stringArray(value.metrics) ?? [];
  const tradeoffs = stringArray(value.tradeoffs) ?? [];
  const oneLineSummary = stringValue(value.oneLineSummary) ?? '';
  const mainLine = stringValue(value.mainLine);
  if (metrics.length === 0 && tradeoffs.length === 0 && !oneLineSummary && !mainLine) {
    return undefined;
  }
  return { metrics, tradeoffs, oneLineSummary, ...(mainLine ? { mainLine } : {}) };
}

function normalizeDeepDive(
  value: unknown,
  projectSlug: string
): InterviewProfileDeepDive | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id);
  const file = stringValue(value.file);
  const kind = stringValue(value.kind);
  const title = stringValue(value.title);
  const targetSeconds = Number(value.targetSeconds);
  if (
    !id ||
    !file ||
    !title ||
    !kind ||
    !['timed-h2', 'single-quote', 'numbered-points', 'h2-qa', 'h3-cards'].includes(kind) ||
    !Number.isFinite(targetSeconds)
  ) {
    return null;
  }
  return {
    id,
    projectSlug,
    file,
    kind: kind as InterviewProfileDeepDive['kind'],
    section: stringValue(value.section),
    headingPattern: stringValue(value.headingPattern),
    qaPattern: stringValue(value.qaPattern),
    cardsSection: stringValue(value.cardsSection),
    cardsPattern: stringValue(value.cardsPattern),
    title,
    subtitle: stringValue(value.subtitle),
    targetSeconds,
    variant: value.variant === 'deep-dive' ? 'deep-dive' : undefined,
    calibrations: stringArray(value.calibrations),
  };
}

function normalizeProject(value: unknown): InterviewProfileProject | null {
  if (!isRecord(value)) return null;
  const slug = stringValue(value.slug);
  const title = stringValue(value.title);
  const mainFile = stringValue(value.mainFile);
  if (!slug || !title || !mainFile) {
    return null;
  }
  const strategyValue = stringValue(value.strategy);
  const strategy: InterviewProfileProject['strategy'] =
    strategyValue && ['standard', 'oral', 'atlas'].includes(strategyValue)
      ? (strategyValue as InterviewProfileProject['strategy'])
      : 'standard';

  const sectionsValue = isRecord(value.sections) ? value.sections : {};
  const sections: InterviewProfileSections = {
    pitch60: stringValue(sectionsValue.pitch60),
    pitch2min: stringValue(sectionsValue.pitch2min),
    oneMin: stringValue(sectionsValue.oneMin),
    oral: stringValue(sectionsValue.oral),
    hooks: stringValue(sectionsValue.hooks),
    followups: stringValue(sectionsValue.followups),
    boundaries: stringValue(sectionsValue.boundaries),
    closing: stringValue(sectionsValue.closing),
    modules: stringValue(sectionsValue.modules),
    deep: stringValue(sectionsValue.deep),
    memory: stringValue(sectionsValue.memory),
    preview: stringValue(sectionsValue.preview),
    cheatSheet: stringValue(sectionsValue.cheatSheet),
    resume: stringValue(sectionsValue.resume),
    crossFaq: stringValue(sectionsValue.crossFaq),
    dWarnings: stringValue(sectionsValue.dWarnings),
  };

  const resumeValue = isRecord(value.resumeLine) ? value.resumeLine : {};

  const deepDives = Array.isArray(value.deepDives)
    ? value.deepDives
        .map((item) => normalizeDeepDive(item, slug))
        .filter((item): item is InterviewProfileDeepDive => Boolean(item))
    : [];

  return {
    slug,
    title,
    strategy,
    mainFile,
    overviewFile: stringValue(value.overviewFile),
    sections,
    deepDives,
    questionPrefixes: stringArray(value.questionPrefixes),
    resumeLine: {
      cvName: stringValue(resumeValue.cvName),
      roleVerbs: stringValue(resumeValue.roleVerbs),
      cvMetrics: stringValue(resumeValue.cvMetrics),
    },
    cheatSheet: cheatSheetValue(value.cheatSheet),
    aliases: stringArray(value.aliases),
  };
}

function normalizeProvenance(value: unknown): ProvenanceEntry[] {
  if (!Array.isArray(value)) return [];
  const out: ProvenanceEntry[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const id = stringValue(item.id);
    const projectSlug = stringValue(item.projectSlug);
    const pattern = stringValue(item.pattern);
    const tier = stringValue(item.tier);
    const rule = stringValue(item.rule);
    if (!id || !projectSlug || !pattern || !rule) continue;
    if (!tier || !['A', 'B', 'C', 'D'].includes(tier)) continue;
    out.push({
      id,
      projectSlug,
      pattern,
      tier: tier as ProvenanceEntry['tier'],
      label: stringValue(item.label) ?? `${tier} 层`,
      rule,
    });
  }
  return out;
}

function normalizeStandaloneScripts(
  value: unknown
): InterviewProfileStandaloneScript[] {
  if (!Array.isArray(value)) return [];
  const out: InterviewProfileStandaloneScript[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const id = stringValue(item.id);
    const projectSlug = stringValue(item.projectSlug);
    const title = stringValue(item.title);
    const file = stringValue(item.file);
    const section = stringValue(item.section);
    const targetSeconds = Number(item.targetSeconds);
    if (!id || !projectSlug || !title || !file || !section || !Number.isFinite(targetSeconds)) {
      continue;
    }
    const variant = stringValue(item.variant);
    out.push({
      id,
      projectSlug,
      title,
      subtitle: stringValue(item.subtitle),
      targetSeconds,
      file,
      section,
      variant:
        variant === '60s' || variant === '2min' || variant === 'deep-dive'
          ? variant
          : 'deep-dive',
      calibrations: stringArray(item.calibrations),
    });
  }
  return out;
}

function normalizeKnowledge(value: unknown): InterviewProfileKnowledge | undefined {
  if (!isRecord(value)) return undefined;
  const knowledge: InterviewProfileKnowledge = {
    defaultInterviewFile: stringValue(value.defaultInterviewFile),
    excludeFiles: stringArray(value.excludeFiles),
    companyTags: stringArray(value.companyTags),
    helloAgentsMockFile: stringValue(value.helloAgentsMockFile),
    questionBankFile: stringValue(value.questionBankFile),
    cardIdMigrations: migrationArray(value.cardIdMigrations),
  };
  return Object.values(knowledge).some((item) => item !== undefined)
    ? knowledge
    : undefined;
}

/** 宽松解析：文件不存在/非法 JSON/缺字段时返回空 profile，不抛错。 */
export function parseInterviewProfile(raw: unknown): InterviewProfile {
  if (!isRecord(raw)) return { ...EMPTY_INTERVIEW_PROFILE };
  const projects = Array.isArray(raw.projects)
    ? raw.projects
        .map(normalizeProject)
        .filter((item): item is InterviewProfileProject => Boolean(item))
    : [];
  return {
    version: typeof raw.version === 'number' ? raw.version : 1,
    projects,
    provenance: normalizeProvenance(raw.provenance),
    standaloneScripts: normalizeStandaloneScripts(raw.standaloneScripts),
    knowledge: normalizeKnowledge(raw.knowledge),
  };
}

export function getInterviewProfile(kbRoot: string): InterviewProfile {
  const filePath = path.join(/*turbopackIgnore: true*/ kbRoot, INTERVIEW_PROFILE_REL_PATH);
  try {
    if (!fs.existsSync(filePath)) return { ...EMPTY_INTERVIEW_PROFILE };
    const raw = fs.readFileSync(filePath, 'utf8');
    return parseInterviewProfile(JSON.parse(raw));
  } catch {
    return { ...EMPTY_INTERVIEW_PROFILE };
  }
}

export function getInterviewProfilePath(kbRoot: string): string {
  return path.join(/*turbopackIgnore: true*/ kbRoot, INTERVIEW_PROFILE_REL_PATH);
}
