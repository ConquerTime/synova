#!/usr/bin/env node
/**
 * story-provenance-check.mjs — 零 LLM、只读的故事库数字溯源校验。
 *
 * 读取 <kb>/self/stories/story-bank.md，对照 <kb>/self/profile.md 与
 * <kb>/self/projects/*.md，把每个定量数字声明分到四个桶：
 *
 *   existing                Ground Truth 有同单位同值数字，或带可追溯的
 *                           `user-stated YYYY-MM-DD` / `source: <path>` 标记
 *   supported-by-ground-truth  Ground Truth 有高度重合语境，但没有精确数字
 *   derived-unverified      无溯源、未确认；缺省 **Provenance:** 默认归此桶
 *   user-cannot-confirm     显式标记为无法确认；硬覆盖，永不升级或退化
 *
 * 只读：只输出 Markdown 或 JSON，从不修改知识库文件。
 * 零外部依赖：仅使用 node: 内置模块。
 *
 * 用法见 --help。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = `story-provenance-check.mjs — 零 LLM 故事库数字溯源校验（只读）

用法：
  node story-provenance-check.mjs [--kb <path>] [--json] [--fail-on-unverified]

选项：
  --kb <path>            知识库根目录（默认：当前工作目录）
  --json                 输出结构化 JSON
  --fail-on-unverified   存在 derived-unverified 声明时以退出码 1 结束
  -h, --help             显示本帮助

读取：
  <kb>/self/stories/story-bank.md
  <kb>/self/profile.md
  <kb>/self/projects/*.md

四桶：
  existing / supported-by-ground-truth / derived-unverified / user-cannot-confirm

Provenance 标记（同一故事节内第一个生效）：
  **Provenance:** source: self/profile.md
  **Provenance:** user-stated YYYY-MM-DD
  **Provenance:** derived-unverified
  **Provenance:** user-cannot-confirm

本脚本不修改任何文件。`;

const CN_UNIT =
  '毫秒|分钟|小时|秒钟|秒|名|人|位|个|条|项|次|台|套|种|家|支|篇|页|行|层|轮|场|份|张|组|块|门|期|届|天|周|月|年|万|千|百|倍|件|封|笔|批|亿';
const LATIN_UNIT =
  'milliseconds?|ms|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|gb|mb|kb|tb|qps|rps|people|persons?|users?|customers?|students?|engineers?|developers?|members?|teams?|services?|endpoints?|requests?|records?|rows?|files?|items?|tests?|x|s|h|k';

const UNIT_ALIASES = new Map([
  ['%', '%'],
  ['％', '%'],
  ['ms', 'ms'],
  ['毫秒', 'ms'],
  ['s', 's'],
  ['sec', 's'],
  ['secs', 's'],
  ['second', 's'],
  ['seconds', 's'],
  ['秒', 's'],
  ['秒钟', 's'],
  ['min', 'min'],
  ['mins', 'min'],
  ['minute', 'min'],
  ['minutes', 'min'],
  ['分钟', 'min'],
  ['h', 'h'],
  ['hr', 'h'],
  ['hrs', 'h'],
  ['hour', 'h'],
  ['hours', 'h'],
  ['小时', 'h'],
  ['k', 'k'],
  ['千', 'k'],
  ['万', '万'],
  ['亿', '亿'],
  ['x', 'x'],
  ['倍', 'x'],
  ['day', 'day'],
  ['days', 'day'],
  ['天', 'day'],
  ['week', 'week'],
  ['weeks', 'week'],
  ['周', 'week'],
  ['month', 'month'],
  ['months', 'month'],
  ['月', 'month'],
  ['year', 'year'],
  ['years', 'year'],
  ['年', 'year'],
  ['gb', 'gb'],
  ['mb', 'mb'],
  ['kb', 'kb'],
  ['tb', 'tb'],
  ['qps', 'qps'],
  ['rps', 'rps'],
  ['plus', '+'],
  ['+', '+'],
  ['people', 'person'],
  ['person', 'person'],
  ['persons', 'person'],
  ['user', 'person'],
  ['users', 'person'],
  ['customer', 'person'],
  ['customers', 'person'],
  ['student', 'person'],
  ['students', 'person'],
  ['engineer', 'person'],
  ['engineers', 'person'],
  ['developer', 'person'],
  ['developers', 'person'],
  ['member', 'person'],
  ['members', 'person'],
  ['名', 'person'],
  ['人', 'person'],
  ['位', 'person'],
  ['team', 'team'],
  ['teams', 'team'],
  ['service', 'service'],
  ['services', 'service'],
  ['endpoint', 'service'],
  ['endpoints', 'service'],
  ['request', 'request'],
  ['requests', 'request'],
  ['record', 'record'],
  ['records', 'record'],
  ['row', 'record'],
  ['rows', 'record'],
  ['file', 'file'],
  ['files', 'file'],
  ['item', 'item'],
  ['items', 'item'],
  ['个', 'item'],
  ['条', 'item'],
  ['项', 'item'],
  ['件', 'item'],
  ['张', 'item'],
  ['份', 'item'],
  ['台', 'item'],
  ['套', 'item'],
  ['种', 'item'],
  ['组', 'item'],
  ['块', 'item'],
  ['篇', 'item'],
  ['页', 'item'],
  ['行', 'item'],
  ['封', 'item'],
  ['笔', 'item'],
  ['test', 'test'],
  ['tests', 'test'],
  ['次', 'time'],
  ['场', 'session'],
  ['轮', 'round'],
  ['批', 'batch'],
]);

const STOP_EN = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'under',
  'more', 'than', 'then', 'when', 'were', 'was', 'has', 'have', 'had', 'are',
  'our', 'their', 'its', 'not', 'but', 'all', 'can', 'will', 'would', 'should',
  'could', 'about', 'after', 'before', 'between', 'through', 'during', 'within',
  'without', 'using', 'used', 'use', 'one', 'two', 'three',
]);

const STOP_CN_BIGRAMS = new Set([
  '我们', '他们', '这个', '那个', '以及', '通过', '一个', '可以', '需要', '进行',
  '对于', '由于', '因为', '所以', '但是', '并且', '然后', '同时', '其中', '之后',
  '之前', '以上', '以下', '方面', '情况', '问题', '工作', '使用', '实现', '支持',
  '负责', '参与', '相关', '主要', '直接', '持续', '已经', '还是', '就是', '没有',
  '不是', '这些', '那些', '一些', '更多', '更大', '更高',
]);

export const BUCKETS = [
  'existing',
  'supported-by-ground-truth',
  'derived-unverified',
  'user-cannot-confirm',
];

export function parseArgs(argv = []) {
  const opts = {
    kb: process.cwd(),
    json: false,
    failOnUnverified: false,
    help: false,
    error: null,
  };
  const errors = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--fail-on-unverified') {
      opts.failOnUnverified = true;
    } else if (arg === '--kb') {
      const value = argv[i + 1];
      if (!value) errors.push('--kb 需要路径');
      else {
        opts.kb = path.resolve(value);
        i += 1;
      }
    } else if (arg.startsWith('--kb=')) {
      const value = arg.slice('--kb='.length);
      if (!value) errors.push('--kb 需要路径');
      else opts.kb = path.resolve(value);
    } else {
      errors.push(`未知参数：${arg}`);
    }
  }
  if (errors.length > 0) opts.error = errors.join('；');
  return opts;
}

function normalizeUnit(raw) {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase();
  return UNIT_ALIASES.get(key) ?? key;
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isSafeRelativePath(value) {
  if (!value) return false;
  if (path.isAbsolute(value)) return false;
  if (/^[A-Za-z]:[\\/]/.test(value)) return false;
  const segments = String(value).split(/[\\/]+/);
  return segments.length > 0 && segments.every((seg) => seg && seg !== '.' && seg !== '..');
}

function readTextIfExists(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function toPosixRelative(root, absPath) {
  return path.relative(root, absPath).split(path.sep).join('/');
}

function safeRealpath(target) {
  try {
    return fs.realpathSync(target);
  } catch {
    return null;
  }
}

function stripFrontmatter(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n[\s\S]*?\n---\n?/);
  return match ? normalized.slice(match[0].length) : normalized;
}

function provenanceIn(text) {
  const match = String(text ?? '').match(
    /^[ \t]*(?:[-*+>][ \t]+)?\*\*Provenance:\*\*[ \t]*(.+?)[ \t]*$/im
  );
  return match ? match[1].trim() : null;
}

/**
 * 把故事库拆成以 H2/H3/H4 开头的故事块。代码块里的标题不参与分节。
 * 没有 H2+ 标题时，把全文当作一个块，避免静默漏检。
 */
