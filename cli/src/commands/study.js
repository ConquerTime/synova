import { CliError } from '../lib/errors.js';
import { describeKbSource, inspectKb, resolveKbRoot } from '../lib/kb.js';
import { scanPalaces } from '../lib/palace/scan.js';
import { ui as defaultUi } from '../lib/ui.js';
import * as queueCore from '../lib/revision-queue/core.js';
import { loadLearningStateFile } from '../lib/learning-state/core.js';
import { derivePlanProgress, selectStandaloneDocs } from '../lib/learning-state/model.js';
import {
  loadStudyPlans,
  loadReviewState,
  loadKbMarkdownDocs,
  resolvePlan,
} from '../lib/study-plan/load.js';

const STUDY_INTENTS = new Set(queueCore.STUDY_INTENTS);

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
    throw new CliError(`不是有效的知识库：${inspected.kbRoot}`);
  }
  return { kbRoot: inspected.kbRoot, source: resolved.source };
}

function itemSummary(item) {
  return {
    id: item.id,
    kind: item.kind ?? 'revision',
    kindLabel: queueCore.KIND_LABELS[item.kind ?? 'revision'] ?? '文档修订',
    planId: item.planId ?? null,
    relPath: item.relPath,
    docId: queueCore.docIdFromRelPath(item.relPath),
    status: item.status,
    intent: item.intent,
    intentLabel: item.intent ? queueCore.INTENT_LABELS[item.intent] ?? item.intent : null,
    anchorLabel: queueCore.anchorSummary(item.anchor),
    note: item.note,
  };
}

function collectWeakSpots(reviewState, docIdSet) {
  const spots = [];
  for (const record of Object.values(reviewState.docs ?? {})) {
    if (!record || !docIdSet.has(record.docId)) continue;
    for (const spot of Object.values(record.weakSpots ?? {})) {
      if (!spot || spot.status !== 'active') continue;
      spots.push({
        docId: record.docId,
        key: spot.key,
        kind: spot.kind,
        title: spot.titleSnapshot,
        stuckCount: spot.stuckCount,
      });
    }
  }
  return spots;
}

