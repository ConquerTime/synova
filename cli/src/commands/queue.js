import { CliError } from '../lib/errors.js';
import { describeKbSource, inspectKb, resolveKbRoot } from '../lib/kb.js';
import { ui as defaultUi } from '../lib/ui.js';
import * as queueCore from '../lib/revision-queue/core.js';
import { loadStudyPlans, resolvePlan } from '../lib/study-plan/load.js';

const SUBCOMMANDS = ['list', 'show', 'add', 'apply', 'ask'];

function itemView(item) {
  return {
    ...item,
    docId: queueCore.docIdFromRelPath(item.relPath),
    statusLabel: queueCore.STATUS_LABELS[item.status] ?? item.status,
    channelLabel: queueCore.CHANNEL_LABELS[item.channel] ?? item.channel,
    kindLabel: queueCore.KIND_LABELS[item.kind ?? 'revision'] ?? item.kind ?? 'revision',
    intentLabel: item.intent ? queueCore.INTENT_LABELS[item.intent] ?? item.intent : null,
    anchorLabel: queueCore.anchorSummary(item.anchor),
    guardrails: queueCore.guardrailsForItem(item),
  };
}

function printJson(ui, payload) {
  ui.print(JSON.stringify(payload, null, 2));
}

function warnRecovery(ui, loaded) {
  if (loaded.recovered !== 'corrupt' && loaded.recovered !== 'partial') return;
  const label = loaded.recovered === 'corrupt' ? '损坏' : '包含无法识别的条目';
  ui.warn(
    `修订队列文件${label}，已保留备份：${loaded.backup ?? '(备份失败，请手动检查 .kb/revision-queue.json)'}`
  );
}

function parseFiles(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((file) => file.trim())
    .filter(Boolean);
}

function resolveKbOrThrow(options, cwd, env) {
  const resolved = resolveKbRoot({ kbFlag: options.kb, cwd, env });
  if (!resolved.kbRoot) {
    throw new CliError('未找到知识库。', {
      hint: '请用 --kb 指定目录、设置 KB_ROOT、在知识库根目录运行，或先执行 synova init <dir>。',
    });
  }
  const inspected = inspectKb(resolved.kbRoot);
  if (!inspected.exists || !inspected.ok) {
    throw new CliError(`不是有效的知识库：${resolved.kbRoot}`);
  }
  return { kbRoot: inspected.kbRoot, source: resolved.source };
}

function assertKind(kind) {
  if (!kind) return;
  if (!queueCore.REVISION_KINDS.includes(kind)) {
    throw new CliError(`未知条目类型：${kind}`, {
      hint: '可用 --kind revision|question|note。',
    });
  }
}

/**
 * `--plan` accepts a full plan id, a relative path, or a short slug (e.g. `demo`).
 * Short slugs are normalized through the shared study-plan resolver so the queue
 * filters and add entries against the canonical `spaces/study-plans/<slug>` id.
 */
function normalizePlanFilter(kbRoot, rawPlan) {
  if (!rawPlan) return undefined;
  const raw = String(rawPlan).trim();
  if (!raw) return undefined;
  const resolved = resolvePlan(loadStudyPlans(kbRoot), raw);
  if (resolved) return resolved.id;
  if (raw.includes('/') || raw.endsWith('.md')) return raw;
  throw new CliError(`未找到学习计划：${raw}`, {
    hint: '可用计划 id、相对路径或文件名 slug。',
  });
}

function runList(kbRoot, options, ui) {
  assertKind(options.kind);
  const planId = normalizePlanFilter(kbRoot, options.plan);
  const loaded = queueCore.loadQueueFile(kbRoot);
  warnRecovery(ui, loaded);
  const items = queueCore.filterRevisionItems(loaded.queue.items, {
    status: options.status,
    relPath: options.path,
    kind: options.kind,
    planId,
    includeClosed: true,
  });
  const counts = queueCore.queueCounts(loaded.queue.items);
  if (options.json) {
    printJson(ui, {
      ok: true,
      updatedAt: loaded.queue.updatedAt,
      recovered: loaded.recovered,
      counts,
      items: items.map(itemView),
    });
    return 0;
  }
  ui.print(
    `修订队列：待处理 ${counts.open}，待补充 ${counts['needs-info']}，待验收 ${counts.applied}，已关闭 ${counts.closed}（共 ${counts.total} 条）`
  );
  if (items.length === 0) {
    ui.print('没有匹配的修订项。');
    return 0;
  }
  for (const item of items) {
    const view = itemView(item);
    const planLabel = view.planId ? `  plan:${view.planId}` : '';
    ui.print(
      `[${view.statusLabel}] [${view.kindLabel}] ${view.id}  ${view.relPath}${planLabel}  ${view.anchorLabel}  ${view.note}`
    );
  }
  return 0;
}