export function parseStoryBank(text) {
  const body = stripFrontmatter(text);
  const lines = body.split('\n');
  const blocks = [];
  let current = null;
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      if (current) current.lines.push(line);
      continue;
    }
    const heading = !inFence && line.match(/^(#{2,4})\s+(.+?)\s*$/);
    if (heading) {
      if (current) blocks.push(current);
      current = { title: heading[2].trim(), level: heading[1].length, line: i + 1, lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) blocks.push(current);

  if (blocks.length === 0) {
    const trimmed = body.trim();
    if (trimmed) blocks.push({ title: '（全文）', level: 1, line: 1, lines });
  }

  return blocks.map((block) => {
    const raw = block.lines.join('\n');
    return {
      title: block.title,
      line: block.line,
      body: raw,
      provenance: provenanceIn(raw),
    };
  });
}

function sentenceAround(text, index, length) {
  const isBoundary = (ch) => ch === '\n' || /[。！？；!?]/.test(ch);
  let start = index;
  while (start > 0 && !isBoundary(text[start - 1])) start -= 1;
  let end = index + length;
  while (end < text.length && !isBoundary(text[end])) end += 1;
  return text.slice(start, end);
}

function paragraphAround(text, index, length) {
  const isParagraphBreak = (pos) => text[pos] === '\n' && text[pos + 1] === '\n';
  let start = index;
  while (start > 0 && !isParagraphBreak(start - 1)) start -= 1;
  let end = index + length;
  while (end < text.length && !isParagraphBreak(end)) end += 1;
  return text.slice(start, end);
}

function pushClaim(found, match, values, unitRaw) {
  if (!match) return;
  const text = match[0].trim();
  if (!text) return;
  const valuesClean = values.filter((value) => Number.isFinite(value));
  if (valuesClean.length === 0) return;
  found.push({
    text,
    values: valuesClean,
    unit: normalizeUnit(unitRaw),
    unitRaw: unitRaw ?? null,
    index: match.index,
    length: match[0].length,
  });
}

/**
 * 抽取定量声明。只抽取带单位/计数词/百分号/加减速范围的数字，避免把裸数字
 * （版本号、纯日期）当成指标。
 */
export function extractClaims(text) {
  const source = String(text ?? '');
  const found = [];

  // 百分数范围先抓，保证 `10%~20%` / `10-20%` 的起止两个端点作为一个声明，
  // 而不是被后面的单百分号模式拆成两条（或漏掉前一个端点）。
  for (const m of source.matchAll(
    /(\d+(?:\.\d+)?)\s*[%％]?\s*(?:~|～|〜|到|至)\s*(\d+(?:\.\d+)?)\s*[%％]/g
  )) {
    pushClaim(found, m, [Number.parseFloat(m[1]), Number.parseFloat(m[2])], '%');
  }
  for (const m of source.matchAll(
    /(\d+(?:\.\d+)?)\s*[%％]?\s*[-–—]\s*(\d+(?:\.\d+)?)\s*[%％]/g
  )) {
    pushClaim(found, m, [Number.parseFloat(m[1]), Number.parseFloat(m[2])], '%');
  }

  for (const m of source.matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)) {
    pushClaim(found, m, [Number.parseFloat(m[1])], '%');
  }

  const rangeUnit = `(?:${CN_UNIT}|${LATIN_UNIT})`;
  for (const m of source.matchAll(
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:~|～|〜|到|至)\\s*(\\d+(?:\\.\\d+)?)\\s*(${rangeUnit})`, 'g')
  )) {
    pushClaim(found, m, [Number.parseFloat(m[1]), Number.parseFloat(m[2])], m[3]);
  }
  for (const m of source.matchAll(
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s*[-–—]\\s*(\\d+(?:\\.\\d+)?)\\s*(${rangeUnit})`, 'g')
  )) {
    pushClaim(found, m, [Number.parseFloat(m[1]), Number.parseFloat(m[2])], m[3]);
  }

  for (const m of source.matchAll(
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${LATIN_UNIT})(?![A-Za-z0-9])`, 'gi')
  )) {
    pushClaim(found, m, [Number.parseFloat(m[1])], m[2]);
  }

  for (const m of source.matchAll(
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:余|多|来)?\\s*(${CN_UNIT})`, 'g')
  )) {
    pushClaim(found, m, [Number.parseFloat(m[1])], m[2]);
  }

  for (const m of source.matchAll(/(\d+(?:\.\d+)?)\s*\+/g)) {
    pushClaim(found, m, [Number.parseFloat(m[1])], '+');
  }

  found.sort((a, b) => a.index - b.index || b.length - a.length);
  const claims = [];
  let lastEnd = -1;
  for (const claim of found) {
    if (claim.index < lastEnd) continue;
    const { length, ...rest } = claim;
    claims.push({
      ...rest,
      sentence: sentenceAround(source, claim.index, length),
      paragraph: paragraphAround(source, claim.index, length),
    });
    lastEnd = claim.index + length;
  }
  return claims;
}

