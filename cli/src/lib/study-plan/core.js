/**
 * Study Plan 共享解析核心（纯逻辑，零 Node 依赖）。
 *
 * Companion App 与 `synova` CLI 都用这里解析 `spaces/study-plans/*.md`：
 * Frontmatter 字段、显式 `## 学习阶段` 契约与无该节时的 fallback 结构
 * 必须保持单点定义，避免两端对“第几篇 / 第几个检查点”的判断漂移。
 *
 * 解析器不读取文件系统；调用方通过 `resolveLink` 把相对路径解析成
 * KB 内文档 id，并告知是否断链。
 */

export const STUDY_PLAN_DIR_REL = 'spaces/study-plans';
export const STUDY_SECTION_TITLE = '学习阶段';
export const PLAN_STATUSES = ['active', 'paused', 'completed'];
export const FALLBACK_STAGE_TITLE = '推荐阅读顺序';

const LINK_RE = /(?<!!)\[([^\]]+)\]\(([^)\n]+)\)/g;

/** Rejects absolute paths; `journal` / `map` may legitimately use `..`. */
function safeRelativePath(value, { allowParent = false } = {}) {
  if (typeof value !== 'string') return null;
  const raw = value.trim().replace(/\\/g, '/');
  if (!raw) return null;
  if (raw.startsWith('/') || /^[a-zA-Z]:\//.test(raw)) return null;
  const segments = raw.split('/');
  if (!allowParent && segments.some((segment) => segment === '..')) return null;
  return raw;
}

/** `lab_ref` is a logical name, never an absolute or escaping path. */
function safeLogicalRef(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim().replace(/\\/g, '/');
  if (!raw) return null;
  if (raw.startsWith('/') || /^[a-zA-Z]:\//.test(raw)) return null;
  if (raw.split('/').some((segment) => segment === '..')) return null;
  return raw;
}

/** Minimal YAML frontmatter reader (scalars + dash/inline string arrays). */
export function parseFrontmatter(markdown) {
  const text = String(markdown ?? '').replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return { data: {}, body: text };
  const end = text.indexOf('\n---', 4);
  if (end === -1) return { data: {}, body: text };
  const block = text.slice(4, end);
  const body = text.slice(end + 4).replace(/^\n+/, '');
  const data = {};
  let currentKey = null;
  for (const rawLine of block.split('\n')) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const arrayItem = line.match(/^\s*-\s+(.+)$/);
    if (arrayItem && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = [];
      data[currentKey].push(stripYamlScalar(arrayItem[1]));
      continue;
    }
    const pair = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!pair) continue;
    currentKey = pair[1];
    const value = pair[2].trim();
    if (!value) {
      data[currentKey] = [];
      continue;
    }
    if (value.startsWith('[') && value.endsWith(']')) {
      data[currentKey] = value
        .slice(1, -1)
        .split(',')
        .map((item) => stripYamlScalar(item))
        .filter(Boolean);
      continue;
    }
    data[currentKey] = stripYamlScalar(value);
  }
  return { data, body };
}

function stripYamlScalar(value) {
  const raw = String(value).trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    return raw.slice(1, -1);
  }
  return raw;
}

function parseStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim());
}

function inferPlanStatus(frontmatter) {
  const explicit = frontmatter?.plan_status;
  if (typeof explicit === 'string' && PLAN_STATUSES.includes(explicit.trim())) {
    return { status: explicit.trim(), statusSource: 'plan_status' };
  }
  const docStatus = frontmatter?.status;
  if (typeof docStatus === 'string') {
    const normalized = docStatus.trim();
    if (normalized === 'stale') return { status: 'paused', statusSource: 'status' };
    if (normalized === 'evergreen') return { status: 'completed', statusSource: 'status' };
  }
  return { status: 'active', statusSource: 'default' };
}

export function normalizePlanFrontmatter(frontmatter) {
  const fm = frontmatter && typeof frontmatter === 'object' ? frontmatter : {};
  const inferred = inferPlanStatus(fm);
  return {
    title: typeof fm.title === 'string' && fm.title.trim() ? fm.title.trim() : null,
    domain: typeof fm.domain === 'string' && fm.domain.trim() ? fm.domain.trim() : null,
    status: inferred.status,
    statusSource: inferred.statusSource,
    journal: safeRelativePath(fm.journal, { allowParent: true }),
    labRef: safeLogicalRef(fm.lab_ref),
    map: safeRelativePath(fm.map, { allowParent: true }),
    related: parseStringArray(fm.related),
  };
}

