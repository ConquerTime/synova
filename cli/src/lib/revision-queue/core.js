import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 修订队列共享核心契约。
 *
 * Companion App 后端与 `synova` CLI 都从这里读取/写入同一份 `.kb/revision-queue.json`：
 * 数据模型、状态机、四层路径护栏、已关闭项留存裁剪、原子写与交接 Prompt 渲染
 * 必须保持单点定义，避免两端行为漂移。
 */

export const QUEUE_VERSION = 1;
export const QUEUE_DIR_REL = '.kb';
export const QUEUE_FILE_REL = '.kb/revision-queue.json';
export const QUEUE_LOCK_REL = '.kb/revision-queue.lock';
export const CLOSED_RETENTION_DAYS = 30;
export const CLOSED_RETENTION_LIMIT = 100;

export const CORE_LAYERS = ['sources', 'wiki', 'self', 'spaces'];
export const REVISION_STATUSES = ['open', 'needs-info', 'applied', 'resolved', 'dismissed'];
export const ACTIVE_STATUSES = ['open', 'needs-info', 'applied'];
export const CLOSED_STATUSES = ['resolved', 'dismissed'];
export const REVISION_CHANNELS = [
  'doc-reader',
  'ai-recall',
  'health-ledger',
  'interview-debrief',
  'cli',
  'manual',
];
export const REVISION_KINDS = ['revision', 'question', 'note'];
export const REVISION_INTENTS = ['deepen', 'verify', 'distill-wiki', 'fix-link'];
export const STUDY_INTENTS = ['explain', 'analogy', 'practice', 'check-understanding', 'pitfall-note'];
export const INTENT_CHIPS = [...REVISION_INTENTS, ...STUDY_INTENTS];
export const ANCHOR_KINDS = ['document', 'section', 'selection'];

/** Intents that only want an answer; their handoff must forbid document edits. */
export const ANSWER_ONLY_INTENTS = ['explain', 'analogy', 'practice', 'check-understanding'];

export function isAnswerOnlyIntent(intent) {
  return ANSWER_ONLY_INTENTS.includes(intent);
}

const ANSWER_ONLY_GUARDRAIL =
  '- 只回答，不要修改任何文档：不要改 Markdown，也不要改 `sources/`、`wiki/`、`self/`、`spaces/` 下的文件。';
const ANSWER_ONLY_BATCH_RULE =
  '求通俗解释、求类比对比、求实践题 / 带练、核对我的理解 这四类意图只回答，不要修改任何文档；上报时不要带 `--files`。';

export const KIND_LABELS = {
  revision: '备注',
  question: '伴学疑问',
  note: '伴学笔记',
};

export const STATUS_LABELS = {
  open: '待处理',
  'needs-info': '待补充',
  applied: '待验收',
  resolved: '已验收',
  dismissed: '已忽略',
};

export const CHANNEL_LABELS = {
  'doc-reader': '文档阅读',
  'ai-recall': 'AI 抽测',
  'health-ledger': '健康台账',
  'interview-debrief': '面试复盘',
  cli: '终端新增',
  manual: '手动新增',
};

export const INTENT_LABELS = {
  deepen: '补充深化',
  verify: '修正核实',
  'distill-wiki': '提炼进 wiki',
  'fix-link': '修复链接',
  explain: '求通俗解释',
  analogy: '求类比对比',
  practice: '求实践题 / 带练',
  'check-understanding': '核对我的理解',
  'pitfall-note': '记录笔记 / 踩坑',
};

/** Transition table keeps illegal jumps out of both the App and the CLI. */
const TRANSITIONS = {
  ask: { from: ['open'], to: 'needs-info', requires: 'question', history: 'agent-question' },
  reply: { from: ['needs-info'], to: 'open', requires: 'reply', history: 'user-reply' },
  apply: { from: ['open'], to: 'applied', requires: 'summary', history: 'applied' },
  accept: { from: ['applied'], to: 'resolved', history: 'accepted' },
  reject: { from: ['applied'], to: 'open', requires: 'comment', history: 'rejected' },
  dismiss: { from: ['open', 'needs-info', 'applied'], to: 'dismissed', history: 'dismissed' },
  restore: { from: ['resolved', 'dismissed'], to: 'open', history: 'restored' },
  'manual-close': { from: ['open'], to: 'resolved', history: 'manual-close' },
};

export class RevisionQueueError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RevisionQueueError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new RevisionQueueError(code, message);
}