export function buildGroundTruthIndex(text) {
  const index = new Map();
  for (const claim of extractClaims(text)) {
    const sentenceLower = String(claim.sentence ?? '').toLowerCase();
    const paragraphLower = String(claim.paragraph ?? claim.sentence ?? '').toLowerCase();
    for (const value of claim.values) {
      if (!index.has(value)) index.set(value, []);
      index.get(value).push({ unit: claim.unit, sentenceLower, paragraphLower });
    }
  }
  return index;
}

/**
 * `requireContext` is true for the global-Ground-Truth heuristic: the same
 * number+unit sitting in an unrelated project must not count as `existing`.
 * Explicit `source:` markers are trust assertions, so finding the number+unit
 * in the declared source is enough (the Spec treats them as traceable).
 */
function matchesIndex(claim, index, claimTokens, { requireContext = true } = {}) {
  return claim.values.every((value) => {
    const occurrences = index.get(value);
    if (!occurrences) return false;
    return occurrences.some((occurrence) => {
      if (occurrence.unit !== claim.unit) return false;
      if (!requireContext) return true;
      if (!claimTokens || claimTokens.length === 0) return false;
      return (
        overlapWith(claimTokens, occurrence.sentenceLower).length > 0 ||
        overlapWith(claimTokens, occurrence.paragraphLower).length > 0
      );
    });
  });
}

