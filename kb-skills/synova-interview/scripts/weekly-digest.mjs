#!/usr/bin/env node
/**
 * weekly-digest.mjs — 零 LLM、只读的面试复盘周报汇总。
 *
 * 扫描 <kb>/self/interviews/*.md，在指定时间窗内汇总：
 *   - 真实面试场次与 outcome 分布
 *   - 每场的公司、岗位、轮次、日期
 *   - stated_priorities（frontmatter 原话，或固定 H2 节）
 *   - 复发缺口（`## 新暴露的薄弱点 / 题库更新` 的条目）
 *   - 待补故事（`## 可沉淀或待补的新故事` 的条目）
 *
 * 跳过练习/模拟记录与没有有效日期的文件。目录缺失或窗口内无记录时输出
 * 空摘要并以 0 退出。只读，不修改任何文件；零外部依赖。
 *
 * 用法见 --help。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = `weekly-digest.mjs — 零 LLM 面试复盘周报（只读）

用法：
  node weekly-digest.mjs [--kb <path>] [--days <n>] [--since YYYY-MM-DD] [--json]

选项：
  --kb <path>            知识库根目录（默认：当前工作目录）
  --days <n>             最近 n 天（默认 7；范围 1~3660）
  --since YYYY-MM-DD     起始日期（优先于 --days，窗口为 since ~ 今天）
  --json                 输出结构化 JSON
  -h, --help             显示本帮助

读取：
  <kb>/self/interviews/*.md

跳过：
  practice: true / input_source: practice|mock / kind: practice|mock /
  source: practice|mock / 没有有效日期且文件名不是 YYYY-MM-DD-... 的文件

本脚本不修改任何文件。`;

const DEFAULT_DAYS = 7;
const MAX_DAYS = 3660;

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseArgs(argv = []) {
  const opts = {
    kb: process.cwd(),
    days: undefined,
    since: undefined,
    json: false,
    help: false,
    error: null,
  };
  const errors = [];

  const takeValue = (index, flag) => {
    const value = argv[index + 1];
    if (!value) errors.push(`${flag} 需要值`);
    return value;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--kb') {
      const value = takeValue(i, '--kb');
      if (value) {
        opts.kb = path.resolve(value);
        i += 1;
      }
    } else if (arg.startsWith('--kb=')) {
      const value = arg.slice('--kb='.length);
      if (!value) errors.push('--kb 需要路径');
      else opts.kb = path.resolve(value);
    } else if (arg === '--days') {
      const value = takeValue(i, '--days');
      if (value) {
        const parsed = parseDays(value);
        if (parsed.error) errors.push(parsed.error);
        else opts.days = parsed.value;
        i += 1;
      }
    } else if (arg.startsWith('--days=')) {
      const parsed = parseDays(arg.slice('--days='.length));
      if (parsed.error) errors.push(parsed.error);
      else opts.days = parsed.value;
    } else if (arg === '--since') {
      const value = takeValue(i, '--since');
      if (value) {
        const parsed = parseSince(value);
        if (parsed.error) errors.push(parsed.error);
        else opts.since = parsed.value;
        i += 1;
      }
    } else if (arg.startsWith('--since=')) {
      const parsed = parseSince(arg.slice('--since='.length));
      if (parsed.error) errors.push(parsed.error);
      else opts.since = parsed.value;
    } else {
      errors.push(`未知参数：${arg}`);
    }
  }

  if (errors.length > 0) opts.error = errors.join('；');
  return opts;
}

function parseDays(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > MAX_DAYS) {
    return { error: `--days 需要 1~${MAX_DAYS} 的整数` };
  }
  return { value: number };
}

function parseSince(value) {
  if (!isValidDate(value)) return { error: '--since 需要 YYYY-MM-DD' };
  return { value };
}

function asString(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function splitFlowList(inner) {
  const parts = [];
  let current = '';
  let quote = null;
  for (const ch of inner) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function parseScalar(raw) {
  let value = String(raw ?? '').trim();
  if (!value) return '';
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlowList(inner).map((item) => parseScalar(item));
  }
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    const quote = value[0];
    value = value.slice(1, -1);
    if (quote === '"') {
      value = value
        .replace(/\\"/g, '"')
        .replace(/\\n/g, '\n')
        .replace(/\\\\/g, '\\');
    } else {
      value = value.replace(/''/g, "'");
    }
    return value;
  }
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  return value;
}

/**
 * 轻量 YAML frontmatter 子集：标量、引号字符串、flow 列表、块列表、
 * 块列表中的简单对象。日期保持字符串，不做 YAML 时间类型转换。
 */