function nowIso(now) {
  return (now instanceof Date ? now : new Date(now ?? Date.now())).toISOString();
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function truncate(value, maxLength) {
  const text = String(value ?? '').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

export function emptyQueue(now = new Date()) {
  return {
    version: QUEUE_VERSION,
    updatedAt: nowIso(now),
    items: [],
  };
}

export function queueFilePath(kbRoot) {
  return path.join(kbRoot, ...QUEUE_FILE_REL.split('/'));
}

/** Returns the four-layer name for a normalized path, or null for non-core paths. */
export function layerForPath(relPath) {
  if (typeof relPath !== 'string') return null;
  const first = relPath.replace(/\\/g, '/').split('/')[0];
  return CORE_LAYERS.includes(first) ? first : null;
}

export function docKindForPath(relPath) {
  return /\.html?$/i.test(relPath) ? 'html' : 'md';
}

export function docIdFromRelPath(relPath) {
  return String(relPath).replace(/\.md$/i, '');
}

/**
 * Normalizes a KB-relative document path and rejects absolute paths, traversal,
 * `studio/`, and anything outside the four core layers.
 */
export function normalizeKbRelPath(input) {
  if (typeof input !== 'string') {
    fail('invalid-path', '文档路径必须是字符串');
  }
  const raw = input.trim().replace(/\\/g, '/');
  if (!raw) fail('invalid-path', '文档路径不能为空');
  if (raw.startsWith('/') || /^[a-zA-Z]:\//.test(raw)) {
    fail('invalid-path', '文档路径必须是知识库内的相对路径');
  }
  const segments = raw.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    fail('invalid-path', '文档路径不能包含空段、`.` 或 `..`');
  }
  const layer = segments[0];
  if (layer === 'studio') {
    fail('invalid-path', 'studio/ 创作层在第一版保持隔离，不接入备注队列');
  }
  if (!CORE_LAYERS.includes(layer)) {
    fail('invalid-path', '仅支持 sources/ wiki/ self/ spaces/ 四层内的文档路径');
  }
  if (!/\.(md|html?)$/i.test(raw)) {
    fail('invalid-path', '备注只能绑定 .md 文档；sources/ 下可额外绑定 .html/.htm');
  }
  if (/\.html?$/i.test(raw) && layer !== 'sources') {
    fail('invalid-path', '只有 sources/ 允许 .html/.htm 原始资料');
  }
  return segments.join('/');
}

/** Validates a wiki target path used by sources/ digest revisions. */
export function normalizeWikiTargetPath(input) {
  if (typeof input !== 'string' || !input.trim()) {
    fail('invalid-target', '目标 wiki 路径不能为空');
  }
  let normalized;
  try {
    normalized = normalizeKbRelPath(input);
  } catch (err) {
    if (err instanceof RevisionQueueError) {
      fail('invalid-target', err.message);
    }
    throw err;
  }
  if (!normalized.startsWith('wiki/') || !/\.md$/i.test(normalized)) {
    fail('invalid-target', '目标路径必须是 wiki/ 下的 .md 文档');
  }
  return normalized;
}

function normalizeAnchor(input, docKind) {
  const anchor = input && typeof input === 'object' ? input : { kind: 'document' };
  const kind = ANCHOR_KINDS.includes(anchor.kind) ? anchor.kind : 'document';
  if (docKind === 'html' && kind !== 'document') {
    fail('invalid-anchor', 'sources/ 下的 .html/.htm 仅支持整篇文档级锚点');
  }
  if (kind === 'document') {
    return { kind: 'document' };
  }
  if (kind === 'section') {
    const heading = cleanText(anchor.heading, 300);
    if (!heading) fail('invalid-anchor', '小节级锚点必须包含小节标题');
    const headingId = cleanText(anchor.headingId, 200);
    return { kind: 'section', heading, ...(headingId ? { headingId } : {}) };
  }
  const quote = cleanText(anchor.quote, 2000);
  if (!quote) fail('invalid-anchor', '选区级锚点必须包含原文摘录');
  const heading = cleanText(anchor.heading, 300);
  const headingId = cleanText(anchor.headingId, 200);
  const contextBefore = cleanText(anchor.contextBefore, 400);
  const contextAfter = cleanText(anchor.contextAfter, 400);
  return {
    kind: 'selection',
    quote,
    ...(heading ? { heading } : {}),
    ...(headingId ? { headingId } : {}),
    ...(contextBefore ? { contextBefore } : {}),
    ...(contextAfter ? { contextAfter } : {}),
  };
}

function normalizeAiSnapshot(input) {
  if (!input || typeof input !== 'object') return null;
  const snapshot = {};
  const question = cleanText(input.question, 8000);
  const answer = cleanText(input.answer, 8000);
  const critique = cleanText(input.critique, 8000);
  if (question) snapshot.question = question;
  if (answer) snapshot.answer = answer;
  if (critique) snapshot.critique = critique;
  return Object.keys(snapshot).length > 0 ? snapshot : null;
}

/**
 * Validates and normalizes create input. Returned object has no id/status yet;
 * `createRevisionItem` adds those.
 */
export function validateRevisionInput(input) {
  if (!input || typeof input !== 'object') {
    fail('invalid-input', '备注参数必须是对象');
  }
  const relPath = normalizeKbRelPath(input.relPath);
  const layer = layerForPath(relPath);
  const docKind = docKindForPath(relPath);
  let channel = 'manual';
  if (input.channel !== undefined && input.channel !== null && input.channel !== '') {
    if (!REVISION_CHANNELS.includes(input.channel)) {
      fail('invalid-channel', `未知的备注来源渠道：${input.channel}`);
    }
    channel = input.channel;
  }
  const kind = REVISION_KINDS.includes(input.kind) ? input.kind : 'revision';
  const planId = cleanText(input.planId, 500) || null;
  const note = cleanText(input.note, 4000);
  if (!note) fail('note-required', '请填写一句话备注');

  let intent = null;
  if (input.intent !== undefined && input.intent !== null && input.intent !== '') {
    if (!INTENT_CHIPS.includes(input.intent)) {
      fail('invalid-intent', `未知的快捷意图：${input.intent}`);
    }
    intent = input.intent;
  }

  let targetPath = null;
  if (input.targetPath !== undefined && input.targetPath !== null && String(input.targetPath).trim()) {
    if (layer !== 'sources') {
      fail('invalid-target', '只有 sources/ 备注可以填写目标 wiki/ 路径');
    }
    targetPath = normalizeWikiTargetPath(String(input.targetPath));
  }

  const dedupeKey = cleanText(input.dedupeKey, 500) || null;

  return {
    channel,
    kind,
    planId,
    relPath,
    layer,
    docKind,
    anchor: normalizeAnchor(input.anchor, docKind),
    targetPath,
    intent,
    note,
    aiSnapshot: normalizeAiSnapshot(input.aiSnapshot),
    dedupeKey,
  };
}

export function guardrailsForItem(item) {
  return {
    readOnlySource: item.layer === 'sources',
    digestIntoWiki: item.layer === 'sources',
    htmlDocumentOnly: item.docKind === 'html',
    noFabrication: item.layer === 'self',
  };
}

export function createRevisionItem(input, now = new Date()) {
  const normalized = validateRevisionInput(input);
  const at = nowIso(now);
  return {
    id: `rq_${crypto.randomUUID()}`,
    ...normalized,
    status: 'open',
    changeSummary: null,
    changedFiles: [],
    history: [
      {
        type: 'created',
        at,
        channel: normalized.channel,
      },
    ],
    createdAt: at,
    updatedAt: at,
    closedAt: null,
  };
}

function findItem(queue, id) {
  const item = queue.items.find((candidate) => candidate.id === id);
  if (!item) fail('not-found', `未找到备注：${id}`);
  return item;
}

/**
 * Adds an item. Health-ledger style callers may pass `dedupeKey`; an active
 * item with the same key on the same document short-circuits to that item.
 * Ordinary captures never dedupe, so one document can hold many revisions.
 */
export function addRevisionItem(queue, input, now = new Date()) {
  const normalized = validateRevisionInput(input);
  if (normalized.dedupeKey) {
    const existing = queue.items.find(
      (item) =>
        item.dedupeKey === normalized.dedupeKey &&
        item.relPath === normalized.relPath &&
        ACTIVE_STATUSES.includes(item.status)
    );
    if (existing) {
      return { queue, item: existing, deduped: true };
    }
  }
  const item = createRevisionItem(normalized, now);
  queue.items.unshift(item);
  queue.updatedAt = nowIso(now);
  return { queue, item, deduped: false };
}

function appendHistory(item, type, at, extra = {}) {
  item.history.push({ type, at, ...extra });
}

function normalizeChangedFile(input) {
  const raw = cleanText(input, 500).replace(/\\/g, '/');
  if (!raw) fail('invalid-file', '改动文件路径不能为空');
  try {
    return normalizeKbRelPath(raw);
  } catch (err) {
    if (err instanceof RevisionQueueError) {
      fail('invalid-file', `改动文件必须是四层内合法相对路径：${raw}（${err.message}）`);
    }
    throw err;
  }
}

/**
 * Applies one action to an item and enforces the state machine. Throws
 * `RevisionQueueError` with code `invalid-transition` for illegal jumps.
 */
export function transitionRevisionItem(queue, id, action, payload = {}, now = new Date()) {
  const rule = TRANSITIONS[action];
  if (!rule) fail('invalid-action', `未知的状态操作：${action}`);
  const item = findItem(queue, id);
  if (!rule.from.includes(item.status)) {
    fail(
      'invalid-transition',
      `不能从 ${item.status} 执行 ${action}（允许的来源状态：${rule.from.join('/')}）`
    );
  }
  const at = nowIso(now);

  if (rule.requires) {
    const value = cleanText(payload[rule.requires], 8000);
    if (!value) {
      const labels = { question: '追问问题', reply: '事实回复', summary: '变更摘要', comment: '打回追评' };
      fail('missing-payload', `请提供${labels[rule.requires] ?? rule.requires}`);
    }
    if (rule.requires === 'question') {
      appendHistory(item, rule.history, at, { text: value });
    } else if (rule.requires === 'reply') {
      appendHistory(item, rule.history, at, { text: value });
    } else if (rule.requires === 'summary') {
      const files = Array.isArray(payload.files)
        ? payload.files
            .map((file) => cleanText(file, 500))
            .filter(Boolean)
            .map((file) => normalizeChangedFile(file))
        : [];
      item.changeSummary = value;
      item.changedFiles = files;
      appendHistory(item, rule.history, at, { summary: value, files });
    } else if (rule.requires === 'comment') {
      appendHistory(item, rule.history, at, { text: value });
      item.changeSummary = null;
      item.changedFiles = [];
    }
  } else if (action === 'accept' || action === 'manual-close') {
    const comment = cleanText(payload.comment ?? payload.text, 4000);
    appendHistory(item, rule.history, at, comment ? { text: comment } : {});
  } else if (action === 'dismiss') {
    const reason = cleanText(payload.reason ?? payload.text, 4000);
    appendHistory(item, rule.history, at, reason ? { text: reason } : {});
  } else if (action === 'restore') {
    appendHistory(item, rule.history, at);
  }

  item.status = rule.to;
  item.updatedAt = at;
  item.closedAt = CLOSED_STATUSES.includes(rule.to) ? at : null;
  queue.updatedAt = at;
  return { queue, item };
}

export function queueCounts(items) {
  const counts = {
    total: items.length,
    open: 0,
    'needs-info': 0,
    applied: 0,
    resolved: 0,
    dismissed: 0,
    active: 0,
    closed: 0,
  };
  for (const item of items) {
    if (counts[item.status] !== undefined) counts[item.status] += 1;
    if (ACTIVE_STATUSES.includes(item.status)) counts.active += 1;
    if (CLOSED_STATUSES.includes(item.status)) counts.closed += 1;
  }
  return counts;
}

/**
 * Keeps only the most recent closed items: at most 100 and no older than 30 days.
 * Active items are never pruned. Mutates and returns the queue.
 */
export function pruneClosedItems(queue, now = new Date()) {
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const cutoff = nowMs - CLOSED_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const closed = [];
  const kept = [];
  for (const item of queue.items) {
    if (!CLOSED_STATUSES.includes(item.status)) {
      kept.push(item);
      continue;
    }
    const closedMs = Date.parse(item.closedAt ?? item.updatedAt ?? item.createdAt);
    if (!Number.isFinite(closedMs) || closedMs < cutoff) continue;
    closed.push({ item, closedMs });
  }
  closed.sort((a, b) => b.closedMs - a.closedMs);
  for (const entry of closed.slice(0, CLOSED_RETENTION_LIMIT)) {
    kept.push(entry.item);
  }
  const pruned = queue.items.length - kept.length;
  queue.items = kept;
  return { queue, pruned };
}

export function clearClosedItems(queue, now = new Date()) {
  const before = queue.items.length;
  queue.items = queue.items.filter((item) => !CLOSED_STATUSES.includes(item.status));
  queue.updatedAt = nowIso(now);
  return { queue, removed: before - queue.items.length };
}

function normalizeStoredItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || typeof raw.relPath !== 'string') return null;
  if (!REVISION_STATUSES.includes(raw.status)) return null;
  const layer = layerForPath(raw.relPath);
  if (!layer) return null;
  const history = Array.isArray(raw.history) ? raw.history.filter((entry) => entry && typeof entry === 'object') : [];
  return {
    ...raw,
    kind: REVISION_KINDS.includes(raw.kind) ? raw.kind : 'revision',
    planId: typeof raw.planId === 'string' && raw.planId.trim() ? raw.planId.trim() : null,
    layer,
    docKind: raw.docKind === 'html' ? 'html' : docKindForPath(raw.relPath),
    changedFiles: Array.isArray(raw.changedFiles)
      ? raw.changedFiles.filter((file) => typeof file === 'string')
      : [],
    history,
    closedAt: typeof raw.closedAt === 'string' ? raw.closedAt : null,
  };
}

