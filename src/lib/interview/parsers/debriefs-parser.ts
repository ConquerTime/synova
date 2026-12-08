import fs from 'node:fs';
import path from 'node:path';
import type {
  DebriefOutcome,
  InterviewDebrief,
  InterviewDebriefSections,
  StatedPriority,
} from '../types';
import { relPathToDocId, splitByHeading, stripFrontmatter } from './markdown-utils';

export const DEBRIEFS_REL_DIR = 'self/interviews';

function asString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function asStringArray(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (!Array.isArray(value)) return [];
  return value.map(asString).filter(Boolean);
}

function isRealYmd(text: string): boolean {
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

/** YAML frontmatter 的日期可能被解析成 Date，也可能带时间或时区。统一还原为 YYYY-MM-DD，非法日期返回空串。 */
function asYmd(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const text = asString(value);
  const match = text.match(/\d{4}-\d{2}-\d{2}/);
  if (!match || !isRealYmd(match[0])) return '';
  return match[0];
}

/** 读取原始 frontmatter 里的 date 字面量，避免 YAML 把 2026-02-30 静默滚成 2026-03-02。 */
function readDateLiteral(raw: string): string {
  const block = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!block) return '';
  const line = block[1].match(/^\s*date\s*:\s*(.*?)\s*$/m);
  if (!line) return '';
  return line[1]
    .replace(/\s+#.*$/, '')
    .replace(/^["']|["']$/g, '')
    .trim();
}

function normalizeOutcome(value: unknown): DebriefOutcome {
  const raw = asString(value).toLowerCase();
  if (raw === 'pass' || raw === 'reject' || raw === 'pending') return raw;
  return 'unknown';
}

function normalizePriorities(value: unknown): StatedPriority[] {
  if (value === undefined || value === null) return [];
  const items = Array.isArray(value) ? value : [value];
  const priorities: StatedPriority[] = [];
  for (const item of items) {
    if (typeof item === 'string') {
      const quote = item.trim();
      if (quote) priorities.push({ speaker: '', quote });
      continue;
    }
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      const speaker = asString(record.speaker);
      const quote = asString(record.quote);
      if (speaker || quote) priorities.push({ speaker, quote });
    }
  }
  return priorities;
}

function pickSection(
  sections: ReturnType<typeof splitByHeading>,
  keywords: string[]
): string {
  const normalize = (text: string) => text.replace(/\s+/g, '');
  const hit = sections.find((section) =>
    keywords.some((keyword) => normalize(section.heading).includes(normalize(keyword)))
  );
  return hit?.body.trim() ?? '';
}

function parseSections(sections: ReturnType<typeof splitByHeading>): InterviewDebriefSections {
  return {
    priorities: pickSection(sections, ['面试官表露的优先级', '表露的优先级']),
    questions: pickSection(sections, ['真题与逐题自评', '真题']),
    gaps: pickSection(sections, ['新暴露的薄弱点', '题库更新']),
    nextSteps: pickSection(sections, ['下一轮', '后续行动']),
  };
}

function parseDebriefFile(kbRoot: string, fileName: string): InterviewDebrief | null {
  const filePath = path.join(/*turbopackIgnore: true*/ kbRoot, 'self', 'interviews', fileName);
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
  if (!raw.trim()) return null;

  const { content, data } = stripFrontmatter(raw);
  const sections = splitByHeading(content, 2);
  const id = fileName.replace(/\.md$/i, '');
  const dateFromName = fileName.match(/^(\d{4}-\d{2}-\d{2})-/)?.[1] ?? '';
  const dateLiteral = readDateLiteral(raw);
  const sourceFile = `${DEBRIEFS_REL_DIR}/${fileName}`;

  return {
    id,
    company: asString(data.company),
    role: asString(data.role),
    round: asString(data.round),
    date: asYmd(dateLiteral || data.date) || asYmd(dateFromName),
    outcome: normalizeOutcome(data.outcome),
    inputSource: asString(data.input_source),
    interviewerRole: asString(data.interviewer_role),
    statedPriorities: normalizePriorities(data.stated_priorities),
    related: asStringArray(data.related),
    sections: parseSections(sections),
    bodyMarkdown: content.trim(),
    sourceFile,
    docId: relPathToDocId(sourceFile),
  };
}

/**
 * 只读解析 self/interviews/*.md：YAML frontmatter + 关键 H2 节，按 date 倒序。
 * 目录缺失、文件残缺或字段为空时逐项降级，不抛错。
 */
export function parseDebriefsDirectory(kbRoot: string): InterviewDebrief[] {
  const dir = path.join(/*turbopackIgnore: true*/ kbRoot, 'self', 'interviews');
  if (!fs.existsSync(dir)) return [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const debriefs: InterviewDebrief[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.endsWith('.md')) continue;
    const debrief = parseDebriefFile(kbRoot, entry.name);
    if (debrief) debriefs.push(debrief);
  }

  debriefs.sort((a, b) => {
    if (a.date === b.date) return a.id.localeCompare(b.id);
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date < b.date ? 1 : -1;
  });

  return debriefs;
}