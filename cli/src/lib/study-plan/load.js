import fs from 'node:fs';
import path from 'node:path';

import { CliError } from '../errors.js';
import {
  loadLearningStateFile,
  saveLearningStateFile,
  setDocLearning,
} from '../learning-state/core.js';
import {
  parseFrontmatter,
  normalizePlanFrontmatter,
  parseStudyPlan,
  resolveRelativePath,
  extractRouteMembers,
  docIdFromRelPath,
} from './core.js';

/**
 * CLI 侧学习计划装载：扫描 `spaces/study-plans/`、解析相对链接并处理
 * `## 学习阶段` 缺失时的阅读路线 fallback。App 端走 KbIndexManager，
 * 两端共享同一个纯解析核心。
 */

export const PLAN_DIR_REL = 'spaces/study-plans';

function safeKbPath(kbRoot, relPath) {
  const normalized = String(relPath).replace(/\\/g, '/');
  if (
    !normalized ||
    normalized.startsWith('/') ||
    /^[a-zA-Z]:\//.test(normalized) ||
    normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    return null;
  }
  return path.join(kbRoot, ...normalized.split('/'));
}

function fileExists(kbRoot, relPath) {
  const filePath = safeKbPath(kbRoot, relPath);
  if (!filePath) return false;
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function readKbFile(kbRoot, relPath) {
  const filePath = safeKbPath(kbRoot, relPath);
  if (!filePath) return null;
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function firstHeadingTitle(markdown) {
  const match = String(markdown ?? '').match(/^#\s+(.+)$/m);
  return match ? match[1].replace(/\*\*/g, '').trim() : null;
}

const KB_LAYERS = ['sources', 'wiki', 'self', 'spaces'];
const DOC_STATUSES = ['inbox', 'digesting', 'evergreen', 'stale'];

function inferDocStatus(layer, rawStatus) {
  if (typeof rawStatus === 'string' && DOC_STATUSES.includes(rawStatus.trim())) {
    return rawStatus.trim();
  }
  return layer === 'sources' || layer === 'spaces' ? 'digesting' : 'evergreen';
}

function walkMarkdownFiles(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdownFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Lightweight KB-wide Markdown scan used by `synova study brief` to feed the
 * shared `selectStandaloneDocs` predicate. Mirrors the App index defaults:
 * sources/spaces default to `digesting`, wiki/self to `evergreen`.
 */
export function loadKbMarkdownDocs(kbRoot) {
  const docs = [];
  for (const layer of KB_LAYERS) {
    const layerDir = safeKbPath(kbRoot, layer);
    if (!layerDir) continue;
    for (const filePath of walkMarkdownFiles(layerDir)) {
      let stat;
      let content;
      try {
        stat = fs.statSync(filePath);
        content = fs.readFileSync(filePath, 'utf8');
      } catch {
        continue;
      }
      const relPath = path.relative(kbRoot, filePath).split(path.sep).join('/');
      const { data } = parseFrontmatter(content);
      const rawTitle = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null;
      docs.push({
        id: docIdFromRelPath(relPath),
        relPath,
        kind: 'md',
        layer,
        status: inferDocStatus(layer, data.status),
        mtimeMs: stat.mtimeMs,
        title: rawTitle ?? firstHeadingTitle(content) ?? path.posix.basename(relPath, '.md'),
      });
    }
  }
  return docs.sort((a, b) => a.id.localeCompare(b.id));
}

function buildResolver(kbRoot) {
  return (fromRelPath, rawTarget) => {
    const relPath = resolveRelativePath(fromRelPath, rawTarget);
    if (!relPath) return null;
    const exists = fileExists(kbRoot, relPath);
    return {
      docId: exists ? docIdFromRelPath(relPath) : null,
      broken: !exists,
      kind: /\.html?$/i.test(relPath) ? 'html' : 'md',
    };
  };
}

function fallbackFor(kbRoot, planRelPath, frontmatter, resolveLink) {
  const mapRel = frontmatter.map
    ? resolveRelativePath(planRelPath, frontmatter.map)
    : null;
  const relatedRels = frontmatter.related
    .map((target) => resolveRelativePath(planRelPath, target))
    .filter(Boolean);

  for (const candidateRel of [mapRel, ...relatedRels].filter(Boolean)) {
    const content = readKbFile(kbRoot, candidateRel);
    if (!content) continue;
    const members = extractRouteMembers(content, candidateRel, resolveLink);
    if (members.length > 0) {
      return { title: firstHeadingTitle(content) ?? path.posix.basename(candidateRel, '.md'), members };
    }
  }

  const members = relatedRels
    .map((relPath) => {
      const exists = fileExists(kbRoot, relPath);
      const layer = relPath.split('/')[0];
      return {
        label: path.posix.basename(relPath, '.md'),
        rawTarget: relPath,
        relPath,
        docId: exists ? docIdFromRelPath(relPath) : null,
        kind: /\.html?$/i.test(relPath) ? 'html' : 'md',
        layer,
        broken: !exists,
      };
    })
    .filter((member) => member.layer === 'wiki' || member.layer === 'self');
  return { title: undefined, members };
}

export function loadStudyPlans(kbRoot) {
  const dir = safeKbPath(kbRoot, PLAN_DIR_REL);
  if (!dir) return [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const resolveLink = buildResolver(kbRoot);
  const plans = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.endsWith('.md') || entry.name.startsWith('_')) continue;
    const relPath = `${PLAN_DIR_REL}/${entry.name}`;
    const content = readKbFile(kbRoot, relPath);
    if (content === null) continue;
    const { data, body } = parseFrontmatter(content);
    const frontmatter = normalizePlanFrontmatter(data);
    const fallback = fallbackFor(kbRoot, relPath, frontmatter, resolveLink);
    plans.push(
      parseStudyPlan({
        relPath,
        markdown: body,
        frontmatter: data,
        resolveLink,
        fallbackMembers: fallback.members,
        fallbackTitle: fallback.title,
      })
    );
  }
  return plans.sort((a, b) => a.id.localeCompare(b.id));
}

export function resolvePlan(plans, rawIdentifier) {
  if (!rawIdentifier) return null;
  const raw = String(rawIdentifier).trim();
  if (!raw) return null;
  const withoutExt = raw.replace(/\.md$/i, '').replace(/\\/g, '/');
  const exact = plans.find((plan) => plan.id === withoutExt || plan.relPath === raw);
  if (exact) return exact;
  return (
    plans.find(
      (plan) =>
        plan.relPath === withoutExt ||
        plan.relPath.replace(/\.md$/i, '') === withoutExt ||
        path.posix.basename(plan.relPath, '.md') === withoutExt
    ) ?? null
  );
}

export function loadReviewState(kbRoot) {
  const filePath = safeKbPath(kbRoot, '.kb/review-state.json');
  if (!filePath) return { version: 1, updatedAt: new Date().toISOString(), docs: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.docs) {
      return { version: 1, updatedAt: new Date().toISOString(), docs: {} };
    }
    return parsed;
  } catch {
    return { version: 1, updatedAt: new Date().toISOString(), docs: {} };
  }
}

function writeJsonAtomic(filePath, value) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, filePath);
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // best-effort cleanup
    }
  }
}