function normalizeQueue(raw, { salvage = false } = {}) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) {
    fail('corrupt-queue', '备注队列文件结构无效');
  }
  const items = [];
  const dropped = [];
  for (const candidate of raw.items) {
    const item = normalizeStoredItem(candidate);
    if (item) items.push(item);
    else if (!salvage) fail('corrupt-queue', '备注队列包含无法识别的条目');
    else dropped.push(candidate);
  }
  return {
    queue: {
      version: QUEUE_VERSION,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
      items,
    },
    dropped,
  };
}

function backupQueueFile(filePath, raw) {
  const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12);
  const backup = `${filePath}.corrupt-${hash}`;
  try {
    if (!fs.existsSync(backup)) fs.copyFileSync(filePath, backup);
  } catch {
    // Best effort: recovery continues even when the backup cannot be kept.
  }
  return backup;
}

/**
 * Reads the queue without ever writing it. Missing file → empty queue without
 * creating it. Corrupt/partially invalid files → a content-hashed backup is
 * kept and the salvageable items are returned; the next locked mutation writes
 * the cleaned queue, so reads can never race a concurrent writer.
 */
export function loadQueueFile(kbRoot, now = new Date()) {
  const filePath = queueFilePath(kbRoot);
  if (!fs.existsSync(filePath)) {
    return { queue: emptyQueue(now), recovered: 'missing', filePath };
  }
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    // Read failures must never be turned into an empty queue: a subsequent
    // mutation would overwrite a file that may still be valid on disk.
    fail('queue-read-failed', `无法读取备注队列文件：${err instanceof Error ? err.message : err}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return recoverCorruptQueue(filePath, now, raw);
  }
  try {
    const { queue, dropped } = normalizeQueue(parsed, { salvage: true });
    if (dropped.length > 0) {
      const backup = backupQueueFile(filePath, raw);
      return { queue, recovered: 'partial', filePath, backup, dropped: dropped.length };
    }
    return { queue, recovered: null, filePath };
  } catch {
    return recoverCorruptQueue(filePath, now, raw);
  }
}

function recoverCorruptQueue(filePath, now, raw) {
  const backup = raw ? backupQueueFile(filePath, raw) : undefined;
  return { queue: emptyQueue(now), recovered: 'corrupt', filePath, backup };
}

function writeQueueAtomic(kbRoot, queue) {
  const dir = path.join(kbRoot, QUEUE_DIR_REL);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = queueFilePath(kbRoot);
  const tmp = path.join(dir, `.revision-queue.${process.pid}.${Date.now()}.tmp`);
  const payload = `${JSON.stringify(queue, null, 2)}\n`;
  try {
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, filePath);
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup failures
    }
  }
}

const LOCK_TIMEOUT_MS = 10000;
const LOCK_STALE_MS = 5000;
const LOCK_HARD_STALE_MS = 60000;
const RECLAIM_STALE_MS = 2000;
const LOCK_RETRY_MS = 25;

function sleepSync(ms) {
  const buffer = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(buffer), 0, 0, ms);
}

function makeLockToken() {
  return `${process.pid}:${Date.now()}:${crypto.randomUUID()}`;
}

/**
 * A lock is stale when its owner is provably gone, or when it exceeds a hard
 * age cap. The age cap prevents an OS-recycled PID from wedging the queue
 * forever. Legitimate holders only keep the lock for a single tiny write.
 */
export function queueLockIsStale(lockPath) {
  let stat;
  try {
    stat = fs.statSync(lockPath);
  } catch {
    return true;
  }
  const age = Date.now() - stat.mtimeMs;
  if (age > LOCK_HARD_STALE_MS) return true;

  let content;
  try {
    content = fs.readFileSync(lockPath, 'utf8').trim();
  } catch {
    return true;
  }
  const pid = Number.parseInt(content.split(':')[0], 10);
  if (!Number.isInteger(pid) || pid <= 0) return age > LOCK_STALE_MS;
  try {
    process.kill(pid, 0);
    return false;
  } catch (err) {
    const code = err && err.code;
    if (code === 'EPERM' || code === 'EACCES') return false;
    if (code === 'ESRCH') return true;
    // Unknown access errors are treated as alive until the hard age cap.
    return false;
  }
}

function releaseQueueLock(lockPath, token) {
  try {
    const current = fs.readFileSync(lockPath, 'utf8').trim();
    if (current === token) fs.unlinkSync(lockPath);
  } catch {
    // The lock was already released or replaced; never unlink someone else's.
  }
}

/** Releases the reclaim gate only when it still belongs to this reclaimer. */
function releaseReclaimGate(gatePath, token) {
  try {
    if (fs.readFileSync(gatePath, 'utf8').trim() === token) fs.unlinkSync(gatePath);
  } catch {
    // Already released or replaced; never unlink someone else's gate.
  }
}

/** Reclaims a stale gate only when its content stayed unchanged from check to unlink. */
function reclaimStaleGate(gatePath) {
  let before;
  try {
    before = fs.readFileSync(gatePath, 'utf8');
    const stat = fs.statSync(gatePath);
    if (Date.now() - stat.mtimeMs <= RECLAIM_STALE_MS) return;
    const after = fs.readFileSync(gatePath, 'utf8');
    if (after === before) fs.unlinkSync(gatePath);
  } catch {
    // Another reclaimer already cleaned it up.
  }
}

/**
 * Serializes stale-lock reclamation with a short-lived gate file. The gate is
 * token-checked on release; a stalled reclaimer can never delete the gate of
 * the next one.
 */
function reclaimQueueLock(lockPath) {
  const gatePath = `${lockPath}.reclaim`;
  const gateToken = makeLockToken();
  let gateFd;
  try {
    gateFd = fs.openSync(gatePath, 'wx');
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      reclaimStaleGate(gatePath);
    }
    return false;
  }
  try {
    fs.writeFileSync(gateFd, `${gateToken}\n`);
    fs.closeSync(gateFd);
    gateFd = null;

    let before;
    try {
      before = fs.readFileSync(lockPath, 'utf8');
    } catch {
      return true;
    }
    if (!queueLockIsStale(lockPath)) return false;
    let after;
    try {
      after = fs.readFileSync(lockPath, 'utf8');
    } catch {
      return true;
    }
    // Only unlink the exact stale content we inspected; a new token means a
    // competitor already reclaimed and re-acquired the lock.
    if (after !== before) return false;
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // Already gone.
    }
    return true;
  } finally {
    if (gateFd !== null) {
      try {
        fs.closeSync(gateFd);
      } catch {
        // ignore close failures
      }
    }
    releaseReclaimGate(gatePath, gateToken);
  }
}

/**
 * Serializes read-modify-write cycles across the App and CLI processes with an
 * exclusive lock file. Atomic rename prevents corruption; this lock prevents a
 * later writer from silently overwriting a concurrent update.
 */
export function withQueueFileLock(kbRoot, fn, options = {}) {
  const dir = path.join(kbRoot, QUEUE_DIR_REL);
  fs.mkdirSync(dir, { recursive: true });
  const lockPath = path.join(dir, path.basename(QUEUE_LOCK_REL));
  const token = makeLockToken();
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : LOCK_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let fd;
    try {
      fd = fs.openSync(lockPath, 'wx');
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      if (Date.now() >= deadline) {
        fail('queue-locked', '备注队列正被其他进程写入，请稍后重试');
      }
      reclaimQueueLock(lockPath);
      sleepSync(LOCK_RETRY_MS);
      continue;
    }
    try {
      fs.writeFileSync(fd, `${token}\n`);
    } finally {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close failures
      }
    }
    break;
  }
  try {
    return fn();
  } finally {
    releaseQueueLock(lockPath, token);
  }
}

/** Async variant for the Next.js server: waiting must never block the event loop. */
export async function withQueueFileLockAsync(kbRoot, fn, options = {}) {
  const fsp = fs.promises;
  const dir = path.join(kbRoot, QUEUE_DIR_REL);
  await fsp.mkdir(dir, { recursive: true });
  const lockPath = path.join(dir, path.basename(QUEUE_LOCK_REL));
  const token = makeLockToken();
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : LOCK_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let handle;
    try {
      handle = await fsp.open(lockPath, 'wx');
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      if (Date.now() >= deadline) {
        fail('queue-locked', '备注队列正被其他进程写入，请稍后重试');
      }
      reclaimQueueLock(lockPath);
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
      continue;
    }
    try {
      await handle.writeFile(`${token}\n`);
    } finally {
      await handle.close().catch(() => {});
    }
    break;
  }
  try {
    return await fn();
  } finally {
    releaseQueueLock(lockPath, token);
  }
}

/** Prunes closed items, stamps updatedAt, and writes via tmp + rename. */
export function saveQueueFile(kbRoot, queue, now = new Date()) {
  pruneClosedItems(queue, now);
  queue.version = QUEUE_VERSION;
  queue.updatedAt = nowIso(now);
  writeQueueAtomic(kbRoot, queue);
  return { queue };
}

export function anchorSummary(anchor) {
  if (!anchor || anchor.kind === 'document') return '整篇文档';
  if (anchor.kind === 'section') {
    return `小节「${anchor.heading}」${anchor.headingId ? `（#${anchor.headingId}）` : ''}`;
  }
  const quote = truncate(anchor.quote, 120);
  const heading = anchor.heading ? `（最近小节「${anchor.heading}」）` : '';
  const headingId = anchor.headingId ? `（#${anchor.headingId}）` : '';
  return `正文选区摘录「${quote}」${heading}${headingId}`;
}

function guardrailLines(item) {
  const guardrails = guardrailsForItem(item);
  const lines = [];
  if (guardrails.readOnlySource) {
    lines.push('- `sources/` 为只读原始资料：只做消化/提炼，输出必须落到 `wiki/`，不得改动原文。');
  }
  if (guardrails.htmlDocumentOnly) {
    lines.push('- 该资料是 `.html/.htm`：仅允许整篇处理，不划词、不改写原 HTML。');
  }
  if (item.targetPath) {
    lines.push(`- 目标 wiki 路径：\`${item.targetPath}\``);
  }
  if (guardrails.noFabrication) {
    lines.push(
      '- `self/` 为事实口径：严禁编造数字、角色、上线结果或作者归属；缺失事实必须留白或先追问。'
    );
  }
  if (lines.length === 0) {
    lines.push('- 保持四层边界：只修改目标文档及其必要链接，不越界写入其他层。');
  }
  return lines;
}

/** Human-readable four-layer guardrails for CLI `show` output. */
export function describeItemGuardrails(item) {
  return guardrailLines(item);
}

const HISTORY_LABELS = {
  'agent-question': 'Agent 追问',
  'user-reply': '用户补充事实',
  rejected: '上轮打回追评',
};

export function renderItemHandoffPrompt(item) {
  const lines = [];
  lines.push(`### 备注 ${item.id}（${STATUS_LABELS[item.status] ?? item.status}）`);
  lines.push(
    `- 源文档：\`${item.relPath}\`（${item.layer} 层${item.docKind === 'html' ? ' · HTML 原始资料' : ''}）`
  );
  lines.push(`- 锚点：${anchorSummary(item.anchor)}`);
  if (item.anchor?.quote) {
    if (item.anchor.contextBefore) lines.push(`- 上文：${item.anchor.contextBefore}`);
    if (item.anchor.contextAfter) lines.push(`- 下文：${item.anchor.contextAfter}`);
  }
  if (item.intent) lines.push(`- 快捷意图：${INTENT_LABELS[item.intent] ?? item.intent}`);
  if (isAnswerOnlyIntent(item.intent)) lines.push(ANSWER_ONLY_GUARDRAIL);
  lines.push(`- 备注：${item.note}`);
  if (item.aiSnapshot) {
    const snapshot = item.aiSnapshot;
    if (snapshot.question) lines.push(`- AI 抽测问题：${snapshot.question}`);
    if (snapshot.answer) lines.push(`- 当轮回答：${snapshot.answer}`);
    if (snapshot.critique) lines.push(`- 当轮点评：${snapshot.critique}`);
  }
  if (!isAnswerOnlyIntent(item.intent)) lines.push(...guardrailLines(item));
  if (item.changeSummary) lines.push(`- 上一轮变更摘要：${item.changeSummary}`);
  if (item.changedFiles?.length) {
    lines.push(`- 上一轮改动文件：${item.changedFiles.map((file) => `\`${file}\``).join('、')}`);
  }
  const dialogue = item.history.filter(
    (entry) => HISTORY_LABELS[entry.type] && typeof entry.text === 'string' && entry.text.trim()
  );
  if (dialogue.length > 0) {
    lines.push('- 交接历史（按时间顺序）：');
    for (const entry of dialogue.slice(-6)) {
      lines.push(`  - ${HISTORY_LABELS[entry.type]}：${entry.text}`);
    }
  }
  lines.push(
    isAnswerOnlyIntent(item.intent)
      ? `- 完成后上报：\`synova queue apply ${item.id} --summary "<回答了什么>"\``
      : `- 完成后上报：\`synova queue apply ${item.id} --summary "<变更摘要>" --files "<改动的 .md 相对路径，逗号分隔>"\``
  );
  lines.push(`- 需要补充事实时：\`synova queue ask ${item.id} --question "<追问>"\``);
  return lines.join('\n');
}