/** POSIX-style normalize without node:path; returns null when it escapes root. */
export function normalizePosixPath(input) {
  const parts = [];
  for (const segment of String(input).replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (parts.length === 0) return null;
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return parts.join('/');
}

/**
 * Resolves a Markdown link target into a KB-relative POSIX path. Returns null
 * for external links, pure anchors, non-document assets and paths escaping the
 * KB root. `.md`, `.html` and `.htm` are accepted so plan upstream materials
 * can point at read-only HTML sources.
 */
export function resolveRelativePath(fromRelPath, rawTarget) {
  let clean = String(rawTarget ?? '').trim();
  if (!clean) return null;

  const titleMatch = clean.match(/^(\S+)\s+["'][\s\S]*["']$/);
  if (titleMatch) clean = titleMatch[1];
  if (clean.startsWith('<') && clean.endsWith('>')) clean = clean.slice(1, -1).trim();

  if (
    /^(https?:|mailto:|tel:|data:|file:|obsidian:|vscode:|cursor:)/i.test(clean) ||
    clean.startsWith('#')
  ) {
    return null;
  }

  const hashIndex = clean.indexOf('#');
  if (hashIndex !== -1) clean = clean.slice(0, hashIndex);
  if (!clean) return null;

  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Keep the raw target when it is not valid URI encoding.
  }

  const lower = clean.toLowerCase();
  if (!/\.(md|html?)$/.test(lower)) return null;

  const baseDir = fromRelPath.includes('/')
    ? fromRelPath.slice(0, fromRelPath.lastIndexOf('/'))
    : '';
  const joined = clean.startsWith('/')
    ? normalizePosixPath(clean.slice(1))
    : normalizePosixPath(baseDir ? `${baseDir}/${clean}` : clean);
  return joined && joined.length > 0 ? joined : null;
}

function layerForPath(relPath) {
  return typeof relPath === 'string' ? relPath.split('/')[0] : null;
}

function docIdFromRelPath(relPath) {
  return String(relPath).replace(/\.(md|html?)$/i, '');
}

function kindForPath(relPath) {
  return /\.html?$/i.test(relPath) ? 'html' : 'md';
}

function resolveRef(fromRelPath, rawTarget, resolveLink) {
  const relPath = resolveRelativePath(fromRelPath, rawTarget);
  if (!relPath) return null;
  let resolved = null;
  if (typeof resolveLink === 'function') {
    resolved = resolveLink(fromRelPath, rawTarget);
  }
  const docId = resolved && typeof resolved.docId === 'string' ? resolved.docId : null;
  const broken = resolved ? Boolean(resolved.broken) : docId === null;
  return {
    relPath,
    docId,
    kind: resolved && resolved.kind ? resolved.kind : kindForPath(relPath),
    layer: layerForPath(relPath),
    broken,
  };
}

function extractLinks(text) {
  const withoutCode = text.replace(/`[^`\n]+`/g, ' ');
  const links = [];
  let match;
  LINK_RE.lastIndex = 0;
  while ((match = LINK_RE.exec(withoutCode)) !== null) {
    let rawTarget = match[2].trim();
    const titleMatch = rawTarget.match(/^(\S+)\s+["'][\s\S]*["']$/);
    if (titleMatch) rawTarget = titleMatch[1];
    if (rawTarget.startsWith('<') && rawTarget.endsWith('>')) {
      rawTarget = rawTarget.slice(1, -1).trim();
    }
    const hashIndex = rawTarget.indexOf('#');
    const pathPart = hashIndex === -1 ? rawTarget : rawTarget.slice(0, hashIndex);
    if (!pathPart) continue;
    if (/^(https?:|mailto:|tel:|data:|file:|obsidian:|vscode:|cursor:)/i.test(pathPart)) {
      continue;
    }
    if (!/\.(md|html?)$/i.test(pathPart)) continue;
    links.push({ label: match[1].trim() || rawTarget, rawTarget });
  }
  return links;
}

function stripInlineMarkup(text) {
  return String(text)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUpstreamLabel(text) {
  return /^(资料|上游)\s*[:：]/.test(text.trim());
}

function analyzeItem(rawText, options) {
  const text = rawText.trim();
  const checkbox = text.match(/^\[([ xX])\]\s*(.*)$/);
  const body = checkbox ? checkbox[2] : text;
  const isTask = Boolean(checkbox);
  const listType = options.listType ?? 'unordered';
  const links = extractLinks(body);
  const upstreamLabel = isUpstreamLabel(body);

  if (links.length > 0) {
    const ref = resolveRef(options.fromRelPath, links[0].rawTarget, options.resolveLink);
    if (!ref) return null;
    if (upstreamLabel || ref.layer === 'sources') {
      return { type: 'upstream', label: links[0].label, rawTarget: links[0].rawTarget, ref };
    }
    // Contract (#22 / ADR-0006): only ordered-list items or task-list items
    // contribute core learning docs. A plain unordered link is reference prose
    // and must not enter the linear sequence or consume an orderNumber.
    if (ref.kind === 'md' && (listType === 'ordered' || isTask)) {
      return { type: 'core', label: links[0].label, rawTarget: links[0].rawTarget, ref };
    }
    return null;
  }

  if (isTask) {
    const label = stripInlineMarkup(body);
    if (!label) return null;
    return { type: 'checkpoint', label };
  }

  return null;
}

/**
 * Extracts `## 学习阶段` stages from a study plan Markdown body.
 * The section ends at the next H1/H2; each `###` opens a stage.
 */
export function extractStages(markdown, fromRelPath, resolveLink) {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const stages = [];
  let stage = null;
  let inSection = false;
  let inFence = false;
  let itemLines = null;
  let itemListType = 'unordered';

  const flushItem = () => {
    if (!itemLines || !stage) {
      itemLines = null;
      return;
    }
    const text = itemLines.join('\n');
    itemLines = null;
    const analyzed = analyzeItem(text, {
      fromRelPath,
      resolveLink,
      listType: itemListType,
    });
    if (!analyzed) return;
    if (analyzed.type === 'checkpoint') {
      stage.checkpoints.push({ key: '', label: analyzed.label });
    } else if (analyzed.type === 'upstream') {
      stage.upstream.push({ ...analyzed.ref, label: analyzed.label, rawTarget: analyzed.rawTarget });
    } else if (analyzed.type === 'core') {
      stage.coreDocs.push({ ...analyzed.ref, label: analyzed.label, rawTarget: analyzed.rawTarget, orderNumber: null });
    }
  };

  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      if (itemLines) itemLines.push(line);
      continue;
    }

    const heading = line.match(/^ {0,3}(#{1,3})\s+(.+)$/);
    if (heading) {
      flushItem();
      const level = heading[1].length;
      const title = heading[2].replace(/\*\*/g, '').trim();
      if (level === 1 || level === 2) {
        const isStudySection = level === 2 && title === STUDY_SECTION_TITLE;
        inSection = isStudySection;
        stage = null;
        continue;
      }
      // H3 opens a stage only inside the explicit section.
      if (inSection) {
        stage = { index: stages.length + 1, title, upstream: [], coreDocs: [], checkpoints: [] };
        stages.push(stage);
      }
      continue;
    }

    if (!inSection || !stage) continue;

    const listItem = line.match(/^ {0,3}(?:(\d+)\.|([-*+]))\s+(.*)$/);
    if (listItem) {
      flushItem();
      itemListType = listItem[1] ? 'ordered' : 'unordered';
      itemLines = [listItem[3]];
      continue;
    }

    if (itemLines) {
      if (/^\s+\S/.test(line) || line.trim() === '') {
        itemLines.push(line);
      } else {
        flushItem();
      }
    }
  }
  flushItem();

  // Deterministic keys and document numbering are assigned after the stage is complete.
  for (const current of stages) {
    current.checkpoints = current.checkpoints.map((checkpoint, checkpointIndex) => ({
      key: `${current.index}.${checkpointIndex + 1}`,
      label: checkpoint.label,
    }));
    let order = 0;
    current.coreDocs = current.coreDocs.map((doc) => {
      if (doc.docId && !doc.broken) {
        order += 1;
        return { ...doc, orderNumber: order };
      }
      return { ...doc, orderNumber: null };
    });
  }
  return stages;
}

/**
 * Reads ordered route members from a map's `## 阅读路线` section.
 * Mirrors ADR-0002: top-level ordered list items, first relative `.md` link,
 * duplicates keep the first occurrence, broken links stay as placeholders.
 */
export function extractRouteMembers(markdown, fromRelPath, resolveLink) {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const members = [];
  const seen = new Set();
  let inSection = false;
  let inFence = false;
  let itemLines = null;

  const flush = () => {
    if (!itemLines) return;
    const text = itemLines.join('\n');
    itemLines = null;
    const links = extractLinks(text).filter((link) => /\.md$/i.test(link.rawTarget));
    if (links.length === 0) return;
    const ref = resolveRef(fromRelPath, links[0].rawTarget, resolveLink);
    if (!ref || ref.kind !== 'md') return;
    const key = ref.docId ?? `raw:${links[0].rawTarget}`;
    if (seen.has(key)) return;
    seen.add(key);
    members.push({ ...ref, label: links[0].label, rawTarget: links[0].rawTarget });
  };

  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const heading = line.match(/^ {0,3}(#{1,2})\s+(.+)$/);
    if (heading) {
      flush();
      if (inSection) break;
      const title = heading[2].replace(/\*\*/g, '').trim();
      if (heading[1].length === 2 && title === '阅读路线') inSection = true;
      continue;
    }
    if (!inSection) continue;

    const orderedItem = line.match(/^ {0,3}\d+\.\s+(.*)$/);
    if (orderedItem) {
      flush();
      itemLines = [orderedItem[1]];
      continue;
    }
    if (itemLines) {
      if (/^\s+\S/.test(line) || line.trim() === '') itemLines.push(line);
      else flush();
    }
  }
  flush();
  return members;
}

/** Builds the single compatibility stage used when `## 学习阶段` is absent. */
export function buildFallbackStage(members, title = FALLBACK_STAGE_TITLE) {
  const coreDocs = [];
  let order = 0;
  for (const member of members ?? []) {
    if (!member || typeof member.relPath !== 'string') continue;
    const doc = {
      label: typeof member.label === 'string' && member.label ? member.label : member.relPath,
      rawTarget: typeof member.rawTarget === 'string' ? member.rawTarget : member.relPath,
      relPath: member.relPath,
      docId: member.docId ?? null,
      kind: member.kind === 'html' ? 'html' : 'md',
      layer: member.layer ?? layerForPath(member.relPath),
      broken: Boolean(member.broken) || !member.docId,
      orderNumber: null,
    };
    if (!doc.broken && doc.docId) {
      order += 1;
      doc.orderNumber = order;
    }
    coreDocs.push(doc);
  }
  return {
    index: 1,
    title,
    upstream: [],
    coreDocs,
    checkpoints: [],
  };
}

function extractH1Title(body) {
  const lines = String(body ?? '').replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence) {
      const match = line.match(/^#\s+(.+)$/);
      if (match) return stripInlineMarkup(match[1]);
    }
  }
  return null;
}

function basenameWithoutExt(relPath) {
  const base = String(relPath).split('/').pop() ?? relPath;
  return base.replace(/\.md$/i, '');
}

function inferDomain(relPath, frontmatterDomain) {
  if (frontmatterDomain) return frontmatterDomain;
  const parts = String(relPath).split('/');
  return parts.length >= 3 ? parts[1] : 'spaces';
}

function hasStudySectionOutsideFence(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (
      new RegExp(`^ {0,3}##\\s+\\*{0,2}${STUDY_SECTION_TITLE}\\*{0,2}\\s*$`).test(line)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Parses one study plan into the shared plan model.
 *
 * @param {object} input
 * @param {string} input.relPath KB-relative `.md` path
 * @param {string} input.markdown full file content (frontmatter allowed)
 * @param {(from: string, rawTarget: string) => ({docId: string|null, broken?: boolean}|null)} [input.resolveLink]
 * @param {Array} [input.fallbackMembers] resolved reading members for fallback mode
 * @param {string} [input.fallbackTitle]
 */
export function parseStudyPlan(input) {
  const relPath = String(input.relPath).replace(/\\/g, '/');
  const parsed = parseFrontmatter(input.markdown ?? '');
  const data = input.frontmatter && typeof input.frontmatter === 'object' ? input.frontmatter : parsed.data;
  const body = input.bodyMarkdown ?? parsed.body;
  const fm = normalizePlanFrontmatter(data);
  const planId = typeof input.planId === 'string' && input.planId ? input.planId : docIdFromRelPath(relPath);
  const hasSection = hasStudySectionOutsideFence(body);
  const stages = hasSection
    ? extractStages(body, relPath, input.resolveLink)
    : input.fallbackMembers && input.fallbackMembers.length > 0
      ? [buildFallbackStage(input.fallbackMembers, input.fallbackTitle ?? FALLBACK_STAGE_TITLE)]
      : [];

  const title =
    fm.title ||
    extractH1Title(body) ||
    basenameWithoutExt(relPath);

  return {
    id: planId,
    relPath,
    title,
    domain: inferDomain(relPath, fm.domain),
    status: fm.status,
    statusSource: fm.statusSource,
    structureMode: hasSection ? 'explicit' : 'fallback',
    journal: fm.journal,
    labRef: fm.labRef,
    map: fm.map,
    related: fm.related,
    stages,
  };
}

export { docIdFromRelPath };