function contextTokens(sentence, claimText) {
  const cleaned = String(sentence ?? '').split(claimText).join(' ');
  const tokens = new Set();
  for (const m of cleaned.matchAll(/[A-Za-z][A-Za-z0-9_-]{2,}/g)) {
    const word = m[0].toLowerCase();
    if (!STOP_EN.has(word)) tokens.add(word);
  }
  for (const m of cleaned.matchAll(/[一-鿿]{2,}/g)) {
    const run = m[0];
    for (let i = 0; i + 1 < run.length; i += 1) {
      const bigram = run.slice(i, i + 2);
      if (!STOP_CN_BIGRAMS.has(bigram)) tokens.add(bigram);
    }
  }
  return [...tokens];
}

function overlapWith(tokens, lowerText) {
  return tokens.filter((token) => lowerText.includes(token));
}

function classifyClaim(claim) {
  const tokens = contextTokens(claim.sentence, claim.text);
  return { tokens };
}

function parseProvenance(raw, kbRoot) {
  if (!raw) return null;
  const value = String(raw).trim();
  const lower = value.toLowerCase();

  if (lower === 'user-cannot-confirm') {
    return { kind: 'cannot-confirm', reason: '显式 user-cannot-confirm，硬覆盖' };
  }
  if (lower === 'derived-unverified') {
    return { kind: 'derived', reason: '显式 derived-unverified，不升级' };
  }

  const userStated = value.match(/^user-stated\s+(\d{4}-\d{2}-\d{2})$/i);
  if (userStated) {
    if (isValidDate(userStated[1])) {
      return { kind: 'user-stated', date: userStated[1], reason: `user-stated ${userStated[1]}` };
    }
    return { kind: 'derived', reason: `user-stated 日期非法：${userStated[1]}` };
  }

  const source = value.match(/^source:\s*(.+?)\s*$/i);
  if (source) {
    const rel = source[1].replace(/^["'`]|["'`]$/g, '');
    if (!isSafeRelativePath(rel)) {
      return { kind: 'invalid-source', reason: `source 路径越界：${rel}` };
    }
    const rootReal = safeRealpath(kbRoot);
    const abs = path.join(kbRoot, ...rel.split(/[\\/]+/));
    const fileReal = safeRealpath(abs);
    if (
      !rootReal ||
      !fileReal ||
      !(fileReal === rootReal || fileReal.startsWith(rootReal + path.sep))
    ) {
      return { kind: 'invalid-source', reason: `source 路径不存在或越出知识库：${rel}` };
    }
    const text = readTextIfExists(fileReal);
    if (text == null) {
      return { kind: 'invalid-source', reason: `source 文件不可读：${rel}` };
    }
    return {
      kind: 'source',
      rel,
      text,
      index: buildGroundTruthIndex(text),
      lowerText: text.toLowerCase(),
      reason: `source: ${rel}`,
    };
  }

  return { kind: 'derived', reason: `未知 Provenance 标记：${value}` };
}

function emptyBuckets() {
  return {
    existing: [],
    'supported-by-ground-truth': [],
    'derived-unverified': [],
    'user-cannot-confirm': [],
  };
}

/**
 * 对故事库文本做四桶分类。
 *
 * @param {string} storyBankText
 * @param {string} groundTruthText  self/profile.md + self/projects/*.md 的合并文本
 * @param {{kbRoot: string}} options
 */
export function classifyStoryBank(storyBankText, groundTruthText, { kbRoot } = {}) {
  const stories = parseStoryBank(storyBankText);
  const root = kbRoot ?? process.cwd();
  const globalIndex = buildGroundTruthIndex(groundTruthText);
  const globalLower = String(groundTruthText ?? '').toLowerCase();
  const buckets = emptyBuckets();
  let claimCount = 0;

  for (const story of stories) {
    const provenance = parseProvenance(story.provenance, root);
    for (const claim of extractClaims(story.body)) {
      claimCount += 1;
      const entry = {
        story: story.title,
        claim: claim.text,
        values: claim.values,
        unit: claim.unit,
        line: story.line,
      };
      const { tokens } = classifyClaim(claim);

      if (provenance && provenance.kind === 'cannot-confirm') {
        buckets['user-cannot-confirm'].push({ ...entry, reason: provenance.reason });
        continue;
      }
      if (provenance && provenance.kind === 'derived') {
        buckets['derived-unverified'].push({ ...entry, reason: provenance.reason });
        continue;
      }
      if (provenance && provenance.kind === 'invalid-source') {
        buckets['derived-unverified'].push({ ...entry, reason: provenance.reason });
        continue;
      }
      if (provenance && provenance.kind === 'user-stated') {
        buckets.existing.push({ ...entry, reason: provenance.reason });
        continue;
      }
      if (provenance && provenance.kind === 'source') {
        if (matchesIndex(claim, provenance.index, tokens, { requireContext: false })) {
          buckets.existing.push({
            ...entry,
            reason: `${provenance.reason} 中存在同单位数字`,
          });
          continue;
        }
        const hits = overlapWith(tokens, provenance.lowerText);
        if (hits.length >= (tokens.length <= 2 ? 1 : 2)) {
          buckets['supported-by-ground-truth'].push({
            ...entry,
            reason: `${provenance.reason} 语境重合（${hits.slice(0, 4).join('、')}），但无同单位数字`,
          });
          continue;
        }
        buckets['derived-unverified'].push({
          ...entry,
          reason: `${provenance.reason} 未覆盖该数字`,
        });
        continue;
      }

      if (matchesIndex(claim, globalIndex, tokens)) {
        buckets.existing.push({ ...entry, reason: 'Ground Truth 中存在同单位数字' });
        continue;
      }
      const hits = overlapWith(tokens, globalLower);
      if (hits.length >= (tokens.length <= 2 ? 1 : 2)) {
        buckets['supported-by-ground-truth'].push({
          ...entry,
          reason: `Ground Truth 语境重合（${hits.slice(0, 4).join('、')}），但无同单位数字`,
        });
        continue;
      }
      buckets['derived-unverified'].push({
        ...entry,
        reason: '无 Provenance 标记，Ground Truth 无同单位数字或重合语境',
      });
    }
  }

  return { stories: stories.length, claimCount, buckets };
}

function loadGroundTruth(kbRoot) {
  const profilePath = path.join(kbRoot, 'self', 'profile.md');
  const projectsDir = path.join(kbRoot, 'self', 'projects');
  const profileText = readTextIfExists(profilePath);

  let projectFiles = [];
  try {
    projectFiles = fs
      .readdirSync(projectsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .map((entry) => path.join(projectsDir, entry.name))
      .sort();
  } catch {
    projectFiles = [];
  }

  const projects = projectFiles.map((abs) => ({
    path: abs,
    rel: toPosixRelative(kbRoot, abs),
    text: readTextIfExists(abs) ?? '',
  }));

  return {
    profilePath,
    profileText,
    projects,
    combined: [profileText ?? '', ...projects.map((project) => project.text)].join('\n\n'),
  };
}

export function buildResult({ kb } = {}) {
  const kbRoot = path.resolve(kb ?? process.cwd());
  const storyBankPath = path.join(kbRoot, 'self', 'stories', 'story-bank.md');
  const storyText = readTextIfExists(storyBankPath);
  const groundTruth = loadGroundTruth(kbRoot);
  const diagnostics = [];

  if (storyText == null) {
    diagnostics.push({
      code: 'missing-story-bank',
      message: `未找到 ${toPosixRelative(kbRoot, storyBankPath)}`,
    });
  }
  if (groundTruth.profileText == null) {
    diagnostics.push({
      code: 'missing-profile',
      message: `未找到 ${toPosixRelative(kbRoot, groundTruth.profilePath)}`,
    });
  }
  if (groundTruth.projects.length === 0) {
    diagnostics.push({ code: 'missing-projects', message: '未找到 self/projects/*.md' });
  }

  const classification =
    storyText == null
      ? { stories: 0, claimCount: 0, buckets: emptyBuckets() }
      : classifyStoryBank(storyText, groundTruth.combined, { kbRoot });

  return {
    kbRoot,
    storyBankPath,
    profilePath: groundTruth.profilePath,
    projectFiles: groundTruth.projects.map((project) => project.rel),
    diagnostics,
    ...classification,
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
  lines.push('# 故事库数字溯源报告');
  lines.push('');
  lines.push(`- 知识库：${displayKbPath(result.kbRoot)}`);
  lines.push(`- 故事库：${toPosixRelative(result.kbRoot, result.storyBankPath)}`);
  lines.push(`- 故事块：${result.stories}，数字声明：${result.claimCount}`);
  const gtFiles = ['self/profile.md', ...result.projectFiles];
  lines.push(`- Ground Truth：${gtFiles.join('、')}`);
  lines.push('');
  lines.push('> 只读报告；本脚本不会修改任何文件。');
  lines.push('');

  if (result.diagnostics.length > 0) {
    lines.push('## 诊断');
    for (const diagnostic of result.diagnostics) {
      lines.push(`- ${diagnostic.message}`);
    }
    lines.push('');
  }

  lines.push('## 汇总');
  lines.push('');
  lines.push('| 桶 | 数量 |');
  lines.push('|---|---|');
  for (const bucket of BUCKETS) {
    lines.push(`| ${bucket} | ${result.buckets[bucket].length} |`);
  }
  lines.push('');

  if (result.claimCount === 0) {
    if (result.diagnostics.some((entry) => entry.code === 'missing-story-bank')) {
      lines.push('未找到故事库文件，未做校验。');
    } else {
      lines.push(result.stories === 0 ? '没有解析到故事块。' : '没有发现可识别的数字声明。');
    }
    lines.push('');
    return lines.join('\n');
  }

  for (const bucket of BUCKETS) {
    const entries = result.buckets[bucket];
    lines.push(`## ${bucket}（${entries.length}）`);
    lines.push('');
    if (entries.length === 0) {
      lines.push('无。');
      lines.push('');
      continue;
    }
    lines.push('| 故事 | 声明 | 原因 |');
    lines.push('|---|---|---|');
    for (const entry of entries) {
      lines.push(
        `| ${escapeCell(entry.story)} | ${escapeCell(entry.claim)} | ${escapeCell(entry.reason)} |`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function toJson(result) {
  return {
    kbRoot: displayKbPath(result.kbRoot),
    storyBank: toPosixRelative(result.kbRoot, result.storyBankPath),
    storyCount: result.stories,
    claimCount: result.claimCount,
    buckets: result.buckets,
    diagnostics: result.diagnostics,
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

  const result = buildResult({ kb: opts.kb });
  if (opts.json) stdout(JSON.stringify(toJson(result), null, 2));
  else stdout(formatMarkdown(result));

  if (opts.failOnUnverified && result.buckets['derived-unverified'].length > 0) {
    return 1;
  }
  return 0;
}

if (isMainModule()) {
  process.exitCode = main();
}