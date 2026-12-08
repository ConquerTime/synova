import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * 模板与公开技能相对链接解析：
 * - `doc-templates/*.md` 按“复制到私有 KB 的目标目录”解析（例如学习计划模板
 *   实际落在 `spaces/study-plans/`），因此 `../../wiki/...` 必须回到四层之一；
 * - `kb-skills/**` 的正文按文件自身目录解析；含相对路径的模板示例围栏按该
 *   示例最终落点（如 `spaces/study-plans/`）解析，围栏里的 frontmatter 与
 *   对应目录的链接同样必须达标；
 * - 拒绝越界、未知顶层目录、跨层嵌套与位置错误的 `_maps/`。
 */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KB_LAYERS = new Set(['sources', 'wiki', 'self', 'spaces', 'studio']);
const REPO_TOP_DIRS = new Set([...KB_LAYERS, 'doc-templates', 'kb-skills']);

/** 每份模板被复制到私有 KB 后所处的目标目录。 */
const TEMPLATE_DEST: Record<string, string> = {
  '01-project-walkthrough.template.md': 'self/projects',
  '02-project-deep-dive.template.md': 'self/projects',
  '03-baguwen-chapter.template.md': 'wiki/ai-agent',
  '04-fullstack-topic.template.md': 'wiki/frontend-fullstack',
  '05-mianjing-bank.template.md': 'sources/interviews-ext',
  '06-question-bank-and-mock-rows.template.md': 'spaces/interview-sprints',
  '07-studio-brief.template.md': 'studio/example-slug',
  '08-studio-article.template.md': 'studio/example-slug',
  '09-studio-video-script.template.md': 'studio/example-slug',
  '10-studio-derivatives.template.md': 'studio/example-slug',
  '11-study-plan.template.md': 'spaces/study-plans',
  'README.md': 'doc-templates',
};

/** 技能文档里的模板示例围栏，按这些示例最终落盘的目录解析。 */
const SKILL_FENCE_BASE: Record<string, string> = {
  'kb-skills/synova-study/SKILL.md': 'spaces/study-plans',
  'kb-skills/synova-interview/SKILL.md': 'self/interviews',
  'kb-skills/synova-interview/references/company-intel.md': 'spaces/interview-sprints',
  'kb-skills/synova-interview/references/debrief.md': 'self/interviews',
  'kb-skills/synova-interview/references/plan.md': 'spaces/interview-sprints',
  // 领域总宫殿位于 wiki/_maps/，示例 docRef ../demo/01-first.md 按该落点解析。
  'kb-skills/memory-palace/SKILL.md': 'wiki/_maps',
  'kb-skills/memory-palace/SCHEMA.md': 'wiki/_maps',
};

export interface LinkIssue {
  file: string;
  target: string;
  resolved: string | null;
  error: string;
}

function walkMarkdown(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMarkdown(full, out);
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

/** POSIX-style resolve; returns null when the path escapes the repo root. */
export function posixResolve(fromDir: string, target: string): string | null {
  const stack = fromDir.split('/').filter(Boolean);
  for (const segment of target.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(segment);
    }
  }
  return stack.join('/');
}

/**
 * 目标路径合法性：越界、未知顶层、`<layer>/<other-layer>` 错层嵌套、
 * 位置错误的 `_maps/` 一律拒绝；模板落点允许尚不存在，仓库内引用必须存在。
 */
export function validateResolvedPath(resolved: string | null): string | null {
  if (!resolved) return '越出仓库根';
  const segments = resolved.split('/').filter(Boolean);
  if (segments.length === 0) return '空路径';
  const top = segments[0];
  if (!REPO_TOP_DIRS.has(top)) return `未知顶层目录 ${top}`;

  if (KB_LAYERS.has(top)) {
    for (let index = 1; index < segments.length; index += 1) {
      const segment = segments[index];
      if (KB_LAYERS.has(segment)) {
        return `错层嵌套 ${resolved}`;
      }
      if (segment === '_maps' && !(top === 'wiki' && index === 1)) {
        return `_maps 位置非法 ${resolved}`;
      }
    }
    return null;
  }

  if (!fs.existsSync(path.join(REPO_ROOT, resolved))) {
    return `仓库内引用不存在 ${resolved}`;
  }
  return null;
}

function stripFences(markdown: string): string {
  return markdown.replace(/```[^\n]*\n[\s\S]*?```/g, '');
}

