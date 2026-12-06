export type FormatRuleId = 'broken-bold' | 'code-block-escape';

export interface FormatRuleMeta {
  id: FormatRuleId;
  label: string;
  description: string;
}

export const FORMAT_RULES: readonly FormatRuleMeta[] = [
  {
    id: 'broken-bold',
    label: '加粗格式异常',
    description:
      '反斜杠转义（\\*\\*）、加粗内含多余空格，或标点边界缺少空格导致 Markdown 无法渲染为粗体',
  },
  {
    id: 'code-block-escape',
    label: '代码块内多余转义',
    description:
      '围栏代码块内残留 HTML 空格实体（&#x20;）或 Markdown 导出转义符（\\_、\\#、\\[、\\* 等）',
  },
] as const;

export const ALL_FORMAT_RULE_IDS: readonly FormatRuleId[] = FORMAT_RULES.map(
  (r) => r.id
);

export interface FormatLineChange {
  line: number;
  before: string;
  after: string;
}

export interface FormatIssue {
  id: string;
  ruleId: FormatRuleId;
  startLine: number;
  endLine: number;
  summary: string;
  affectedLineCount: number;
  details?: string[];
  changes: FormatLineChange[];
}

export interface FormatRuleSummary {
  ruleId: FormatRuleId;
  label: string;
  description: string;
  issueCount: number;
  affectedLineCount: number;
}

export interface FormatCheckResult {
  hasIssues: boolean;
  totalIssues: number;
  totalAffectedLines: number;
  rules: FormatRuleSummary[];
  issues: FormatIssue[];
}

export interface FormatFixResult extends FormatCheckResult {
  hasChanges: boolean;
  fixedContent: string;
  appliedRuleIds: FormatRuleId[];
}

interface BoldToken {
  start: number;
  end: number;
  escaped: boolean;
}

function isWs(ch: string | null | undefined): boolean {
  return ch === null || ch === undefined || /\s/.test(ch);
}

function isPunct(ch: string | null | undefined): boolean {
  return ch !== null && ch !== undefined && /[\p{P}\p{S}]/u.test(ch);
}

/**
 * Matches CommonMark left-flanking delimiter run check used by micromark/remark.
 */
function isLeftFlanking(before: string | null, after: string | null): boolean {
  return !isWs(after) && (!isPunct(after) || isWs(before) || isPunct(before));
}

/**
 * Matches CommonMark right-flanking delimiter run check used by micromark/remark.
 */
function isRightFlanking(before: string | null, after: string | null): boolean {
  return !isWs(before) && (!isPunct(before) || isWs(after) || isPunct(after));
}

function countPrecedingBackslashes(text: string, index: number): number {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) {
    count++;
  }
  return count;
}

function findProtectedRanges(line: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let i = 0;

  while (i < line.length) {
    // Inline code span: exact backtick run matching
    if (line[i] === '`' && countPrecedingBackslashes(line, i) % 2 === 0) {
      let ticks = 0;
      while (i + ticks < line.length && line[i + ticks] === '`') {
        ticks++;
      }
      const closePattern = '`'.repeat(ticks);
      let j = i + ticks;
      let found = -1;
      while (j < line.length) {
        const idx = line.indexOf(closePattern, j);
        if (idx === -1) break;
        const prevTick = idx > 0 && line[idx - 1] === '`';
        const nextTick =
          idx + ticks < line.length && line[idx + ticks] === '`';
        if (!prevTick && !nextTick) {
          found = idx + ticks;
          break;
        }
        j = idx + 1;
      }
      if (found !== -1) {
        ranges.push([i, found]);
        i = found;
        continue;
      }
      i += ticks;
      continue;
    }

    // Markdown link/image destination: ](...)
    if (
      line[i] === ']' &&
      line[i + 1] === '(' &&
      countPrecedingBackslashes(line, i) % 2 === 0
    ) {
      let depth = 1;
      let j = i + 2;
      while (j < line.length && depth > 0) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === '(') depth++;
        else if (line[j] === ')') depth--;
        j++;
      }
      if (depth === 0) {
        ranges.push([i + 1, j]);
        i = j;
        continue;
      }
    }

    // Autolinks: <https://...> or <mailto:...>
    if (line[i] === '<' && countPrecedingBackslashes(line, i) % 2 === 0) {
      const m = line.slice(i).match(/^<(?:https?:\/\/|mailto:)[^\s>]+>/i);
      if (m) {
        ranges.push([i, i + m[0].length]);
        i += m[0].length;
        continue;
      }
    }

    i++;
  }

  return ranges;
}

