import { z } from 'zod';
import { getIndexManager, type KbIndexManager } from './index-manager';
import { learningCore, learningModel, reviewDisabledDocIds } from './learning-state';
import type { LearningStateFile, PlanStatus, StudyPlan } from './types';

/**
 * `/api/learning` 的服务端逻辑。
 *
 * 学习态写入 `.kb/learning-state.json`；「标记学完」可在同一请求里联动
 * `ReviewStore.enrollForReview` 激活次日 FSRS。所有写入都经由共享存储核心，
 * 外部 Agent 不得直改 JSON。
 */

export interface LearningHandlerDeps {
  getIndexManager?: () => KbIndexManager;
}

export interface LearningSnapshot {
  ok: true;
  updatedAt: string;
  learningState: LearningStateFile;
  plans: StudyPlan[];
  reviewDisabledDocIds: string[];
}

export function readLearningSnapshot(manager: KbIndexManager): LearningSnapshot {
  const loaded = learningCore.loadLearningStateFile(manager.kbRoot);
  return {
    ok: true,
    updatedAt: loaded.state.updatedAt,
    learningState: loaded.state,
    plans: manager.getPlans(),
    reviewDisabledDocIds: Array.from(reviewDisabledDocIds(loaded.state)),
  };
}

const DocLearningSchema = z.object({
  docId: z.string().min(1).max(500),
  status: z.enum(['not_started', 'in_progress', 'learned', 'archived']),
  reviewEnabled: z.boolean().optional(),
  planId: z.string().min(1).max(500).nullable().optional(),
  enrollReview: z.boolean().optional(),
});

const PlanUpdateSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('toggle-checkpoint'),
    planId: z.string().min(1),
    key: z.string().min(1).max(200),
    done: z.boolean(),
  }),
  z.object({
    action: z.literal('set-last-doc'),
    planId: z.string().min(1),
    docId: z.string().min(1).max(500).nullable(),
  }),
  z.object({
    action: z.literal('set-pin'),
    planId: z.string().min(1),
    pinned: z.boolean(),
  }),
  z.object({
    action: z.literal('set-status'),
    planId: z.string().min(1),
    status: z.enum(['active', 'paused', 'completed']).nullable(),
  }),
]);

export class LearningApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'LearningApiError';
    this.status = status;
  }
}

function assertPlan(manager: KbIndexManager, planId: string): StudyPlan {
  const plan = manager.getPlans().find((candidate) => candidate.id === planId);
  if (!plan) throw new LearningApiError(404, `未找到学习计划：${planId}`);
  return plan;
}

export function updateDocLearning(
  manager: KbIndexManager,
  input: z.infer<typeof DocLearningSchema>
): { learningState: LearningStateFile; enrolled: boolean } {
  const context = manager.getDocContext(input.docId);
  if (!context) throw new LearningApiError(404, `未找到文档：${input.docId}`);
  if (context.doc.kind === 'html') {
    throw new LearningApiError(400, 'HTML 原始资料为只读预览，不参与学习计划');
  }

  const planId = input.planId ?? null;
  if (planId) assertPlan(manager, planId);

  const wantsEnroll = input.status === 'learned' && input.enrollReview !== false;
  const reviewEnabled =
    input.reviewEnabled !== undefined
      ? input.reviewEnabled
      : wantsEnroll
        ? true
        : undefined;

  const loaded = learningCore.loadLearningStateFile(manager.kbRoot);
  const nextState = learningModel.setDocLearning(
    loaded.state,
    input.docId,
    {
      status: input.status,
      reviewEnabled,
      lastPlanId: planId ?? undefined,
    }
  );
  const saved = learningCore.saveLearningStateFile(manager.kbRoot, nextState).state;

  let enrolled = false;
  if (wantsEnroll) {
    const result = manager.reviewStore.enrollForReview(input.docId, { firstDueDays: 1 });
    enrolled = result.enrolled;
  } else if (input.status !== 'learned' && input.reviewEnabled === false) {
    // 撤销学完：仅清除尚未首测的 enrolledAt，真实评分记录保持不动。
    manager.reviewStore.clearEnrollmentIfUntested(input.docId);
  }

  return { learningState: saved, enrolled };
}

export function updatePlanProgress(
  manager: KbIndexManager,
  input: z.infer<typeof PlanUpdateSchema>
): { learningState: LearningStateFile } {
  assertPlan(manager, input.planId);
  const loaded = learningCore.loadLearningStateFile(manager.kbRoot);
  let next = loaded.state;
  switch (input.action) {
    case 'toggle-checkpoint':
      next = learningModel.togglePlanCheckpoint(next, input.planId, input.key, input.done);
      break;
    case 'set-last-doc':
      next = learningModel.setPlanLastDoc(next, input.planId, input.docId);
      break;
    case 'set-pin':
      next = learningModel.setPlanPinned(next, input.planId, input.pinned);
      break;
    case 'set-status':
      next = learningModel.setPlanStatusOverride(
        next,
        input.planId,
        input.status as PlanStatus | null
      );
      break;
  }
  return { learningState: learningCore.saveLearningStateFile(manager.kbRoot, next).state };
}

const JSON_NO_STORE = { 'Cache-Control': 'no-store' } as const;

export function createLearningHandlers(deps?: LearningHandlerDeps) {
  function GET(): Response {
    const manager = (deps?.getIndexManager ?? getIndexManager)();
    return Response.json(readLearningSnapshot(manager), { headers: JSON_NO_STORE });
  }
  return { GET };
}

export function createLearningDocHandlers(deps?: LearningHandlerDeps) {
  async function POST(req: Request): Promise<Response> {
    const manager = (deps?.getIndexManager ?? getIndexManager)();
    const body = await req.json().catch(() => null);
    const parsed = DocLearningSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: 'invalid-input', issues: parsed.error.issues },
        { status: 400, headers: JSON_NO_STORE }
      );
    }
    try {
      const result = updateDocLearning(manager, parsed.data);
      return Response.json({ ok: true, ...result }, { headers: JSON_NO_STORE });
    } catch (err) {
      if (err instanceof LearningApiError) {
        return Response.json(
          { error: 'learning-error', message: err.message },
          { status: err.status, headers: JSON_NO_STORE }
        );
      }
      throw err;
    }
  }
  return { POST };
}

export function createLearningPlanHandlers(deps?: LearningHandlerDeps) {
  async function POST(req: Request): Promise<Response> {
    const manager = (deps?.getIndexManager ?? getIndexManager)();
    const body = await req.json().catch(() => null);
    const parsed = PlanUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: 'invalid-input', issues: parsed.error.issues },
        { status: 400, headers: JSON_NO_STORE }
      );
    }
    try {
      const result = updatePlanProgress(manager, parsed.data);
      return Response.json({ ok: true, ...result }, { headers: JSON_NO_STORE });
    } catch (err) {
      if (err instanceof LearningApiError) {
        return Response.json(
          { error: 'learning-error', message: err.message },
          { status: err.status, headers: JSON_NO_STORE }
        );
      }
      throw err;
    }
  }
  return { POST };
}