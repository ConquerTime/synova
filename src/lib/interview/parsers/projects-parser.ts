import fs from 'node:fs';
import path from 'node:path';
import type {
  CheatSheetBlock,
  ClozeToken,
  HonestBoundary,
  OralScript,
  ProjectOverview,
  ProjectSlug,
  ProvenanceEntry,
  ReviewCard,
  ScriptHook,
  ScriptSegment,
} from '../types';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import { findProvenanceMatches } from '../provenance-highlighter';
import type { InterviewProfile } from '../profile';
import {
  extractBlockquotes,
  extractBoldAnchors,
  parseMarkdownTables,
  relPathToDocId,
  splitByHeading,
  stripFrontmatter,
  stripMarkdownFormatting,
} from './markdown-utils';

function readBodyIfExists(filePath: string): string {
  if (!fs.existsSync(filePath)) return '';
  const raw = fs.readFileSync(filePath, 'utf8');
  return stripFrontmatter(raw).content;
}

function readProfileBody(kbRoot: string, relPath: string): string {
  const safePath = resolveSafeKbFile(kbRoot, relPath);
  return safePath ? readBodyIfExists(safePath) : '';
}

function safeRegex(pattern: string, flags = ''): RegExp | null {
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

function inferCueLabel(paragraph: string, index: number): string {
  const plain = stripMarkdownFormatting(paragraph);
  const firstMatch = plain.match(/^(第[一二三四五六七八九十]+[，、：:\s]*[^，。；：:]{2,20})/);
  if (firstMatch) {
    return firstMatch[1].replace(/[，、：:\s]+$/, '').slice(0, 20);
  }
  if (index === 0) return '开场定位';
  if (/^结果(?:上|就是)|^最后(?:是|，)|^这[四三两]块串起来|^这四块工作/.test(plain)) {
    return '结果与收尾';
  }
  if (/^我做的|^核心|^我负责/.test(plain)) {
    return '职责总览';
  }
  return `段落 ${index + 1}`;
}

function buildClozeTokens(
  rawParagraph: string,
  projectSlug: ProjectSlug,
  provenance: ProvenanceEntry[] = []
): ClozeToken[] {
  const plain = stripMarkdownFormatting(rawParagraph);
  const tokens: ClozeToken[] = [];
  const seen = new Set<string>();

  // 1. Provenance-tracked metrics first
  const provMatches = findProvenanceMatches(plain, projectSlug, provenance);
  for (const m of provMatches) {
    if (!seen.has(m.text)) {
      seen.add(m.text);
      tokens.push({
        text: m.text,
        kind: 'metric',
        provenance: m.entry,
      });
    }
  }

  // 2. Numeric tokens (with optional space before unit, e.g. "60 分钟") not yet covered
  const numRegex = /(?:[≤≥<>~]?\d+(?:\.\d+)?(?:\s*[+×÷/-]\s*\d+(?:\.\d+)?)?\s*(?:%|ms|s|KB|MB|px|次|条|个|类|层|天|秒|分钟|小时|种|路|份|步)?)/g;
  let numMatch: RegExpExecArray | null;
  while ((numMatch = numRegex.exec(plain)) !== null) {
    const val = numMatch[0].trim();
    if (val.length >= 2 && !/^\d+$/.test(val) && !seen.has(val)) {
      seen.add(val);
      tokens.push({ text: val, kind: 'metric' });
    }
  }

  // 3. Key bold phrases (anchor takeaways / tradeoffs), skipping leading "第一，..." section intros
  const anchors = extractBoldAnchors(rawParagraph);
  for (const anchor of anchors) {
    const clean = anchor.replace(/[：:，。]+$/, '').trim();
    if (/^第[一二三四五六七八九十]+[，、：:\s]/.test(clean)) continue;
    if (clean.length >= 3 && clean.length <= 24 && !seen.has(clean)) {
      seen.add(clean);
      tokens.push({
        text: clean,
        kind: /不|非|宁可|只|避免|降级|取舍|分离|幂等|锁/.test(clean) ? 'tradeoff' : 'keyword',
      });
    }
  }

  return tokens;
}

function paragraphsToSegments(
  paragraphs: string[],
  projectSlug: ProjectSlug,
  explicitLabels?: string[],
  provenance: ProvenanceEntry[] = []
): ScriptSegment[] {
  return paragraphs
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p, idx) => ({
      id: `${projectSlug}-seg-${idx + 1}`,
      cueLabel: explicitLabels?.[idx] ?? inferCueLabel(p, idx),
      rawMarkdown: p,
      plainText: stripMarkdownFormatting(p),
      anchors: extractBoldAnchors(p),
      clozeTokens: buildClozeTokens(p, projectSlug, provenance),
    }));
}