export function parseFrontmatter(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/);
  if (!match) return { data: null, body: normalized, hasFrontmatter: false };

  const lines = match[1].split('\n');
  const data = {};
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) {
      i += 1;
      continue;
    }
    if (/^\s/.test(line)) {
      i += 1;
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (!kv) {
      i += 1;
      continue;
    }
    const key = kv[1];
    const rest = kv[2].trim();
    if (rest !== '') {
      data[key] = parseScalar(rest);
      i += 1;
      continue;
    }

    i += 1;
    const items = [];
    let nested = null;
    while (i < lines.length) {
      const current = lines[i];
      if (!current.trim()) {
        i += 1;
        continue;
      }
      if (current.trim().startsWith('#')) {
        i += 1;
        continue;
      }
      if (!/^\s/.test(current)) break;
      const trimmed = current.trim();

      if (trimmed.startsWith('- ')) {
        const content = trimmed.slice(2).trim();
        const objectMatch = content.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
        if (objectMatch) {
          const item = { [objectMatch[1]]: parseScalar(objectMatch[2]) };
          i += 1;
          while (i < lines.length && /^\s{2,}[A-Za-z0-9_.-]+\s*:/.test(lines[i])) {
            const sub = lines[i].trim().match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
            if (sub) item[sub[1]] = parseScalar(sub[2]);
            i += 1;
          }
          items.push(item);
        } else {
          items.push(parseScalar(content));
          i += 1;
        }
      } else {
        const sub = trimmed.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
        if (sub) {
          if (!nested) nested = {};
          nested[sub[1]] = parseScalar(sub[2]);
        }
        i += 1;
      }
    }
    data[key] = items.length > 0 ? items : nested ?? [];
  }

  return { data, body: match[2] ?? '', hasFrontmatter: true };
}

function normalizeDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = asString(value);
  return isValidDate(text) ? text : null;
}

function normalizeOutcome(value) {
  const raw = asString(value).toLowerCase();
  if (raw === 'pass' || raw === 'reject' || raw === 'pending') return raw;
  return 'unknown';
}

function stripQuotes(text) {
  let value = String(text ?? '').trim();
  const pairs = [
    ['「', '」'],
    ['『', '』'],
    ['“', '”'],
    ['"', '"'],
    ["'", "'"],
  ];
  for (const [open, close] of pairs) {
    if (
      value.startsWith(open) &&
      value.endsWith(close) &&
      value.length >= open.length + close.length + 1
    ) {
      value = value.slice(open.length, value.length - close.length).trim();
      break;
    }
  }
  return value;
}

function cleanMarkdown(text) {
  return String(text ?? '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePriorities(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const quote = stripQuotes(item);
      if (quote) out.push({ speaker: '', quote });
    } else if (item && typeof item === 'object') {
      const quote = stripQuotes(asString(item.quote));
      if (quote) out.push({ speaker: asString(item.speaker), quote });
    }
  }
  return out;
}

function extractBullets(text) {
  const out = [];
  for (const raw of String(text ?? '').split('\n')) {
    const match = raw.match(/^\s*(?:[-*+]|\d+\.)\s+(.+?)\s*$/);
    if (!match) continue;
    let item = cleanMarkdown(match[1]);
    item = item.replace(/^[🔴🟡✅]\s*/, '').replace(/^\[[ xX]\]\s*/, '').trim();
    if (item) out.push(item);
  }
  return out;
}