function findItemOrThrow(kbRoot, id) {
  const loaded = queueCore.loadQueueFile(kbRoot);
  const item = loaded.queue.items.find((candidate) => candidate.id === id);
  if (!item) throw new queueCore.RevisionQueueError('not-found', `未找到修订项：${id}`);
  return { loaded, item };
}

function runShow(kbRoot, id, options, ui) {
  if (!id) throw new CliError('用法：synova queue show <id>');
  const { loaded, item } = findItemOrThrow(kbRoot, id);
  warnRecovery(ui, loaded);
  const view = itemView(item);
  if (options.json) {
    printJson(ui, { ok: true, item: view });
    return 0;
  }
  ui.print(`修订项：${view.id}`);
  ui.print(`状态：${view.statusLabel}（${view.status}）`);
  ui.print(`类型：${view.kindLabel}（${view.kind ?? 'revision'}）`);
  if (view.planId) ui.print(`学习计划：${view.planId}`);
  ui.print(`来源渠道：${view.channelLabel}`);
  ui.print(`源文档：${view.relPath}（${view.layer} 层）`);
  ui.print(`锚点：${view.anchorLabel}`);
  if (item.anchor?.quote) {
    if (item.anchor.contextBefore) ui.print(`  上文：${item.anchor.contextBefore}`);
    if (item.anchor.contextAfter) ui.print(`  下文：${item.anchor.contextAfter}`);
  }
  if (view.intentLabel) ui.print(`快捷意图：${view.intentLabel}`);
  ui.print(`备注：${view.note}`);
  if (view.aiSnapshot) {
    if (view.aiSnapshot.question) ui.print(`AI 抽测问题：${view.aiSnapshot.question}`);
    if (view.aiSnapshot.answer) ui.print(`当轮回答：${view.aiSnapshot.answer}`);
    if (view.aiSnapshot.critique) ui.print(`当轮点评：${view.aiSnapshot.critique}`);
  }
  ui.print('四层护栏：');
  for (const line of queueCore.describeItemGuardrails(item)) {
    ui.print(`  ${line.replace(/^- /, '')}`);
  }
  if (view.changeSummary) ui.print(`变更摘要：${view.changeSummary}`);
  if (view.changedFiles.length > 0) ui.print(`改动文件：${view.changedFiles.join('、')}`);
  ui.print('历史：');
  for (const entry of view.history) {
    const extra = entry.text ?? entry.summary ?? '';
    ui.print(`  - ${entry.at} ${entry.type}${extra ? `：${extra}` : ''}`);
  }
  return 0;
}

function buildAnchor(options) {
  const kind = options.anchor ?? 'document';
  if (kind === 'section') {
    return {
      kind: 'section',
      heading: options.heading,
      headingId: options.headingId,
    };
  }
  if (kind === 'selection') {
    return {
      kind: 'selection',
      quote: options.quote,
      heading: options.heading,
      headingId: options.headingId,
    };
  }
  if (kind !== 'document') {
    throw new CliError(`未知锚点类型：${kind}`, {
      hint: '可用 --anchor document|section|selection。',
    });
  }
  return { kind: 'document' };
}

