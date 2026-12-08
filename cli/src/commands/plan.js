import { CliError } from '../lib/errors.js';
import { describeKbSource, inspectKb, resolveKbRoot } from '../lib/kb.js';
import { ui as defaultUi } from '../lib/ui.js';
import {
  loadStudyPlans,
  loadReviewState,
  resolvePlan,
  enrollForReview,
  updateDocLearningState,
} from '../lib/study-plan/load.js';
import { loadLearningStateFile, saveLearningStateFile } from '../lib/learning-state/core.js';
import {
  derivePlanProgress,
  getPlanProgress,
  togglePlanCheckpoint,
} from '../lib/learning-state/model.js';

const SUBCOMMANDS = ['list', 'show', 'check', 'checkpoint'];
const LIST_STATUSES = ['active', 'paused', 'completed', 'all'];
const DOC_STATUSES = ['learned', 'in_progress', 'not_started', 'archived'];
const STRUCTURE_LABELS = { explicit: '显式阶段', fallback: '兼容模式' };

function printJson(ui, payload) {
  ui.print(JSON.stringify(payload, null, 2));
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

function loadPlansOrThrow(kbRoot) {
  const plans = loadStudyPlans(kbRoot);
  if (plans.length === 0) {
    throw new CliError('没有找到学习计划。', {
      hint: `在 ${'spaces/study-plans/'} 下新建计划 Markdown，并使用显式 ## 学习阶段。`,
    });
  }
  return plans;
}

function resolvePlanOrThrow(plans, identifier) {
  const plan = resolvePlan(plans, identifier);
  if (!plan) {
    throw new CliError(`未找到学习计划：${identifier}`, {
      hint: '可用计划 id、相对路径或文件名 slug。',
    });
  }
  return plan;
}

function summarize(plan, learningState, reviewState) {
  const progress = derivePlanProgress(plan, { learningState, reviewState });
  return { plan, progress };
}

function planProgressText(progress) {
  const { learning, review } = progress;
  return `已学 ${learning.learned}/${learning.total} 篇 · 实践 ${learning.checkpointsDone}/${learning.checkpointsTotal} 项 · 复习稳固 ${review.strong + review.partial} 篇 · 到期 ${review.dueCount} 篇 · 卡壳 ${review.weakCount} 处`;
}

function runList(kbRoot, options, ui) {
  const status = options.status ?? 'active';
  if (!LIST_STATUSES.includes(status)) {
    throw new CliError(`未知计划状态：${status}`, {
      hint: '可用 --status active|paused|completed|all。',
    });
  }
  const plans = loadStudyPlans(kbRoot);
  const learningState = loadLearningStateFile(kbRoot).state;
  const reviewState = loadReviewState(kbRoot);
  const entries = plans
    .map((plan) => summarize(plan, learningState, reviewState))
    .filter((entry) => status === 'all' || entry.progress.status === status)
    .sort((a, b) => {
      if (a.progress.pinned !== b.progress.pinned) return a.progress.pinned ? -1 : 1;
      return a.plan.id.localeCompare(b.plan.id);
    });

  if (options.json) {
    printJson(ui, {
      ok: true,
      status,
      total: entries.length,
      plans: entries.map((entry) => ({
        id: entry.plan.id,
        title: entry.plan.title,
        relPath: entry.plan.relPath,
        status: entry.progress.status,
        structureMode: entry.plan.structureMode,
        pinned: entry.progress.pinned,
        learning: entry.progress.learning,
        review: entry.progress.review,
      })),
    });
    return 0;
  }

  if (entries.length === 0) {
    ui.print(`没有匹配的学习计划（状态：${status}）。`);
    return 0;
  }
  ui.print(`学习计划：${entries.length} 个（筛选：${status}）`);
  for (const entry of entries) {
    const pin = entry.progress.pinned ? '📌 ' : '';
    ui.print(
      `[${entry.progress.status}] [${STRUCTURE_LABELS[entry.plan.structureMode]}] ${pin}${entry.plan.title}  ${entry.plan.relPath}`
    );
    ui.print(`  ${planProgressText(entry.progress)}`);
  }
  return 0;
}

function findStageForDoc(plan, docId) {
  return (
    plan.stages.find((stage) => stage.coreDocs.some((doc) => doc.docId === docId && !doc.broken)) ??
    null
  );
}

function runShow(kbRoot, identifier, options, ui) {
  if (!identifier) throw new CliError('用法：synova plan show <planId-or-slug>');
  const plans = loadPlansOrThrow(kbRoot);
  const plan = resolvePlanOrThrow(plans, identifier);
  const learningState = loadLearningStateFile(kbRoot).state;
  const reviewState = loadReviewState(kbRoot);
  const progress = derivePlanProgress(plan, { learningState, reviewState });

  if (options.json) {
    printJson(ui, {
      ok: true,
      plan: {
        id: plan.id,
        title: plan.title,
        relPath: plan.relPath,
        status: progress.status,
        structureMode: plan.structureMode,
        journal: plan.journal,
        labRef: plan.labRef,
        map: plan.map,
      },
      progress,
      stages: plan.stages,
    });
    return 0;
  }

  ui.print(`学习计划：${plan.title}`);
  ui.print(`路径：${plan.relPath}`);
  ui.print(`状态：${progress.status} · ${STRUCTURE_LABELS[plan.structureMode]}`);
  if (plan.journal) ui.print(`学习日志：${plan.journal}`);
  if (plan.labRef) ui.print(`实验仓逻辑名：${plan.labRef}`);
  if (plan.map) ui.print(`关联地图：${plan.map}`);
  ui.print(`学习进度：已学 ${progress.learning.learned}/${progress.learning.total} 篇 · 实践 ${progress.learning.checkpointsDone}/${progress.learning.checkpointsTotal} 项`);
  if (progress.learning.currentStage) {
    ui.print(`当前阶段：${progress.learning.currentStage.title}`);
  }
  if (progress.learning.nextDoc) {
    ui.print(`下一篇：${progress.learning.nextDoc.title}（${progress.learning.nextDoc.relPath}）`);
  }
  const { review } = progress;
  ui.print(
    `复习稳固度：稳固 ${review.strong} · 半熟 ${review.partial} · 缺口 ${review.gap} · 待首测 ${review.enrolledPending} · 到期 ${review.dueCount} · 卡壳 ${review.weakCount}`
  );

  for (const stage of plan.stages) {
    const current = progress.learning.currentStage?.index === stage.index;
    ui.print(`\n阶段 ${stage.index}：${stage.title}${current ? '（当前）' : ''}`);
    for (const link of stage.upstream) {
      ui.print(`  上游：${link.label}${link.broken ? '（断链）' : `（${link.relPath}）`}`);
    }
    for (const doc of stage.coreDocs) {
      const docProgress = doc.docId ? progress.docs[doc.docId] : null;
      if (!doc.docId || doc.broken) {
        ui.print(`  - [断链占位] ${doc.label}`);
        continue;
      }
      const parts = [docProgress?.status ?? 'not_started'];
      if (docProgress?.mastery) parts.push(docProgress.mastery);
      if (docProgress?.due) parts.push('到期');
      if (docProgress && docProgress.weakCount > 0) parts.push(`卡壳${docProgress.weakCount}`);
      ui.print(`  ${doc.orderNumber ?? '-'}. ${doc.label}  [${parts.join(' · ')}]  ${doc.relPath}`);
    }
    for (const checkpoint of stage.checkpoints) {
      const done = progress.checkpoints.find((item) => item.key === checkpoint.key)?.done;
      ui.print(`  ${done ? '[x]' : '[ ]'} ${checkpoint.key} ${checkpoint.label}`);
    }
  }
  return 0;
}

function resolveDocId(plan, rawDoc) {
  if (!rawDoc) throw new CliError('用法：synova plan check <plan> --doc <相对路径> --status <学习态>');
  const docId = String(rawDoc).trim().replace(/\\/g, '/').replace(/\.md$/i, '');
  if (!docId || docId.startsWith('/') || docId.split('/').some((segment) => segment === '..')) {
    throw new CliError(`文档路径必须是知识库内相对路径：${rawDoc}`);
  }
  const stage = findStageForDoc(plan, docId);
  if (!stage) {
    throw new CliError(`文档不在该计划的核心学习项中：${docId}`, {
      hint: '先确认计划文档里以标准相对链接引用了该文档。',
    });
  }
  return docId;
}

function runCheck(kbRoot, identifier, options, ui) {
  const plans = loadPlansOrThrow(kbRoot);
  const plan = resolvePlanOrThrow(plans, identifier);
  if (!options.status) {
    throw new CliError('plan check 需要 --status learned|in_progress|not_started|archived');
  }
  if (!DOC_STATUSES.includes(options.status)) {
    throw new CliError(`未知学习态：${options.status}`, {
      hint: '可用 --status learned|in_progress|not_started|archived。',
    });
  }
  const docId = resolveDocId(plan, options.doc);
  updateDocLearningState(kbRoot, docId, {
    status: options.status,
    lastPlanId: plan.id,
  });
  let enrolled = false;
  if (options.status === 'learned' && options.enrollReview) {
    enrolled = enrollForReview(kbRoot, docId).enrolled;
  }

  const learningState = loadLearningStateFile(kbRoot).state;
  const reviewState = loadReviewState(kbRoot);
  const progress = derivePlanProgress(plan, { learningState, reviewState });
  if (options.json) {
    printJson(ui, {
      ok: true,
      plan: { id: plan.id, title: plan.title },
      docId,
      status: options.status,
      enrolled,
      learning: progress.learning,
      review: progress.review,
    });
    return 0;
  }
  ui.ok(`已更新学习态：${docId} → ${options.status}${enrolled ? '（已加入次日复习）' : ''}`);
  ui.print(`  ${planProgressText(progress)}`);
  return 0;
}

function runCheckpoint(kbRoot, identifier, options, ui) {
  const plans = loadPlansOrThrow(kbRoot);
  const plan = resolvePlanOrThrow(plans, identifier);
  const key = options.key ?? options.index;
  if (!key) {
    throw new CliError('plan checkpoint 需要 --key <检查点> 或 --index <阶段.序号>');
  }
  if (options.done && options.undone) {
    throw new CliError('--done 与 --undone 不能同时使用');
  }
  if (!options.done && !options.undone) {
    throw new CliError('plan checkpoint 需要 --done 或 --undone');
  }
  const checkpoint = plan.stages
    .flatMap((stage) => stage.checkpoints)
    .find((item) => item.key === String(key));
  if (!checkpoint) {
    throw new CliError(`计划中不存在检查点：${key}`, {
      hint: '检查点 key 形如 1.1（阶段.序号），可在 synova plan show 中查看。',
    });
  }
  const loaded = loadLearningStateFile(kbRoot);
  const next = togglePlanCheckpoint(loaded.state, plan.id, checkpoint.key, options.done);
  const learningState = saveLearningStateFile(kbRoot, next).state;
  const progress = getPlanProgress(learningState, plan.id);

  if (options.json) {
    printJson(ui, {
      ok: true,
      planId: plan.id,
      key: checkpoint.key,
      done: options.done,
      completedCheckpoints: progress.completedCheckpoints,
    });
    return 0;
  }
  ui.ok(`${options.done ? '已勾选' : '已取消'}检查点 ${checkpoint.key}：${checkpoint.label}`);
  ui.print(`  已完成 ${progress.completedCheckpoints.length} 项`);
  return 0;
}

export async function runPlan(positionals, options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;

  const [sub, target] = positionals;
  if (!SUBCOMMANDS.includes(sub)) {
    throw new CliError(`未知的 plan 子命令：${sub ?? '(空)'}`, {
      hint: '可用：synova plan list | show <计划> | check <计划> | checkpoint <计划>',
    });
  }
  if (sub === 'list' && target) {
    throw new CliError('plan list 不接受位置参数，请用 --status 过滤');
  }

  const { kbRoot, source } = resolveKbOrThrow(options, cwd, env);
  if (!options.json) {
    ui.info(`KB: ${kbRoot}（来源：${describeKbSource(source)}）`);
  }

  switch (sub) {
    case 'list':
      return runList(kbRoot, options, ui);
    case 'show':
      return runShow(kbRoot, target, options, ui);
    case 'check':
      return runCheck(kbRoot, target, options, ui);
    case 'checkpoint':
      return runCheckpoint(kbRoot, target, options, ui);
    default:
      throw new CliError(`未知的 plan 子命令：${sub}`);
  }
}