function stripInlineCode(markdown: string): string {
  return markdown.replace(/`[^`]*`/g, '');
}

function extractMarkdownLinks(markdown: string): string[] {
  const targets: string[] = [];
  const linkRe = /(?<!!)\[([^\]]+)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
  for (const match of markdown.matchAll(linkRe)) targets.push(match[2]);
  return targets;
}

function extractFrontmatterPaths(markdown: string): string[] {
  const targets: string[] = [];
  const frontmatter = markdown.match(/^---\n([\s\S]*?)\n---/);
  if (!frontmatter) return targets;
  for (const line of frontmatter[1].split('\n')) {
    const match = line.match(/^\s*(?:-\s+)?[A-Za-z0-9_-]+\s*:\s*(.+)$/);
    if (!match) continue;
    const value = match[1].trim().replace(/^["']|["']$/g, '');
    if (/\.(md|html?)$/i.test(value)) targets.push(value);
  }
  return targets;
}

/** 围栏内的模板示例：Markdown 链接、frontmatter 路径、以及裸相对路径。 */
function extractFencePaths(markdown: string): string[] {
  const targets: string[] = [];
  for (const match of markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    const body = match[1];
    targets.push(...extractMarkdownLinks(body));
    targets.push(...extractFrontmatterPaths(body));
    for (const line of body.split('\n')) {
      for (const candidate of line.matchAll(
        /(?:^|[\s:(`'"])((?:\.\.?\/|[A-Za-z0-9_-]+\/)[^\s)'"`]*?\.(?:md|html?))(?=$|[\s)'"`:,])/g
      )) {
        targets.push(candidate[1]);
      }
    }
  }
  return targets;
}

function isExternal(target: string): boolean {
  return (
    /^(https?:|mailto:|tel:|data:|file:|obsidian:|vscode:|cursor:)/i.test(target) ||
    target.startsWith('#')
  );
}

function isCandidate(target: string): boolean {
  return (
    /\.(md|html?)$/i.test(target) &&
    !/[<>*{}]/.test(target) &&
    !isExternal(target)
  );
}

function resolveCandidate(target: string, baseDir: string): string | null {
  const clean = target.replace(/^<|>$/g, '');
  if (clean.startsWith('/')) return null;
  // 已带仓库顶层目录（如 `wiki/...`、`doc-templates/...`）的写法按仓库根解析；
  // 其余相对路径按示例落点解析。
  if (REPO_TOP_DIRS.has(clean.split('/')[0]) && clean.includes('/')) {
    return posixResolve('', clean);
  }
  return posixResolve(baseDir, clean);
}

/**
 * 扫描一段 Markdown 的正文与围栏示例，返回所有不合格链接。
 * `bodyBase` 用于正文与 frontmatter；`fenceBase` 用于模板示例围栏。
 */
export function scanMarkdownText(
  markdown: string,
  options: { bodyBase: string; fenceBase: string; file?: string }
): LinkIssue[] {
  const issues: LinkIssue[] = [];
  const file = options.file ?? '<inline>';
  const body = stripInlineCode(stripFences(markdown));
  const bodyTargets = [...extractMarkdownLinks(body), ...extractFrontmatterPaths(markdown)];
  const fenceTargets = extractFencePaths(markdown);

  for (const [targets, baseDir] of [
    [bodyTargets, options.bodyBase],
    [fenceTargets, options.fenceBase],
  ] as const) {
    for (const raw of targets) {
      const target = raw.replace(/^<|>$/g, '');
      if (!isCandidate(target)) continue;
      const resolved = resolveCandidate(target, baseDir);
      const error = validateResolvedPath(resolved);
      if (error) issues.push({ file, target, resolved, error });
    }
  }
  return issues;
}

function scanFile(file: string, bodyBase: string, fenceBase: string): LinkIssue[] {
  const relFile = path.relative(REPO_ROOT, file).split(path.sep).join('/');
  return scanMarkdownText(fs.readFileSync(file, 'utf8'), {
    bodyBase,
    fenceBase,
    file: relFile,
  });
}

test('doc-templates 正文/围栏/frontmatter 相对链接按复制后的 KB 目标层级解析', () => {
  const issues: LinkIssue[] = [];
  for (const file of walkMarkdown(path.join(REPO_ROOT, 'doc-templates'))) {
    const baseDir = TEMPLATE_DEST[path.basename(file)] ?? 'doc-templates';
    issues.push(...scanFile(file, baseDir, baseDir));
  }
  assert.deepEqual(
    issues,
    [],
    issues.map((issue) => `${issue.file} → ${issue.target}（${issue.error}）`).join('\n')
  );
});

test('kb-skills 正文按文件目录、模板示例围栏按落点目录解析并拦截错层链接', () => {
  const issues: LinkIssue[] = [];
  for (const file of walkMarkdown(path.join(REPO_ROOT, 'kb-skills'))) {
    const relFile = path.relative(REPO_ROOT, file).split(path.sep).join('/');
    const bodyBase = path.relative(REPO_ROOT, path.dirname(file)).split(path.sep).join('/');
    const fenceBase = SKILL_FENCE_BASE[relFile] ?? bodyBase;
    issues.push(...scanFile(file, bodyBase, fenceBase));
  }
  assert.deepEqual(
    issues,
    [],
    issues.map((issue) => `${issue.file} → ${issue.target}（${issue.error}）`).join('\n')
  );
});

test('synova-study 技能围栏中的模板路径确实参与校验（非被剥掉）', () => {
  const file = path.join(REPO_ROOT, 'kb-skills/synova-study/SKILL.md');
  const markdown = fs.readFileSync(file, 'utf8');
  const wrongBaseIssues = scanMarkdownText(markdown, {
    bodyBase: 'spaces/study-plans',
    fenceBase: 'spaces',
    file: 'kb-skills/synova-study/SKILL.md',
  });
  assert.ok(
    wrongBaseIssues.some((issue) => issue.target.includes('wiki/_maps/example-map.md')),
    JSON.stringify(wrongBaseIssues)
  );
});

test('真实扫描器直接拒绝 spaces/study-plans 下的错层链接', () => {
  const frontmatterIssues = scanMarkdownText(
    '---\nmap: ../_maps/example-map.md\n---\n# 示例计划\n',
    { bodyBase: 'spaces/study-plans', fenceBase: 'spaces/study-plans', file: 'fixture.md' }
  );
  assert.ok(
    frontmatterIssues.some(
      (issue) =>
        issue.target === '../_maps/example-map.md' &&
        issue.resolved === 'spaces/_maps/example-map.md' &&
        issue.error.includes('_maps')
    ),
    JSON.stringify(frontmatterIssues)
  );

  const bodyIssues = scanMarkdownText('- [x](../wiki/a.md)\n', {
    bodyBase: 'spaces/study-plans',
    fenceBase: 'spaces/study-plans',
    file: 'fixture.md',
  });
  assert.ok(
    bodyIssues.some(
      (issue) =>
        issue.target === '../wiki/a.md' &&
        issue.resolved === 'spaces/wiki/a.md' &&
        issue.error.includes('错层嵌套')
    ),
    JSON.stringify(bodyIssues)
  );

  const fenceIssues = scanMarkdownText(
    '```markdown\n---\nmap: ../_maps/example-map.md\n---\n```\n',
    { bodyBase: 'self', fenceBase: 'spaces/study-plans', file: 'fixture.md' }
  );
  assert.ok(
    fenceIssues.some(
      (issue) =>
        issue.target === '../_maps/example-map.md' &&
        issue.resolved === 'spaces/_maps/example-map.md' &&
        issue.error.includes('_maps')
    ),
    JSON.stringify(fenceIssues)
  );
});

test('路径校验器拒绝越界、未知顶层与各类错层嵌套，保留合法路径', () => {
  assert.equal(posixResolve('spaces/study-plans', '../../wiki/demo/a.md'), 'wiki/demo/a.md');
  assert.equal(posixResolve('spaces/study-plans', '../../../escape.md'), null);
  assert.equal(validateResolvedPath(null), '越出仓库根');
  assert.equal(validateResolvedPath('unknown/a.md'), '未知顶层目录 unknown');
  assert.equal(validateResolvedPath('spaces/wiki/a.md'), '错层嵌套 spaces/wiki/a.md');
  assert.equal(validateResolvedPath('spaces/self/a.md'), '错层嵌套 spaces/self/a.md');
  assert.equal(validateResolvedPath('wiki/self/a.md'), '错层嵌套 wiki/self/a.md');
  assert.equal(validateResolvedPath('spaces/_maps/a.md'), '_maps 位置非法 spaces/_maps/a.md');
  assert.equal(validateResolvedPath('wiki/_maps/a.md'), null);
  assert.equal(validateResolvedPath('wiki/demo/_maps/a.md'), '_maps 位置非法 wiki/demo/_maps/a.md');
  assert.equal(validateResolvedPath('spaces/interview-sprints/question-bank.md'), null);
  assert.equal(validateResolvedPath('studio/example-slug/01-article.md'), null);
});