function parseHooksTable(md: string): ScriptHook[] {
  const tables = parseMarkdownTables(md);
  const hooks: ScriptHook[] = [];
  for (const t of tables) {
    const h0 = t.headers[0] ?? '';
    if (h0.includes('钩子')) {
      for (const row of t.rows) {
        const hook = (row[t.headers[0]] ?? '').replace(/^["“]|["”]$/g, '').trim();
        const leadsTo = (row[t.headers[1]] ?? '').trim();
        const coreAnswer = (row[t.headers[2]] ?? '').trim();
        if (hook) hooks.push({ hook, leadsTo, coreAnswer });
      }
    }
  }
  const optRegex = /^(?:备选|可选)[^：:]*[（(]([^）)]+)[）)][：:]\s*[“"「]?([^”"」\n]+)[”"」]?[——\-—]*(.*)$/gm;
  let m: RegExpExecArray | null;
  while ((m = optRegex.exec(md)) !== null) {
    hooks.push({
      hook: m[2].trim(),
      leadsTo: m[1].trim(),
      coreAnswer: m[3].replace(/^[—\-]+/, '').trim() || '参见专题深挖段落',
    });
  }
  return hooks;
}

function parseBoundariesFromSection(md: string): HonestBoundary[] {
  const tables = parseMarkdownTables(md);
  const boundaries: HonestBoundary[] = [];
  if (tables.length > 0 && tables[0].headers[0]?.includes('缺口')) {
    const h = tables[0].headers;
    for (const row of tables[0].rows) {
      const gap = (row[h[0]] ?? '').trim();
      const howToSay = (row[h[1]] ?? '').trim();
      const improvement = (row[h[2]] ?? '').trim();
      if (gap) boundaries.push({ gap, howToSay, improvement });
    }
    return boundaries;
  }

  const lines = md.split('\n');
  for (const line of lines) {
    const bulletMatch = line.match(/^\s*-\s+\*\*([^*]+)\*\*[：:]?\s*(.*)$/);
    if (bulletMatch) {
      const gap = bulletMatch[1].replace(/[：:]$/, '').trim();
      const rest = bulletMatch[2].trim();
      const splitIdx = rest.search(/[。；]/);
      boundaries.push({
        gap,
        howToSay: splitIdx > 0 ? rest.slice(0, splitIdx + 1) : rest,
        improvement: splitIdx > 0 ? rest.slice(splitIdx + 1).trim() : '',
      });
    }
  }
  return boundaries;
}