function splitSections(body) {
  const lines = String(body ?? '').replace(/\r\n/g, '\n').split('\n');
  const sections = [];
  let current = null;
  let buffer = [];
  const flush = () => {
    if (current !== null) sections.push({ heading: current, body: buffer.join('\n') });
    buffer = [];
  };
  for (const line of lines) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      flush();
      current = heading[1].trim();
      continue;
    }
    if (current !== null) buffer.push(line);
  }
  flush();

  const result = { priorities: '', gaps: '', stories: '' };
  for (const section of sections) {
    if (/面试官表露的优先级|priorit/i.test(section.heading)) {
      result.priorities += `${section.body}\n`;
    } else if (/薄弱点|题库更新|gap/i.test(section.heading)) {
      result.gaps += `${section.body}\n`;
    } else if (/新故事|待补|stor/i.test(section.heading)) {
      result.stories += `${section.body}\n`;
    }
  }
  return result;
}

function parsePrioritiesSection(text) {
  const out = [];
  for (const raw of String(text ?? '').split('\n')) {
    const match = raw.match(/^\s*(?:[-*+]|\d+\.)\s+(.+?)\s*$/);
    if (!match) continue;
    let line = match[1].trim();
    let speaker = '';

    const bold = line.match(/^\*\*(.+?)\*\*\s*[：:]\s*(.*)$/);
    if (bold) {
      speaker = cleanMarkdown(bold[1]);
      line = bold[2];
    } else {
      const plain = line.match(/^([^：:]{1,24})\s*[：:]\s*(.+)$/);
      if (plain && !/^https?$/i.test(plain[1])) {
        speaker = cleanMarkdown(plain[1]);
        line = plain[2];
      }
    }

    const quote = stripQuotes(cleanMarkdown(line));
    if (quote) out.push({ speaker, quote });
  }
  return out;
}

function isPracticeSession(data, inputSource) {
  const kind = asString(data.kind).toLowerCase();
  const source = asString(data.source).toLowerCase();
  const practiceFlag =
    data.practice === true || asString(data.practice).toLowerCase() === 'true';
  const mockFlag = data.mock === true || asString(data.mock).toLowerCase() === 'true';
  return (
    practiceFlag ||
    mockFlag ||
    kind === 'practice' ||
    kind === 'mock' ||
    source === 'practice' ||
    source === 'mock' ||
    inputSource === 'practice' ||
    inputSource === 'mock'
  );
}

/**
 * 解析一份复盘文件。返回 { ok: true, session } 或 { ok: false, reason }。
 * 没有 frontmatter 的文件返回 no-frontmatter；练习记录返回 practice-session。
 * 日期可以缺失，由 loadSessions() 用文件名日期兜底。
 */
export function parseSessionFile(content) {
  const { data, body, hasFrontmatter } = parseFrontmatter(content);
  if (!hasFrontmatter || !data) return { ok: false, reason: 'no-frontmatter' };

  const inputSource = asString(data.input_source).toLowerCase();
  if (isPracticeSession(data, inputSource)) {
    return { ok: false, reason: 'practice-session' };
  }

  const session = {
    company: asString(data.company),
    role: asString(data.role),
    round: asString(data.round),
    date: normalizeDate(data.date),
    outcome: normalizeOutcome(data.outcome),
    inputSource,
    interviewerRole: asString(data.interviewer_role),
    statedPriorities: normalizePriorities(data.stated_priorities),
    gaps: [],
    pendingStories: [],
  };

  const sections = splitSections(body);
  if (session.statedPriorities.length === 0) {
    session.statedPriorities = parsePrioritiesSection(sections.priorities);
  }
  session.gaps = extractBullets(sections.gaps);
  session.pendingStories = extractBullets(sections.stories);

  return { ok: true, session };
}

export function loadSessions(kbRoot) {
  const dir = path.join(kbRoot, 'self', 'interviews');
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return { sessions: [], skipped: [], missingDir: true };
  }

  const sessions = [];
  const skipped = [];
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
    .filter((entry) => entry.name.toLowerCase() !== 'readme.md')
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of files) {
    const file = path.join(dir, entry.name);
    let content;
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      skipped.push({ file: entry.name, reason: 'unreadable' });
      continue;
    }
    const parsed = parseSessionFile(content);
    if (!parsed.ok) {
      skipped.push({ file: entry.name, reason: parsed.reason });
      continue;
    }
    const filenameDate = entry.name.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
    const date = parsed.session.date ?? (isValidDate(filenameDate) ? filenameDate : null);
    if (!date) {
      skipped.push({ file: entry.name, reason: 'invalid-date' });
      continue;
    }
    sessions.push({ ...parsed.session, date, file: entry.name });
  }

  return { sessions, skipped, missingDir: false };
}