function runAdd(kbRoot, docPath, options, ui) {
  if (!docPath) {
    throw new CliError('用法：synova queue add <文档相对路径> --note "<一句话备注>"');
  }
  assertKind(options.kind);
  const planId = normalizePlanFilter(kbRoot, options.plan) ?? null;
  return queueCore.withQueueFileLock(kbRoot, () => {
    const loaded = queueCore.loadQueueFile(kbRoot);
    warnRecovery(ui, loaded);
    const result = queueCore.addRevisionItem(loaded.queue, {
      channel: options.channel ?? 'cli',
      kind: options.kind,
      planId,
      relPath: docPath,
      note: options.note,
      anchor: buildAnchor(options),
      targetPath: options.target,
      intent: options.intent,
    });
    if (!result.deduped) {
      queueCore.saveQueueFile(kbRoot, result.queue);
    }
    const view = itemView(result.item);
    if (options.json) {
      printJson(ui, {
        ok: true,
        deduped: result.deduped,
        item: view,
        counts: queueCore.queueCounts(result.queue.items),
      });
      return 0;
    }
    if (result.deduped) {
      ui.warn(`该异常已有活跃修订项：${view.id}（未重复入队）`);
      return 0;
    }
    ui.ok(`已加入修订队列：${view.id}`);
    ui.print(`  类型：${view.kindLabel}`);
    ui.print(`  源文档：${view.relPath}`);
    if (view.planId) ui.print(`  学习计划：${view.planId}`);
    ui.print(`  锚点：${view.anchorLabel}`);
    ui.print(`  备注：${view.note}`);
    return 0;
  });
}

function runApply(kbRoot, id, options, ui) {
  if (!id) throw new CliError('用法：synova queue apply <id> --summary "<变更摘要>" [--files "a.md,b.md"]');
  return queueCore.withQueueFileLock(kbRoot, () => {
    const { loaded } = findItemOrThrow(kbRoot, id);
    warnRecovery(ui, loaded);
    const { queue, item } = queueCore.transitionRevisionItem(loaded.queue, id, 'apply', {
      summary: options.summary,
      files: parseFiles(options.files),
    });
    queueCore.saveQueueFile(kbRoot, queue);
    if (options.json) {
      printJson(ui, { ok: true, item: itemView(item) });
      return 0;
    }
    ui.ok(`已上报完成：${item.id}（待用户在 App 中验收）`);
    ui.print(`  变更摘要：${item.changeSummary}`);
    if (item.changedFiles.length > 0) ui.print(`  改动文件：${item.changedFiles.join('、')}`);
    return 0;
  });
}

function runAsk(kbRoot, id, options, ui) {
  if (!id) throw new CliError('用法：synova queue ask <id> --question "<追问>"');
  return queueCore.withQueueFileLock(kbRoot, () => {
    const { loaded } = findItemOrThrow(kbRoot, id);
    warnRecovery(ui, loaded);
    const { queue, item } = queueCore.transitionRevisionItem(loaded.queue, id, 'ask', {
      question: options.question,
    });
    queueCore.saveQueueFile(kbRoot, queue);
    if (options.json) {
      printJson(ui, { ok: true, item: itemView(item) });
      return 0;
    }
    ui.ok(`已提交追问：${item.id}（待用户补充事实）`);
    ui.print(`  追问：${options.question}`);
    return 0;
  });
}

export async function runQueue(positionals, options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;

  const [sub, target] = positionals;
  if (!SUBCOMMANDS.includes(sub)) {
    throw new CliError(`未知的 queue 子命令：${sub ?? '(空)'}`, {
      hint: '可用：synova queue list | show <id> | add <文档> | apply <id> | ask <id>',
    });
  }
  if (sub === 'list' && target) {
    throw new CliError('queue list 不接受位置参数，请用 --status / --path 过滤');
  }

  const { kbRoot, source } = resolveKbOrThrow(options, cwd, env);
  if (!options.json) {
    ui.info(`KB: ${kbRoot}（来源：${describeKbSource(source)}）`);
  }

  try {
    switch (sub) {
      case 'list':
        return runList(kbRoot, options, ui);
      case 'show':
        return runShow(kbRoot, target, options, ui);
      case 'add':
        return runAdd(kbRoot, target, options, ui);
      case 'apply':
        return runApply(kbRoot, target, options, ui);
      case 'ask':
        return runAsk(kbRoot, target, options, ui);
      default:
        throw new CliError(`未知的 queue 子命令：${sub}`);
    }
  } catch (err) {
    if (err instanceof queueCore.RevisionQueueError) {
      throw new CliError(err.message);
    }
    throw err;
  }
}