function parseFollowUpTables(
  md: string,
  projectSlug: ProjectSlug,
  sourceFile: string,
  subTopicPrefix?: string
): ReviewCard[] {
  const cards: ReviewCard[] = [];
  const docId = relPathToDocId(sourceFile);
  const subSections = splitByHeading(md, 3);
  const targets =
    subSections.length > 0
      ? subSections.map((s) => ({ sub: s.heading, body: s.body }))
      : [{ sub: subTopicPrefix ?? '项目追问', body: md }];

  let counter = 0;
  for (const target of targets) {
    const tables = parseMarkdownTables(target.body);
    for (const t of tables) {
      if (t.headers.length < 2) continue;
      if (!t.headers[0].includes('追问')) continue;
      for (const row of t.rows) {
        const q = (row[t.headers[0]] ?? '').trim();
        const a = (row[t.headers[1]] ?? '').trim();
        if (!q || !a) continue;
        counter++;
        cards.push({
          id: `PROJ:${projectSlug}:followup:${counter}`,
          category: 'project-followup',
          projectSlug,
          topic: `${projectSlug.toUpperCase()} · ${target.sub}`,
          subTopic: target.sub,
          tags: [projectSlug, target.sub],
          question: q,
          answerMarkdown: a,
          mermaidBlocks: [],
          sourceFile,
          docId,
        });
      }
    }
  }
  return cards;
}

function parseBulletListByPrefix(md: string, prefixKeyword: string): string[] {
  const lines = md.split('\n');
  const out: string[] = [];
  let capturing = false;
  for (const line of lines) {
    if (line.includes(prefixKeyword)) {
      capturing = true;
      const inline = line.replace(new RegExp(`^.*\\*\\*${prefixKeyword}[^*]*\\*\\*[：:]?\\s*`), '').trim();
      if (inline && !line.trim().endsWith('：') && !line.trim().endsWith(':')) {
        out.push(inline);
        capturing = false;
      }
      continue;
    }
    if (capturing) {
      if (/^\s*(?:-|\d+\.)\s+/.test(line)) {
        out.push(line.replace(/^\s*(?:-|\d+\.)\s+/, '').trim());
      } else if (line.trim() === '' || line.startsWith('**') || line.startsWith('#')) {
        if (out.length > 0) capturing = false;
      }
    }
  }
  return out;
}

export interface ProjectsParseResult {
  projectOverviews: ProjectOverview[];
  scripts: OralScript[];
  cards: ReviewCard[];
}

function firstQuote(md: string): string {
  return extractBlockquotes(md)[0] ?? '';
}

function findSection(
  sections: Array<{ heading: string; body: string }>,
  needle?: string
): { heading: string; body: string } | null {
  if (!needle) return null;
  return sections.find((section) => section.heading.includes(needle)) ?? null;
}

function matchesProject(
  text: string,
  project: InterviewProfile['projects'][number]
): boolean {
  if (text.includes(project.title)) return true;
  return (project.aliases ?? []).some((alias) => text.includes(alias));
}

function parseResumeLine(
  overviewH2: Array<{ heading: string; body: string }>,
  project: InterviewProfile['projects'][number]
): { cvName: string; roleVerbs: string; cvMetrics: string } {
  if (project.resumeLine?.cvName || project.resumeLine?.roleVerbs) {
    return {
      cvName: project.resumeLine.cvName ?? project.title,
      roleVerbs: project.resumeLine.roleVerbs ?? '',
      cvMetrics: project.resumeLine.cvMetrics ?? '',
    };
  }
  const section = findSection(overviewH2, project.sections?.resume ?? '当前简历口径');
  const table = section ? parseMarkdownTables(section.body)[0] : undefined;
  for (const row of table?.rows ?? []) {
    if (!matchesProject(row['项目'] ?? '', project)) continue;
    return {
      cvName: row['项目'] ?? project.title,
      roleVerbs: row['职责动作'] ?? row['简历里的角色动词'] ?? '',
      cvMetrics: row['量化结果'] ?? row['简历里的数字'] ?? '',
    };
  }
  return { cvName: project.title, roleVerbs: '', cvMetrics: '' };
}

function parseDWarningLines(
  overviewH2: Array<{ heading: string; body: string }>,
  project: InterviewProfile['projects'][number]
): string[] {
  const section = findSection(overviewH2, project.sections?.dWarnings ?? '数字口径分层');
  if (!section) return [];
  return section.body
    .split('\n')
    .filter((line) => line.trim().startsWith('-') && matchesProject(line, project))
    .map((line) => line.replace(/^\s*-\s*/, '').trim());
}