function inRanges(pos: number, ranges: ReadonlyArray<[number, number]>): boolean {
  for (const [start, end] of ranges) {
    if (pos >= start && pos < end) return true;
  }
  return false;
}

function tokenizeBoldDelimiters(
  line: string,
  protectedRanges: ReadonlyArray<[number, number]>
): BoldToken[] {
  const tokens: BoldToken[] = [];
  let i = 0;

  while (i < line.length) {
    if (inRanges(i, protectedRanges)) {
      i++;
      continue;
    }

    // Escaped \*\* delimiter
    if (
      line.startsWith('\\*\\*', i) &&
      countPrecedingBackslashes(line, i) % 2 === 0 &&
      (i === 0 || line[i - 1] !== '*')
    ) {
      const nextStar = line[i + 4] === '*';
      const nextEscStar = line.startsWith('\\*', i + 4);
      if (!nextStar && !nextEscStar) {
        tokens.push({ start: i, end: i + 4, escaped: true });
        i += 4;
        continue;
      }
      // Skip entire contiguous run of \* or *
      i += 4;
      while (i < line.length) {
        if (line[i] === '*') i++;
        else if (line.startsWith('\\*', i)) i += 2;
        else break;
      }
      continue;
    }

    // Unescaped ** delimiter (exact run of 2 asterisks)
    if (
      line[i] === '*' &&
      line[i + 1] === '*' &&
      countPrecedingBackslashes(line, i) % 2 === 0 &&
      (i === 0 || line[i - 1] !== '*')
    ) {
      if (line[i + 2] !== '*') {
        tokens.push({ start: i, end: i + 2, escaped: false });
        i += 2;
        continue;
      }
      // Skip runs of 3+ asterisks (e.g. ***)
      while (i < line.length && line[i] === '*') {
        i++;
      }
      continue;
    }

    i++;
  }

  return tokens;
}

function filterBoldTokens(line: string, tokens: BoldToken[]): BoldToken[] {
  // Ignore obvious math exponentiation operators (e.g. `2 ** 3`)
  const filtered = tokens.filter((t) => {
    if (t.escaped) return true;
    const before = t.start > 0 ? line[t.start - 1] : null;
    const after = t.end < line.length ? line[t.end] : null;
    if (isWs(before) && isWs(after)) {
      const leftStr = line.slice(0, t.start).trimEnd();
      const rightStr = line.slice(t.end).trimStart();
      if (
        /[A-Za-z0-9_)\]]$/.test(leftStr) &&
        /^[A-Za-z0-9_(+-]/.test(rightStr)
      ) {
        return false;
      }
    }
    return true;
  });

  // If count is odd, drop the first stray unescaped token surrounded by whitespace
  if (filtered.length % 2 === 1) {
    const strayIdx = filtered.findIndex((t) => {
      if (t.escaped) return false;
      const before = t.start > 0 ? line[t.start - 1] : null;
      const after = t.end < line.length ? line[t.end] : null;
      return isWs(before) && isWs(after);
    });
    if (strayIdx !== -1) {
      filtered.splice(strayIdx, 1);
    }
  }

  return filtered;
}