const HANDOFF_RULES = [
  '## 交接纪律',
  '1. 按文档归组处理；每改完一条立即执行 `synova queue apply <id> --summary "..." --files "..."`，不要憋到最后批量上报。',
  '2. `sources/` 备注只做消化提炼，更新 `wiki/`；不得修改 `sources/` 原文，`.html/.htm` 仅整篇处理。',
  '3. `self/` 备注严守事实口径；缺数字、角色或结果时留白或使用 `synova queue ask <id> --question "..."`，严禁编造。',
  '4. 遇意图歧义先 ask 并继续处理其余条目，不阻断整批。',
  '5. 不要自动执行 `git commit` / `git push`；把改动留在工作区供人工验收。',
  '6. 不要手工编辑 `.kb/` 下的队列 JSON，统一使用 `synova queue` 读写。',
];

export function renderBatchHandoffPrompt(items) {
  if (!items || items.length === 0) {
    return '当前没有可交接的备注。';
  }
  const groups = new Map();
  for (const item of items) {
    const key = item.relPath;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const lines = [
    '# Synova 备注队列 · 交接 Prompt',
    '',
    `共 ${items.length} 条备注，分布在 ${groups.size} 篇文档。请按文档归组逐条处理。`,
  ];
  for (const [relPath, groupItems] of groups) {
    lines.push('', `## 文档 \`${relPath}\``, '');
    for (const item of groupItems) {
      lines.push(renderItemHandoffPrompt(item), '');
    }
  }
  const rules = [...HANDOFF_RULES];
  if (items.some((item) => isAnswerOnlyIntent(item.intent))) {
    rules.push(`7. ${ANSWER_ONLY_BATCH_RULE}`);
  }
  lines.push(...rules);
  return lines.join('\n').trimEnd();
}

const STUDY_HANDOFF_RULES = [
  '## 伴学交接纪律',
  '1. 先读 `synova study brief --json` 的开场状态，再按条目所在计划与阶段组织答疑或带练。',
  '2. 处理完一条伴学条目后执行 `synova queue apply <id> --summary "<已解答 / 已记录>"`；需要用户补充事实时用 `synova queue ask <id> --question "..."`。',
  '3. 学完一篇核心文档时执行 `synova plan check <planId> --doc <文档相对路径> --status learned`；实践检查点用 `synova plan checkpoint <planId> --key 1.1 --done`。',
  '4. 不要手工编辑 `.kb/` 下的任何 JSON；所有状态统一经由 `synova` CLI 写入。',
  '5. 不要自动执行 `git commit` / `git push`；把 Markdown 改动留在工作区供人工验收。',
];

/**
 * Renders one companion-tutoring context package. `meta` carries optional plan
 * context resolved by the caller (App service or CLI):
 * `{ planTitle, stageTitle, journal, labRef, docTitle }`.
 */
export function renderStudyItemContext(item, meta = {}) {
  const planId = item.planId ?? meta.planId ?? null;
  const lines = [];
  lines.push(`### 伴学条目 ${item.id}（${KIND_LABELS[item.kind] ?? '伴学疑问'}）`);
  lines.push(`- 类型：${item.kind ?? 'revision'}`);
  if (meta.planTitle) {
    lines.push(`- 学习计划：${meta.planTitle}${planId ? `（\`${planId}\`）` : ''}`);
  } else if (planId) {
    lines.push(`- 学习计划：\`${planId}\``);
  }
  if (meta.stageTitle) lines.push(`- 当前阶段：${meta.stageTitle}`);
  if (meta.journal) lines.push(`- 学习日志：\`${meta.journal}\``);
  if (meta.labRef) lines.push(`- 实验仓逻辑名：\`${meta.labRef}\``);
  lines.push(
    `- 源文档：\`${item.relPath}\`（${item.layer} 层${item.docKind === 'html' ? ' · HTML 原始资料' : ''}${meta.docTitle ? ` · ${meta.docTitle}` : ''}）`
  );
  lines.push(`- 锚点：${anchorSummary(item.anchor)}`);
  if (item.anchor?.quote) {
    if (item.anchor.contextBefore) lines.push(`- 上文：${item.anchor.contextBefore}`);
    if (item.anchor.contextAfter) lines.push(`- 下文：${item.anchor.contextAfter}`);
  }
  if (item.intent) lines.push(`- 伴学意图：${INTENT_LABELS[item.intent] ?? item.intent}`);
  if (isAnswerOnlyIntent(item.intent)) lines.push(ANSWER_ONLY_GUARDRAIL);
  lines.push(`- 用户${item.kind === 'note' ? '笔记' : '疑问'}：${item.note}`);
  if (item.aiSnapshot) {
    if (item.aiSnapshot.question) lines.push(`- AI 抽测问题：${item.aiSnapshot.question}`);
    if (item.aiSnapshot.answer) lines.push(`- 当轮回答：${item.aiSnapshot.answer}`);
    if (item.aiSnapshot.critique) lines.push(`- 当轮点评：${item.aiSnapshot.critique}`);
  }
  if (!isAnswerOnlyIntent(item.intent)) lines.push(...guardrailLines(item));
  lines.push(
    isAnswerOnlyIntent(item.intent)
      ? `- 完成后上报：\`synova queue apply ${item.id} --summary "<回答了什么>"\``
      : `- 完成后上报：\`synova queue apply ${item.id} --summary "<已解答 / 已记录>"\``
  );
  if (planId && item.docKind === 'md') {
    lines.push(
      `- 学完打卡：\`synova plan check ${planId} --doc ${item.relPath} --status learned\``
    );
  }
  lines.push(`- 需要补充事实时：\`synova queue ask ${item.id} --question "<追问>"\``);
  return lines.join('\n');
}