function parseCrossFaq(
  overviewH2: Array<{ heading: string; body: string }>,
  project: InterviewProfile['projects'][number]
): Array<{ question: string; location: string }> {
  const section = findSection(overviewH2, project.sections?.crossFaq ?? '跨项目高频追问');
  const routes: Array<{ question: string; location: string }> = [];
  for (const table of section ? parseMarkdownTables(section.body) : []) {
    for (const row of table.rows) {
      if (!matchesProject(row['项目'] ?? '', project)) continue;
      routes.push({ question: row['追问'] ?? '', location: row['位置'] ?? '' });
    }
  }
  return routes;
}

function parseCheatSheetFromSection(
  body: string,
  fallbackSummary: string
): CheatSheetBlock {
  const tradeoffs = parseMarkdownTables(body).flatMap((table) =>
    table.rows
      .map((row) => {
        const q = (row['面试官问'] ?? '').trim();
        const a = (row['一句话答'] ?? '').trim();
        return q && a ? `${q} → ${a}` : '';
      })
      .filter(Boolean)
  );
  const metrics = parseBulletListByPrefix(body, '数字');
  const tradeoffBullets = parseBulletListByPrefix(body, '取舍');
  const oneLineSummary =
    parseBulletListByPrefix(body, '一句收尾')[0] ?? fallbackSummary;
  const mainLine = parseBulletListByPrefix(body, '一条主线')[0] ?? '';
  return {
    metrics,
    tradeoffs: [...tradeoffs, ...tradeoffBullets],
    oneLineSummary,
    ...(mainLine ? { mainLine } : {}),
  };
}

function h3Cards(
  body: string,
  project: InterviewProfile['projects'][number],
  sourceFile: string,
  topicSuffix = '模块深挖'
): ReviewCard[] {
  const docId = relPathToDocId(sourceFile);
  return splitByHeading(body, 3).map((section) => ({
    id: `PROJ:${project.slug}:${topicSuffix}:${section.heading}`,
    category: 'project-followup',
    projectSlug: project.slug,
    topic: `${project.title} · ${topicSuffix}`,
    subTopic: section.heading,
    tags: [project.slug, topicSuffix],
    question: `请深入展开「${project.title}」的【${section.heading}】架构设计与工程难点`,
    answerMarkdown: section.body,
    mermaidBlocks: [],
    sourceFile,
    docId,
  }));
}

function regexCards(
  md: string,
  pattern: string | undefined,
  project: InterviewProfile['projects'][number],
  sourceFile: string,
  topicSuffix: string
): ReviewCard[] {
  if (!pattern) return [];
  const docId = relPathToDocId(sourceFile);
  const cards: ReviewCard[] = [];
  const regex = safeRegex(pattern, 'g');
  if (!regex) return [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(md)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    const question = (match[1] ?? '').trim();
    const answer = (match[2] ?? '').trim();
    if (!question || !answer) continue;
    cards.push({
      id: `PROJ:${project.slug}:${topicSuffix}:${cards.length + 1}`,
      category: 'project-followup',
      projectSlug: project.slug,
      topic: `${project.title} · ${topicSuffix}`,
      subTopic: question.slice(0, 24),
      tags: [project.slug, topicSuffix],
      question,
      answerMarkdown: answer,
      mermaidBlocks: [],
      sourceFile,
      docId,
    });
  }
  return cards;
}