/**
 * Minimal CLI mirror of ReviewStore.enrollForReview: writes `enrolledAt` and a
 * next-day due date into `.kb/review-state.json`. Idempotent when the document
 * already has ratings or an enrollment.
 */
export function enrollForReview(kbRoot, docId, options = {}, now = new Date()) {
  const filePath = safeKbPath(kbRoot, '.kb/review-state.json');
  if (!filePath) throw new CliError('无法定位 .kb/review-state.json');
  const state = loadReviewState(kbRoot);
  const prev = state.docs[docId];
  if (prev && ((prev.reviewCount ?? 0) > 0 || prev.enrolledAt)) {
    return { state, enrolled: false };
  }
  const firstDueDays = Number.isFinite(options.firstDueDays) ? options.firstDueDays : 1;
  const dueAt = new Date(now.getTime() + firstDueDays * 24 * 60 * 60 * 1000);
  const base = prev ?? {
    docId,
    mastery: 'untested',
    dueDate: now.toISOString().slice(0, 10),
    dueAt: now.toISOString(),
    reviewCount: 0,
    streak: 0,
    fsrsCard: {
      due: now.toISOString(),
      stability: 0,
      difficulty: 0,
      scheduled_days: 0,
      reps: 0,
      lapses: 0,
      learning_steps: 0,
      state: 0,
    },
    logs: [],
  };
  state.docs[docId] = {
    ...base,
    docId,
    mastery: 'untested',
    dueDate: dueAt.toISOString().slice(0, 10),
    dueAt: dueAt.toISOString(),
    enrolledAt: now.toISOString(),
  };
  state.version = state.version ?? 1;
  state.updatedAt = now.toISOString();
  writeJsonAtomic(filePath, state);
  return { state, enrolled: true };
}

export function updateDocLearningState(kbRoot, docId, patch, now = new Date()) {
  const loaded = loadLearningStateFile(kbRoot, now);
  const next = setDocLearning(loaded.state, docId, patch, now);
  return saveLearningStateFile(kbRoot, next, now).state;
}

export { defaultPlanProgress, getPlanProgress } from '../learning-state/model.js';