export async function runStudy(positionals, options, ctx = {}) {
  const ui = ctx.ui ?? defaultUi;
  const cwd = ctx.cwd ?? process.cwd();
  const env = ctx.env ?? process.env;

  const [sub] = positionals;
  if (sub !== 'brief') {
    throw new CliError(`未知的 study 子命令：${sub ?? '(空)'}`, {
      hint: '可用：synova study brief [--plan <计划>] [--json]',
    });
  }

  const { kbRoot, source } = resolveKbOrThrow(options, cwd, env);
  if (!options.json) {
    ui.info(`KB: ${kbRoot}（来源：${describeKbSource(source)}）`);
  }

  const allPlans = loadStudyPlans(kbRoot);
  let plans = allPlans;
  if (options.plan) {
    const requested = resolvePlan(allPlans, options.plan);
    if (!requested) {
      throw new CliError(`未找到学习计划：${options.plan}`);
    }
    plans = [requested];
  }

  const learningState = loadLearningStateFile(kbRoot).state;
  const reviewState = loadReviewState(kbRoot);

  // 宫殿 id 来自与 `synova palace validate` 完全相同的共享扫描。
  const palaceScan = scanPalaces({ kbRoot });
  const palaceByFile = new Map(palaceScan.files.map((file) => [file.file, file]));
  const palaceInfoFor = (relPath, docId) => {
    const palaceIds = palaceByFile.get(relPath)?.palaceIds ?? [];
    const weakSpots = docId ? reviewState.docs?.[docId]?.weakSpots : undefined;
    const palaceRooms = weakSpots
      ? Object.values(weakSpots)
          .filter((spot) => spot && spot.kind === 'palace-room' && spot.status === 'active')
          .map((spot) => ({
            key: spot.key,
            title: spot.titleSnapshot,
            stuckCount: spot.stuckCount,
          }))
      : [];
    return {
      hasPalace: palaceIds.length > 0,
      palaceIds,
      palaceRooms,
    };
  };
  const summarizedPalaces = new Map();
  const recordPalace = (docId, info) => {
    if (docId && !summarizedPalaces.has(docId)) summarizedPalaces.set(docId, info);
  };

  const derived = plans
    .map((plan) => ({ plan, progress: derivePlanProgress(plan, { learningState, reviewState }) }))
    .filter((entry) => options.plan || entry.progress.status === 'active');

  const coreDocIds = new Set();
  const planSummaries = derived.map(({ plan, progress }) => {
    for (const stage of plan.stages) {
      for (const doc of stage.coreDocs) {
        if (doc.docId && !doc.broken) coreDocIds.add(doc.docId);
      }
    }
    return {
      id: plan.id,
      title: plan.title,
      relPath: plan.relPath,
      status: progress.status,
      structureMode: plan.structureMode,
      journal: plan.journal,
      labRef: plan.labRef,
      map: plan.map,
      pinned: progress.pinned,
      learning: progress.learning,
      review: progress.review,
      currentStage: progress.learning.currentStage,
      checkpoints: progress.checkpoints,
      stages: plan.stages.map((stage) => ({
        index: stage.index,
        title: stage.title,
        coreDocs: stage.coreDocs.map((doc) => {
          const palaceInfo = palaceInfoFor(doc.relPath, doc.docId || null);
          if (doc.docId && !doc.broken) recordPalace(doc.docId, palaceInfo);
          return {
            label: doc.label,
            relPath: doc.relPath,
            docId: doc.docId,
            broken: doc.broken,
            status: doc.docId ? progress.docs[doc.docId]?.status ?? 'not_started' : null,
            ...palaceInfo,
          };
        }),
        checkpoints: stage.checkpoints,
      })),
    };
  });

  const queue = queueCore.loadQueueFile(kbRoot).queue;
  const pendingItems = queueCore
    .filterRevisionItems(queue.items, {
      status: 'open,needs-info',
      kind: 'question,note',
    })
    .filter((item) => {
      // When scoped to a plan, keep unplanned notes plus that plan's items.
      if (!options.plan) return true;
      return !item.planId || plans.some((plan) => plan.id === item.planId);
    })
    .map(itemSummary);

  const weakSpots = collectWeakSpots(reviewState, coreDocIds);

  const standaloneDocs = selectStandaloneDocs({
    docs: loadKbMarkdownDocs(kbRoot),
    plans: allPlans,
    learningState,
    reviewState,
  });
  const interviewGaps = queue.items
    .filter(
      (item) =>
        (item.status === 'open' || item.status === 'needs-info') &&
        item.channel === 'interview-debrief'
    )
    .map(itemSummary);

  const payload = {
    ok: true,
    generatedAt: new Date().toISOString(),
    scope: options.plan ?? 'active',
    plans: planSummaries,
    pendingStudyItems: pendingItems,
    weakSpots,
    standalone: {
      total: standaloneDocs.length,
      docs: standaloneDocs.map((doc) => {
        const palaceInfo = palaceInfoFor(doc.relPath, doc.id);
        recordPalace(doc.id, palaceInfo);
        return {
          id: doc.id,
          title: doc.title,
          relPath: doc.relPath,
          layer: doc.layer,
          status: doc.status,
          mtimeMs: doc.mtimeMs,
          ...palaceInfo,
        };
      }),
    },
    interviewGaps,
  };

  if (options.json) {
    printJson(ui, payload);
    return 0;
  }

  ui.print(`伴学开场包 · ${payload.generatedAt}`);
  if (planSummaries.length === 0) {
    ui.print('当前没有活跃学习计划。');
  }
  const palaceCount = [...summarizedPalaces.values()].reduce(
    (sum, info) => sum + info.palaceIds.length,
    0
  );
  const palaceFuzzyRoomCount = [...summarizedPalaces.values()].reduce(
    (sum, info) => sum + info.palaceRooms.length,
    0
  );
  for (const plan of planSummaries) {
    ui.print(`\n计划：${plan.title}（${plan.status} · ${plan.structureMode}）`);
    ui.print(`  路径：${plan.relPath}`);
    if (plan.journal) ui.print(`  学习日志：${plan.journal}`);
    if (plan.labRef) ui.print(`  实验仓逻辑名：${plan.labRef}`);
    ui.print(
      `  学习：已学 ${plan.learning.learned}/${plan.learning.total} 篇 · 实践 ${plan.learning.checkpointsDone}/${plan.learning.checkpointsTotal} 项`
    );
    if (plan.currentStage) ui.print(`  当前阶段：${plan.currentStage.title}`);
    const { review } = plan;
    ui.print(
      `  复习：稳固 ${review.strong} · 半熟 ${review.partial} · 缺口 ${review.gap} · 待首测 ${review.enrolledPending} · 到期 ${review.dueCount} · 卡壳 ${review.weakCount}`
    );
    const openCheckpoints = plan.checkpoints.filter((checkpoint) => !checkpoint.done);
    if (openCheckpoints.length > 0) {
      ui.print('  待完成检查点：');
      for (const checkpoint of openCheckpoints) {
        ui.print(`    - ${checkpoint.key} ${checkpoint.label}`);
      }
    }
  }

  ui.print(`\n记忆宫殿：${palaceCount} 座宫殿 · ${palaceFuzzyRoomCount} 个模糊房间`);

  ui.print(`\n待处理伴学条目：${pendingItems.length} 条`);
  for (const item of pendingItems) {
    const planLabel = item.planId ? ` · ${item.planId}` : '';
    ui.print(`  [${item.kindLabel}] ${item.id}  ${item.relPath}${planLabel}  ${item.note}`);
  }

  ui.print(`\n关联卡壳弱点：${weakSpots.length} 处`);
  for (const spot of weakSpots) {
    ui.print(`  ${spot.docId}  ${spot.key}  ${spot.title}（卡壳 ${spot.stuckCount} 次）`);
  }

  ui.print(`\n待消化孤点：${standaloneDocs.length} 篇`);
  for (const doc of standaloneDocs) {
    ui.print(`  ${doc.relPath}  ${doc.title}（${doc.layer} · ${doc.status}）`);
  }

  ui.print(`\n面试复盘暴露短板：${interviewGaps.length} 条`);
  for (const item of interviewGaps) {
    ui.print(`  ${item.id}  ${item.relPath}  ${item.note}`);
  }

  if (pendingItems.some((item) => STUDY_INTENTS.has(item.intent))) {
    ui.print('\n提示：先用 `synova queue apply <id>` 回写已处理的伴学条目，再用 `synova plan check` 打卡学完。');
  }
  return 0;
}