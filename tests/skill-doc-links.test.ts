import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * 模板与公开技能相对链接解析：
 * - `doc-templates/*.md` 按“复制到私有 KB 的目标目录”解析（例如学习计划模板
 *   实际落在 `spaces/study-plans/`），因此 `../../wiki/...` 必须回到四层之一；
 * - `kb-skills/**` 按文件自身目录解析，仓库内引用必须真实存在；
 * - 同时抽取 frontmatter 中形如 `.md`/`.html` 的相对路径，防止模板再次错层。
 */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KB_LAYERS = new Set(['sources', 'wiki', 'self', 'spaces', 'studio']);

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

function walkMarkdown(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMarkdown(full, out);
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

function posixResolve(fromDir: string, target: string): string | null {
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

function stripCode(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
}

function extractLinkTargets(markdown: string): string[] {
  const targets: string[] = [];
  const body = stripCode(markdown);
  const linkRe = /(?<!!)\[([^\]]+)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
  for (const match of body.matchAll(linkRe)) targets.push(match[2]);

  const frontmatter = markdown.match(/^---\n([\s\S]*?)\n---/);
  if (frontmatter) {
    for (const line of frontmatter[1].split('\n')) {
      const match = line.match(/^\s*(?:-\s+)?[A-Za-z0-9_-]+\s*:\s*(.+)$/);
      if (!match) continue;
      const value = match[1].trim().replace(/^["']|["']$/g, '');
      if (/\.(md|html?)$/i.test(value)) targets.push(value);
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

function relativeTargets(file: string, baseDir: string): Array<{ target: string; resolved: string | null }> {
  const markdown = fs.readFileSync(file, 'utf8');
  return extractLinkTargets(markdown)
    .map((raw) => raw.replace(/^<|>$/g, ''))
    .filter((target) => !isExternal(target))
    .map((target) => ({
      target,
      resolved: target.startsWith('/') ? null : posixResolve(baseDir, target),
    }));
}

test('doc-templates 相对链接按复制后的 KB 目标层级可解析', () => {
  const failures: string[] = [];
  for (const file of walkMarkdown(path.join(REPO_ROOT, 'doc-templates'))) {
    const relFile = path.relative(REPO_ROOT, file).split(path.sep).join('/');
    const baseDir = TEMPLATE_DEST[path.basename(file)] ?? 'doc-templates';
    for (const { target, resolved } of relativeTargets(file, baseDir)) {
      if (!resolved) {
        failures.push(`${relFile} → ${target}（越出仓库根）`);
        continue;
      }
      const first = resolved.split('/')[0];
      const exists = fs.existsSync(path.join(REPO_ROOT, resolved));
      if (!exists && !KB_LAYERS.has(first)) {
        failures.push(`${relFile} → ${target}（解析到未知层级 ${resolved}）`);
      }
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('kb-skills 相对链接均指向存在的仓库文件或四层知识库路径', () => {
  const failures: string[] = [];
  for (const file of walkMarkdown(path.join(REPO_ROOT, 'kb-skills'))) {
    const relFile = path.relative(REPO_ROOT, file).split(path.sep).join('/');
    const baseDir = path.relative(REPO_ROOT, path.dirname(file)).split(path.sep).join('/');
    for (const { target, resolved } of relativeTargets(file, baseDir)) {
      if (!resolved) {
        failures.push(`${relFile} → ${target}（越出仓库根）`);
        continue;
      }
      const first = resolved.split('/')[0];
      const exists = fs.existsSync(path.join(REPO_ROOT, resolved));
      if (!exists && !KB_LAYERS.has(first)) {
        failures.push(`${relFile} → ${target}（解析到未知层级 ${resolved}）`);
      }
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('链接解析器会拒绝错误层级路径（防回归）', () => {
  assert.equal(posixResolve('spaces/study-plans', '../../wiki/demo/a.md'), 'wiki/demo/a.md');
  assert.equal(posixResolve('spaces/study-plans', '../../self/journal/a.md'), 'self/journal/a.md');
  assert.equal(posixResolve('doc-templates', '../../../escape.md'), null);
  assert.equal(posixResolve('doc-templates', '01-project-walkthrough.template.md'), 'doc-templates/01-project-walkthrough.template.md');
});