function projectScript(params: {
  id: string;
  variant: OralScript['variant'];
  project: InterviewProfile['projects'][number];
  title: string;
  subtitle?: string;
  targetSeconds: number;
  paragraphs: string[];
  labels?: string[];
  sourceFile: string;
  roleVerbs: string;
  calibrations?: string[];
  hooks: ScriptHook[];
  honestBoundaries: HonestBoundary[];
  cheatSheet: CheatSheetBlock;
  provenance: ProvenanceEntry[];
}): OralScript {
  return {
    id: params.id,
    projectSlug: params.project.slug,
    projectTitle: params.project.title,
    variant: params.variant,
    title: params.title,
    subtitle: params.subtitle,
    targetSeconds: params.targetSeconds,
    calibrations: params.calibrations ?? [],
    roleVerbs: params.roleVerbs,
    segments: paragraphsToSegments(
      params.paragraphs,
      params.project.slug,
      params.labels,
      params.provenance
    ),
    hooks: params.hooks,
    honestBoundaries: params.honestBoundaries,
    cheatSheet: params.cheatSheet,
    sourceFile: params.sourceFile,
    docId: relPathToDocId(params.sourceFile),
  };
}

function deepDiveScriptsAndCards(
  kbRoot: string,
  project: InterviewProfile['projects'][number],
  provenance: ProvenanceEntry[],
  roleVerbs: string,
  hooks: ScriptHook[],
  boundaries: HonestBoundary[],
  cheatSheet: CheatSheetBlock
): { scripts: OralScript[]; cards: ReviewCard[] } {
  const scripts: OralScript[] = [];
  const cards: ReviewCard[] = [];

  for (const dd of project.deepDives ?? []) {
    const raw = readProfileBody(kbRoot, dd.file);
    if (!raw) continue;
    const h2 = splitByHeading(raw, 2);
    const base = {
      id: dd.id,
      variant: (dd.variant ?? 'deep-dive') as OralScript['variant'],
      project,
      title: dd.title,
      subtitle: dd.subtitle,
      targetSeconds: dd.targetSeconds,
      sourceFile: dd.file,
      roleVerbs,
      calibrations: dd.calibrations,
      hooks,
      honestBoundaries: boundaries,
      cheatSheet,
      provenance,
    };

    if (dd.kind === 'timed-h2') {
      const pattern = safeRegex(dd.headingPattern ?? '^\\d+\\.') ?? /^\d+\./;
      const sections = h2.filter((section) => pattern.test(section.heading));
      if (sections.length > 0) {
        scripts.push(
          projectScript({
            ...base,
            paragraphs: sections.map((section) => section.body),
            labels: sections.map((section) => section.heading),
          })
        );
      }
      cards.push(...regexCards(raw, dd.qaPattern, project, dd.file, 'deep'));
    } else if (dd.kind === 'single-quote') {
      const section = findSection(h2, dd.section);
      if (section) {
        scripts.push(
          projectScript({
            ...base,
            paragraphs: [firstQuote(section.body) || section.body],
          })
        );
      }
      if (dd.cardsSection) {
        const cardsSection = findSection(h2, dd.cardsSection);
        if (cardsSection) {
          cards.push(
            ...regexCards(cardsSection.body, dd.cardsPattern, project, dd.file, 'deep')
          );
        }
      }
    } else if (dd.kind === 'numbered-points') {
      const section = findSection(h2, dd.section);
      if (section) {
        cards.push(
          ...regexCards(section.body, dd.cardsPattern, project, dd.file, 'deep')
        );
      }
    } else if (dd.kind === 'h2-qa') {
      const pattern = safeRegex(dd.headingPattern ?? '^\\d+\\.') ?? /^\d+\./;
      const sections = h2.filter((section) => pattern.test(section.heading));
      if (sections.length > 0) {
        scripts.push(
          projectScript({
            ...base,
            paragraphs: sections.map((section) => section.body),
            labels: sections.map((section) => section.heading),
          })
        );
      }
      cards.push(...regexCards(raw, dd.qaPattern, project, dd.file, 'deep'));
    } else if (dd.kind === 'h3-cards') {
      const section = findSection(h2, dd.section);
      if (section) {
        cards.push(...h3Cards(section.body, project, dd.file, dd.title));
      }
    }
  }

  return { scripts, cards };
}