/** Batch context package grouped by learning plan, then by document. */
export function renderStudyBatchContext(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return '当前没有可交接的伴学条目。';
  }
  const planGroups = new Map();
  for (const entry of entries) {
    const key = entry.item?.planId ?? entry.meta?.planId ?? '__none__';
    if (!planGroups.has(key)) planGroups.set(key, []);
    planGroups.get(key).push(entry);
  }

  const lines = [
    '# Synova 伴学交接 · 学习上下文包',
    '',
    `共 ${entries.length} 条伴学条目，分布在 ${planGroups.size} 个计划分组。`,
  ];
  for (const [planKey, group] of planGroups) {
    const planTitle = group.find((entry) => entry.meta?.planTitle)?.meta.planTitle;
    lines.push('', `## 学习计划 ${planTitle ?? (planKey === '__none__' ? '（未关联计划）' : `\`${planKey}\``)}`, '');
    const docGroups = new Map();
    for (const entry of group) {
      const docKey = entry.item.relPath;
      if (!docGroups.has(docKey)) docGroups.set(docKey, []);
      docGroups.get(docKey).push(entry);
    }
    for (const [relPath, docEntries] of docGroups) {
      lines.push(`### 文档 \`${relPath}\``, '');
      for (const entry of docEntries) {
        lines.push(renderStudyItemContext(entry.item, entry.meta), '');
      }
    }
  }
  lines.push(...buildStudyRules(entries));
  return lines.join('\n').trimEnd();
}

function buildStudyRules(entries) {
  const rules = [...STUDY_HANDOFF_RULES];
  if (entries.some((entry) => isAnswerOnlyIntent(entry.item?.intent))) {
    rules.push(`6. ${ANSWER_ONLY_BATCH_RULE}`);
  }
  return rules;
}
  export function filterRevisionItems(items, filters = {}) {
  const includeClosed = filters.includeClosed ?? true;
  const statusList = filters.status
    ? String(filters.status)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const kindList = filters.kind
    ? String(filters.kind)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  return items.filter((item) => {
    if (!includeClosed && !ACTIVE_STATUSES.includes(item.status)) return false;
    if (statusList && !statusList.includes(item.status)) return false;
    if (filters.relPath && item.relPath !== filters.relPath) return false;
    if (kindList && !kindList.includes(item.kind ?? 'revision')) return false;
    if (filters.planId && (item.planId ?? null) !== filters.planId) return false;
    return true;
  });
}