export function localToday(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(dateStr, delta) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  const start = new Date(`${from}T00:00:00Z`).getTime();
  const end = new Date(`${to}T00:00:00Z`).getTime();
  return Math.round((end - start) / 86400000);
}

export function computeWindow({ since, days, now = new Date() } = {}) {
  const today = localToday(now);
  if (since) {
    if (!isValidDate(since)) throw new Error('--since 需要 YYYY-MM-DD');
    const span = daysBetween(since, today) + 1;
    return { from: since, to: today, days: Math.max(0, span), since: true };
  }
  const count = days ?? DEFAULT_DAYS;
  if (!Number.isInteger(count) || count < 1 || count > MAX_DAYS) {
    throw new Error(`--days 需要 1~${MAX_DAYS} 的整数`);
  }
  return { from: addDays(today, -(count - 1)), to: today, days: count, since: false };
}

function normalizeGap(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[。；;]+$/g, '')
    .trim();
}

export function buildDigest(sessions, window) {
  const outcomes = { pass: 0, reject: 0, pending: 0, unknown: 0 };
  const priorities = [];
  const gapMap = new Map();
  const pendingStories = [];

  for (const session of sessions) {
    outcomes[session.outcome] = (outcomes[session.outcome] ?? 0) + 1;

    for (const priority of session.statedPriorities) {
      priorities.push({
        company: session.company,
        role: session.role,
        round: session.round,
        date: session.date,
        speaker: priority.speaker || 'unknown',
        quote: priority.quote,
        file: session.file,
      });
    }

    for (const gap of session.gaps) {
      const key = normalizeGap(gap);
      if (!key) continue;
      if (!gapMap.has(key)) gapMap.set(key, { gap: key, count: 0, sessions: [] });
      const entry = gapMap.get(key);
      entry.count += 1;
      entry.sessions.push({
        company: session.company,
        round: session.round,
        date: session.date,
        file: session.file,
      });
    }

    for (const story of session.pendingStories) {
      pendingStories.push({
        story,
        company: session.company,
        round: session.round,
        date: session.date,
        file: session.file,
      });
    }
  }

  const gaps = [...gapMap.values()].sort(
    (a, b) => b.count - a.count || a.gap.localeCompare(b.gap)
  );
  const sortedSessions = [...sessions].sort(
    (a, b) => a.date.localeCompare(b.date) || a.file.localeCompare(b.file)
  );

  return {
    window,
    sessionCount: sessions.length,
    outcomes,
    sessions: sortedSessions.map((session) => ({
      file: session.file,
      company: session.company,
      role: session.role,
      round: session.round,
      date: session.date,
      outcome: session.outcome,
      inputSource: session.inputSource,
      interviewerRole: session.interviewerRole,
    })),
    statedPriorities: priorities,
    gaps,
    recurringGaps: gaps.filter((entry) => entry.count >= 2),
    pendingStories,
  };
}

export function runWeeklyDigest({ kb, days, since, now = new Date() } = {}) {
  const kbRoot = path.resolve(kb ?? process.cwd());
  const window = computeWindow({ since, days, now });
  const loaded = loadSessions(kbRoot);
  const inWindow = loaded.sessions.filter(
    (session) => session.date >= window.from && session.date <= window.to
  );
  const digest = buildDigest(inWindow, window);
  return {
    ...digest,
    kbRoot,
    skipped: loaded.skipped,
    missingDir: loaded.missingDir,
    outOfWindow: loaded.sessions.length - inWindow.length,
  };
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function displayKbPath(kbRoot) {
  const relative = path.relative(process.cwd(), kbRoot);
  if (relative === '') return '.';
  if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join('/');
  }
  return path.basename(kbRoot) || '.';
}