function fixBrokenBoldLine(
  line: string,
  lineNumber: number
): { fixedLine: string; issue: FormatIssue | null } {
  if (!line.includes('**') && !line.includes('\\*\\*')) {
    return { fixedLine: line, issue: null };
  }

  const protectedRanges = findProtectedRanges(line);
  const rawTokens = tokenizeBoldDelimiters(line, protectedRanges);
  if (rawTokens.length < 2) {
    return { fixedLine: line, issue: null };
  }

  const tokens = filterBoldTokens(line, rawTokens);
  if (tokens.length < 2) {
    return { fixedLine: line, issue: null };
  }

  const edits: Array<{ start: number; end: number; replacement: string }> = [];
  const reasons = new Set<string>();

  for (let k = 0; k + 1 < tokens.length; k += 2) {
    const open = tokens[k];
    const close = tokens[k + 1];
    const inner = line.slice(open.end, close.start);
    const trimmed = inner.trim();
    if (!trimmed) continue;

    const beforeOpen = open.start > 0 ? line[open.start - 1] : null;
    const afterClose = close.end < line.length ? line[close.end] : null;

    const origCanOpen =
      !open.escaped && isLeftFlanking(beforeOpen, inner[0] ?? null);
    const origCanClose =
      !close.escaped &&
      isRightFlanking(inner[inner.length - 1] ?? null, afterClose);

    if (origCanOpen && origCanClose) {
      continue;
    }

    const leadingWs = /^\s+/.test(inner);
    const trailingWs = /\s+$/.test(inner);
    const needSpaceBefore =
      (leadingWs && !isWs(beforeOpen)) ||
      !isLeftFlanking(beforeOpen, trimmed[0] ?? null);
    const needSpaceAfter =
      (trailingWs && !isWs(afterClose)) ||
      !isRightFlanking(trimmed[trimmed.length - 1] ?? null, afterClose);

    const replacement = `${needSpaceBefore ? ' ' : ''}**${trimmed}**${
      needSpaceAfter ? ' ' : ''
    }`;

    if (replacement === line.slice(open.start, close.end)) {
      continue;
    }

    if (open.escaped || close.escaped) {
      reasons.add('反斜杠转义 \\*\\*');
    }
    if (leadingWs || trailingWs) {
      reasons.add('加粗内部含首尾空格');
    }
    if (
      !isLeftFlanking(beforeOpen, trimmed[0] ?? null) ||
      !isRightFlanking(trimmed[trimmed.length - 1] ?? null, afterClose)
    ) {
      reasons.add('标点边界缺少空格');
    }

    edits.push({ start: open.start, end: close.end, replacement });
  }

  if (edits.length === 0) {
    return { fixedLine: line, issue: null };
  }

  let fixedLine = '';
  let cursor = 0;
  for (const edit of edits) {
    const between = line.slice(cursor, edit.start);
    let rep = edit.replacement;
    if ((between ? /\s$/.test(between) : /\s$/.test(fixedLine)) && rep.startsWith(' ')) {
      rep = rep.slice(1);
    }
    fixedLine += between + rep;
    cursor = edit.end;
  }
  fixedLine += line.slice(cursor);

  if (fixedLine === line) {
    return { fixedLine: line, issue: null };
  }

  const details = Array.from(reasons);
  return {
    fixedLine,
    issue: {
      id: `broken-bold-${lineNumber}`,
      ruleId: 'broken-bold',
      startLine: lineNumber,
      endLine: lineNumber,
      summary: details.join('、') || '加粗格式无法正常渲染',
      affectedLineCount: 1,
      details,
      changes: [{ line: lineNumber, before: line, after: fixedLine }],
    },
  };
}

function hasOddEscapedChar(line: string, targetRegex: RegExp): boolean {
  let i = 0;
  while (i < line.length) {
    if (line[i] === '\\') {
      let bs = 0;
      while (i + bs < line.length && line[i + bs] === '\\') {
        bs++;
      }
      const next = line[i + bs];
      if (next !== undefined && bs % 2 === 1 && targetRegex.test(next)) {
        return true;
      }
      i += bs;
      continue;
    }
    i++;
  }
  return false;
}

function hasOddEscapedBold(line: string): boolean {
  for (let i = 0; i < line.length - 3; i++) {
    if (
      line.startsWith('\\*\\*', i) &&
      countPrecedingBackslashes(line, i) % 2 === 0
    ) {
      return true;
    }
  }
  return false;
}