function standaloneScript(
  kbRoot: string,
  profile: InterviewProfile,
  entry: NonNullable<InterviewProfile['standaloneScripts']>[number]
): OralScript | null {
  const raw = readProfileBody(kbRoot, entry.file);
  if (!raw) return null;
  const section = findSection(splitByHeading(raw, 2), entry.section);
  if (!section) return null;
  const quote = firstQuote(section.body);
  const paragraphs = quote ? [quote] : section.body.split(/\n\s*\n/).filter(Boolean);
  return {
    id: entry.id,
    projectSlug: entry.projectSlug,
    projectTitle: entry.title,
    variant: entry.variant ?? 'deep-dive',
    title: entry.title,
    subtitle: entry.subtitle,
    targetSeconds: entry.targetSeconds,
    calibrations: entry.calibrations ?? [],
    roleVerbs: '',
    segments: paragraphsToSegments(paragraphs, entry.projectSlug, undefined, profile.provenance),
    hooks: [],
    honestBoundaries: [],
    cheatSheet: { metrics: [], tradeoffs: [], oneLineSummary: '' },
    sourceFile: entry.file,
    docId: relPathToDocId(entry.file),
  };
}

/** Profile-driven parser: no project data is hardcoded in runtime code. */
export function parseProjectsDirectory(
  kbRoot: string,
  profile: InterviewProfile
): ProjectsParseResult {
  const scripts: OralScript[] = [];
  const cards: ReviewCard[] = [];
  const projectOverviews: ProjectOverview[] = [];

  for (const project of profile.projects) {
    const sections = project.sections ?? {};
    const main = readProfileBody(kbRoot, project.mainFile);
    const overviewPath = project.overviewFile
      ? resolveSafeKbFile(kbRoot, project.overviewFile)
      : null;
    const overviewExists = Boolean(overviewPath);
    const overview = overviewPath ? readBodyIfExists(overviewPath) : '';
    if (!main && !overview) continue;

    const mainH2 = splitByHeading(main, 2);
    const overviewH2 = splitByHeading(overview, 2);
    const oralSection = findSection(mainH2, sections.oral);
    const oralH3 = oralSection ? splitByHeading(oralSection.body, 3) : [];
    const findProjectSection = (needle?: string) =>
      findSection(oralH3, needle) ?? findSection(mainH2, needle);
    const sectionBody = (needle?: string) => findProjectSection(needle)?.body ?? '';

    const resumeLine = parseResumeLine(overviewH2, project);
    const pitch60Section = findSection(overviewH2, sections.pitch60 ?? '60 秒');
    let pitch60 = '';
    if (pitch60Section) {
      const h3 = splitByHeading(pitch60Section.body, 3).find((section) =>
        matchesProject(section.heading, project)
      );
      pitch60 = firstQuote(h3?.body ?? pitch60Section.body);
    }
    const pitch2min = firstQuote(sectionBody(sections.pitch2min ?? '两分钟主线稿'));
    const oneMin = firstQuote(sectionBody(sections.oneMin));
    const hooks = parseHooksTable(sectionBody(sections.hooks));
    const boundaries = parseBoundariesFromSection(sectionBody(sections.boundaries));
    const closing = firstQuote(sectionBody(sections.closing));
    const cheatSheet =
      project.cheatSheet ??
      parseCheatSheetFromSection(sectionBody(sections.cheatSheet), closing);

    cards.push(...parseFollowUpTables(sectionBody(sections.followups), project.slug, project.mainFile));

    const modulesSection = findProjectSection(sections.modules);
    if (modulesSection) {
      cards.push(...h3Cards(modulesSection.body, project, project.mainFile, '模块深挖'));
    }

    for (const deepHeading of [sections.memory, sections.preview, sections.deep]) {
      const section = findSection(mainH2, deepHeading);
      if (!section) continue;
      for (const sub of splitByHeading(section.body, 3)) {
        if (sub.heading.includes('取舍与钩子') || sub.heading.includes('诚实边界')) continue;
        cards.push({
          id: `PROJ:${project.slug}:deep:${sub.heading}`,
          category: 'project-followup',
          projectSlug: project.slug,
          topic: `${project.title} · 深挖`,
          subTopic: sub.heading,
          tags: [project.slug, '专题深挖'],
          question: `请深挖「${project.title}」的「${sub.heading}」实现机制与取舍`,
          answerMarkdown: sub.body,
          mermaidBlocks: [],
          sourceFile: project.mainFile,
          docId: relPathToDocId(project.mainFile),
        });
      }
    }

    const deep = deepDiveScriptsAndCards(
      kbRoot,
      project,
      profile.provenance,
      resumeLine.roleVerbs,
      hooks,
      boundaries,
      cheatSheet
    );
    scripts.push(...deep.scripts);
    cards.push(...deep.cards);

    {
      if (pitch60) {
        scripts.push(
          projectScript({
            id: `${project.slug}-60s`,
            variant: '60s',
            project,
            title: '60 秒电梯压缩版',
            subtitle: '60 秒口述稿',
            targetSeconds: 60,
            paragraphs: [pitch60],
            labels: ['60秒精华'],
            sourceFile: project.overviewFile ?? project.mainFile,
            roleVerbs: resumeLine.roleVerbs,
            hooks,
            honestBoundaries: boundaries,
            cheatSheet,
            provenance: profile.provenance,
          })
        );
      }
      if (pitch2min) {
        scripts.push(
          projectScript({
            id: `${project.slug}-2min`,
            variant: '2min',
            project,
            title: '两分钟主线稿',
            subtitle: '两分钟口述稿',
            targetSeconds: 120,
            paragraphs: pitch2min.split(/\n\s*\n/).filter(Boolean),
            sourceFile: project.mainFile,
            roleVerbs: resumeLine.roleVerbs,
            hooks,
            honestBoundaries: boundaries,
            cheatSheet,
            provenance: profile.provenance,
          })
        );
      }
      if (oneMin) {
        scripts.push(
          projectScript({
            id: `${project.slug}-1min-walkthrough`,
            variant: '60s',
            project,
            title: '1 分钟极简稿',
            subtitle: '1 分钟口述稿',
            targetSeconds: 60,
            paragraphs: [oneMin],
            labels: ['1分钟主线'],
            sourceFile: project.mainFile,
            roleVerbs: resumeLine.roleVerbs,
            hooks,
            honestBoundaries: boundaries,
            cheatSheet,
            provenance: profile.provenance,
          })
        );
      }
    }

    if (project.overviewFile && overviewExists && (pitch60 || pitch2min)) {
      const sourceFiles = Array.from(
        new Set([
          project.overviewFile,
          project.mainFile,
          ...(project.deepDives ?? []).map((item) => item.file),
        ])
      );
      projectOverviews.push({
        slug: project.slug,
        title: project.title,
        cvName: resumeLine.cvName,
        roleVerbs: resumeLine.roleVerbs,
        cvMetricsSummary: resumeLine.cvMetrics,
        sixtySecondPitch: pitch60,
        oneLineClosing: closing || cheatSheet.oneLineSummary,
        dTierWarnings: parseDWarningLines(overviewH2, project),
        cheatSheet,
        hooks,
        honestBoundaries: boundaries,
        crossFaqRoutes: parseCrossFaq(overviewH2, project),
        sourceFiles,
      });
    }
  }

  for (const entry of profile.standaloneScripts ?? []) {
    const script = standaloneScript(kbRoot, profile, entry);
    if (script) scripts.push(script);
  }

  return { projectOverviews, scripts, cards };
}