export function formatMarkdown(result) {
  const lines = [];
  lines.push('# 面试复盘周报');
  lines.push('');
  lines.push(`- 知识库：${displayKbPath(result.kbRoot)}`);
  lines.push(`- 时间窗：${result.window.from} ~ ${result.window.to}（${result.window.days} 天）`);
  lines.push(`- 真实面试场次：${result.sessionCount}`);
  lines.push(
    `- 结果分布：pass ${result.outcomes.pass} / reject ${result.outcomes.reject} / pending ${result.outcomes.pending} / unknown ${result.outcomes.unknown}`
  );
  lines.push('> 只读汇总；本脚本不会修改任何文件。');
  lines.push('');

  if (result.missingDir) {
    lines.push('未找到 `self/interviews/` 目录；本窗口没有可汇总的复盘。');
    lines.push('');
  } else if (result.sessionCount === 0) {
    lines.push('本窗口没有真实面试复盘记录。');
    lines.push('');
  }

  if (result.sessionCount > 0) {
    lines.push('## 轮次结论');
    lines.push('');
    lines.push('| 日期 | 公司 | 岗位 | 轮次 | 结果 |');
    lines.push('|---|---|---|---|---|');
    for (const session of result.sessions) {
      lines.push(
        `| ${escapeCell(session.date)} | ${escapeCell(session.company || '（未填）')} | ${escapeCell(session.role)} | ${escapeCell(session.round)} | ${session.outcome} |`
      );
    }
    lines.push('');

    lines.push('## 面试官表露的优先级');
    lines.push('');
    if (result.statedPriorities.length === 0) {
      lines.push('无。');
    } else {
      for (const item of result.statedPriorities) {
        lines.push(
          `- ${item.date} ${item.company || '（未填公司）'} ${item.round || ''}（${item.speaker}）：「${item.quote}」`
        );
      }
    }
    lines.push('');

    lines.push('## 复发缺口');
    lines.push('');
    if (result.recurringGaps.length === 0) {
      lines.push('无（出现 ≥ 2 次的缺口才会列在这里）。');
    } else {
      for (const gap of result.recurringGaps) {
        const refs = gap.sessions
          .map((session) =>
            `${session.date} ${session.company || '（未填公司）'} ${session.round || ''}`.trim()
          )
          .join('；');
        lines.push(`- ${gap.gap}（${gap.count} 次；${refs}）`);
      }
    }
    lines.push('');

    lines.push('## 待补故事');
    lines.push('');
    if (result.pendingStories.length === 0) {
      lines.push('无。');
    } else {
      for (const item of result.pendingStories) {
        lines.push(
          `- ${item.story}（${item.date} ${item.company || '（未填公司）'} ${item.round || ''}）`
        );
      }
    }
    lines.push('');
  }

  if (result.skipped.length > 0) {
    lines.push('## 已跳过');
    lines.push('');
    for (const item of result.skipped) {
      lines.push(`- ${item.file}：${item.reason}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function toJson(result) {
  return {
    kbRoot: displayKbPath(result.kbRoot),
    window: result.window,
    sessionCount: result.sessionCount,
    outcomes: result.outcomes,
    sessions: result.sessions,
    statedPriorities: result.statedPriorities,
    gaps: result.gaps,
    recurringGaps: result.recurringGaps,
    pendingStories: result.pendingStories,
    skipped: result.skipped,
    missingDir: result.missingDir,
  };
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(path.resolve(entry)).href;
  } catch {
    return false;
  }
}

export function main(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout ?? ((line) => process.stdout.write(`${line}\n`));
  const stderr = io.stderr ?? ((line) => process.stderr.write(`${line}\n`));
  const opts = parseArgs(argv);

  if (opts.help) {
    stdout(USAGE);
    return 0;
  }
  if (opts.error) {
    stderr(opts.error);
    stderr('运行 --help 查看用法。');
    return 2;
  }

  try {
    const result = runWeeklyDigest({ kb: opts.kb, days: opts.days, since: opts.since });
    if (opts.json) stdout(JSON.stringify(toJson(result), null, 2));
    else stdout(formatMarkdown(result));
    return 0;
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (isMainModule()) {
  process.exitCode = main();
}