function hasUnmatchedEscapedBracket(line: string): boolean {
  if (!hasOddEscapedChar(line, /\[/)) return false;
  if (hasOddEscapedChar(line, /\]/)) return false;
  if (/\br["']/.test(line) || /\/[^/\s]*\\\[[^/]*\//.test(line)) return false;
  return line.includes(']');
}

function isBlockContaminated(blockLines: readonly string[]): boolean {
  for (const line of blockLines) {
    if (/&#x20;|&#32;/i.test(line)) return true;
    if (hasOddEscapedChar(line, /_/)) return true;
    if (/^\s*(?:&#x20;\s*|&#32;\s*)*\\(?!\\)#/i.test(line)) return true;
    if (hasOddEscapedBold(line)) return true;
    if (hasUnmatchedEscapedBracket(line)) return true;
  }
  return false;
}

function unescapeCodeLine(
  line: string,
  counts: Map<string, number>
): string {
  const tally = (token: string, amount = 1) => {
    counts.set(token, (counts.get(token) ?? 0) + amount);
  };

  let cur = line.replace(/&#x20;|&#32;/gi, (match) => {
    tally(match.toLowerCase());
    return ' ';
  });

  // Unescape Markdown punctuation escapes preceded by an odd number of backslashes
  // while leaving real code escapes (\n, \t, \r, \", \', \d, \w, \s, \\) untouched.
  let out = '';
  let i = 0;
  while (i < cur.length) {
    if (cur[i] === '\\') {
      let bs = 0;
      while (i + bs < cur.length && cur[i + bs] === '\\') {
        bs++;
      }
      const next = cur[i + bs];
      if (next !== undefined && bs % 2 === 1) {
        if (/[_[\]#*`~]/.test(next)) {
          out += '\\'.repeat(bs - 1) + next;
          tally(`\\${next}`);
          i += bs + 1;
          continue;
        }
        // Feishu link-guard inside code blocks: `]\(` -> `](`
        if (next === '(' && bs === 1 && out.endsWith(']')) {
          out += '(';
          tally('\\(');
          i += 2;
          continue;
        }
      }
      out += '\\'.repeat(bs);
      i += bs;
      continue;
    }
    out += cur[i];
    i++;
  }

  return out;
}

function fixCodeBlock(
  blockLines: readonly string[],
  lang: string,
  openLineNumber: number,
  closeLineNumber: number
): { fixedLines: string[]; issue: FormatIssue | null } {
  if (/^(markdown|md)$/i.test(lang.trim())) {
    return { fixedLines: [...blockLines], issue: null };
  }

  if (!isBlockContaminated(blockLines)) {
    return { fixedLines: [...blockLines], issue: null };
  }

  const tokenCounts = new Map<string, number>();
  const fixedLines: string[] = [];
  const changes: FormatLineChange[] = [];

  for (let idx = 0; idx < blockLines.length; idx++) {
    const before = blockLines[idx];
    const after = unescapeCodeLine(before, tokenCounts);
    fixedLines.push(after);
    if (after !== before) {
      changes.push({
        line: openLineNumber + 1 + idx,
        before,
        after,
      });
    }
  }

  if (changes.length === 0) {
    return { fixedLines, issue: null };
  }

  const details = Array.from(tokenCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([token, count]) => `${token} ×${count}`);

  return {
    fixedLines,
    issue: {
      id: `code-block-escape-${openLineNumber}`,
      ruleId: 'code-block-escape',
      startLine: openLineNumber,
      endLine: closeLineNumber,
      summary: `代码块（${lang || '无语言标注'}）含 ${changes.length} 行多余转义`,
      affectedLineCount: changes.length,
      details,
      changes,
    },
  };
}

function findBodyStartLineIndex(lines: readonly string[]): number {
  if (lines.length === 0 || lines[0].trim() !== '---') {
    return 0;
  }
  for (let i = 1; i < lines.length; i++) {
    if (/^(?:---|\.\.\.)\s*$/.test(lines[i])) {
      return i + 1;
    }
  }
  return 0;
}

function matchOpeningFence(
  line: string
): { fenceChar: string; fenceLen: number; lang: string } | null {
  const backtickMatch = line.match(/^\s*(`{3,})([^`]*)$/);
  if (backtickMatch) {
    return {
      fenceChar: '`',
      fenceLen: backtickMatch[1].length,
      lang: backtickMatch[2].trim(),
    };
  }
  const tildeMatch = line.match(/^\s*(~{3,})(.*)$/);
  if (tildeMatch) {
    return {
      fenceChar: '~',
      fenceLen: tildeMatch[1].length,
      lang: tildeMatch[2].trim(),
    };
  }
  return null;
}

export function applyMarkdownFormatFixes(
  rawMarkdown: string,
  ruleIds?: readonly FormatRuleId[]
): FormatFixResult {
  const activeSet = new Set<FormatRuleId>(
    ruleIds && ruleIds.length > 0 ? ruleIds : ALL_FORMAT_RULE_IDS
  );
  const appliedRuleIds = ALL_FORMAT_RULE_IDS.filter((id) => activeSet.has(id));

  const eol = rawMarkdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = rawMarkdown.split(/\r?\n/);
  const outLines = [...lines];

  const bodyStart = findBodyStartLineIndex(lines);
  const issues: FormatIssue[] = [];

  let i = bodyStart;
  while (i < lines.length) {
    const fence = matchOpeningFence(lines[i]);
    if (fence) {
      const openIdx = i;
      const closeRe = new RegExp(
        `^\\s*${fence.fenceChar}{${fence.fenceLen},}\\s*$`
      );
      let j = i + 1;
      while (j < lines.length && !closeRe.test(lines[j])) {
        j++;
      }
      const hasClosingFence = j < lines.length;
      const blockInnerEnd = j;
      const closeLineNo = hasClosingFence ? j + 1 : lines.length;

      if (activeSet.has('code-block-escape') && blockInnerEnd > openIdx + 1) {
        const blockLines = lines.slice(openIdx + 1, blockInnerEnd);
        const { fixedLines, issue } = fixCodeBlock(
          blockLines,
          fence.lang,
          openIdx + 1,
          closeLineNo
        );
        if (issue) {
          for (let k = 0; k < fixedLines.length; k++) {
            outLines[openIdx + 1 + k] = fixedLines[k];
          }
          issues.push(issue);
        }
      }

      i = hasClosingFence ? j + 1 : lines.length;
      continue;
    }

    if (activeSet.has('broken-bold')) {
      const { fixedLine, issue } = fixBrokenBoldLine(lines[i], i + 1);
      if (issue) {
        outLines[i] = fixedLine;
        issues.push(issue);
      }
    }

    i++;
  }

  const fixedContent = outLines.join(eol);
  const rules: FormatRuleSummary[] = FORMAT_RULES.map((meta) => {
    const matching = issues.filter((iss) => iss.ruleId === meta.id);
    const affectedLineCount = matching.reduce(
      (sum, iss) => sum + iss.affectedLineCount,
      0
    );
    return {
      ruleId: meta.id,
      label: meta.label,
      description: meta.description,
      issueCount: matching.length,
      affectedLineCount,
    };
  });

  const totalIssues = issues.length;
  const totalAffectedLines = issues.reduce(
    (sum, iss) => sum + iss.affectedLineCount,
    0
  );

  return {
    hasIssues: totalIssues > 0,
    hasChanges: fixedContent !== rawMarkdown,
    totalIssues,
    totalAffectedLines,
    rules,
    issues,
    fixedContent,
    appliedRuleIds,
  };
}

export function checkMarkdownFormat(
  rawMarkdown: string,
  ruleIds?: readonly FormatRuleId[]
): FormatCheckResult {
  const result = applyMarkdownFormatFixes(rawMarkdown, ruleIds);
  return {
    hasIssues: result.hasIssues,
    totalIssues: result.totalIssues,
    totalAffectedLines: result.totalAffectedLines,
    rules: result.rules,
    issues: result.issues,
  };
}
