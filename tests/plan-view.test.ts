import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPlanEntries,
  derivePlanProgressFor,
  filterPlanEntries,
  planPrimaryAction,
  resolvePlanLinkedDocId,
  sortPlanEntries,
  PLAN_TABS,
} from '../src/lib/kb/plan-view';
import type { StudyPlan } from '../src/lib/kb/types';

function plan(overrides: Partial<StudyPlan> = {}): StudyPlan {
  return {
    id: 'spaces/study-plans/demo',
    relPath: 'spaces/study-plans/demo.md',
    title: '示例计划',
    domain: 'demo',
    status: 'active',
    statusSource: 'default',
    structureMode: 'explicit',
    journal: '../../self/journal/demo.md',
    labRef: 'lab/example-starter',
    map: null,
    related: [],
    stages: [
      {
        index: 1,
        title: '阶段一',
        upstream: [
          {
            label: '资料',
            rawTarget: '../../sources/demo/raw.md',
            relPath: 'sources/demo/raw.md',
            docId: 'sources/demo/raw',
            kind: 'md',
            layer: 'sources',
            broken: false,
          },
        ],
        coreDocs: [
          {
            label: '第一篇',
            rawTarget: '../../wiki/demo/01.md',
            relPath: 'wiki/demo/01.md',
            docId: 'wiki/demo/01',
            kind: 'md',
            layer: 'wiki',
            broken: false,
            orderNumber: 1,
          },
          {
            label: '断链',
            rawTarget: '../../wiki/demo/missing.md',
            relPath: 'wiki/demo/missing.md',
            docId: null,
            kind: 'md',
            layer: 'wiki',
            broken: true,
            orderNumber: null,
          },
          {
            label: '第二篇',
            rawTarget: '../../wiki/demo/02.md',
            relPath: 'wiki/demo/02.md',
            docId: 'wiki/demo/02',
            kind: 'md',
            layer: 'wiki',
            broken: false,
            orderNumber: 2,
          },
        ],
        checkpoints: [{ key: '1.1', label: '练习一' }],
      },
    ],
    ...overrides,
  };
}

test('旧数据结构降级：缺 learningState / reviewState / dueIds / weakSpots 也不报错', () => {
  const entries = buildPlanEntries({
    plans: [plan()],
    learningState: null,
    reviewState: null,
    dueIds: null,
    weakSpots: null,
  });
  assert.equal(entries.length, 1);
  const { progress } = entries[0];
  assert.equal(progress.learning.learned, 0);
  assert.equal(progress.learning.total, 2);
  assert.equal(progress.learning.nextDoc?.docId, 'wiki/demo/01');
  assert.equal(progress.review.learnedTotal, 0);
  assert.equal(progress.review.dueCount, 0);
  assert.equal(progress.docs['wiki/demo/01'].status, 'not_started');
});

test('缺 plans 字段时返回空列表，不抛异常', () => {
  assert.deepEqual(buildPlanEntries({ plans: null }), []);
  assert.deepEqual(buildPlanEntries({}), []);
});

test('已学文档参与复习分母；未学与断链不进入', () => {
  const progress = derivePlanProgressFor(plan(), {
    learningState: {
      version: 1,
      updatedAt: '',
      docs: {
        'wiki/demo/01': {
          status: 'learned',
          reviewEnabled: true,
          lastPlanId: 'spaces/study-plans/demo',
          updatedAt: '',
        },
      },
      plans: {},
    },
    reviewState: {
      version: 1,
      updatedAt: '',
      docs: {
        'wiki/demo/01': {
          docId: 'wiki/demo/01',
          mastery: 'strong',
          dueDate: '2099-01-01',
          dueAt: '2099-01-01T00:00:00.000Z',
          reviewCount: 2,
          streak: 2,
          fsrsCard: {
            due: '2099-01-01T00:00:00.000Z',
            stability: 1,
            difficulty: 5,
            scheduled_days: 1,
            reps: 2,
            lapses: 0,
            learning_steps: 0,
            state: 2,
          },
          logs: [],
        },
      },
    },
    dueIds: [],
  });
  assert.equal(progress.learning.learned, 1);
  assert.equal(progress.learning.total, 2);
  assert.equal(progress.review.learnedTotal, 1);
  assert.equal(progress.review.strong, 1);
  assert.equal(progress.review.enrolledPending, 0);
});

test('置顶优先排序，状态筛选保留对应计划', () => {
  const pinned = { ...plan({ id: 'spaces/study-plans/b', title: 'B' }) };
  const normal = plan({ id: 'spaces/study-plans/a', title: 'A' });
  const entries = buildPlanEntries({
    plans: [normal, pinned],
    learningState: {
      version: 1,
      updatedAt: '',
      docs: {},
      plans: {
        'spaces/study-plans/b': {
          pinned: true,
          lastDocId: null,
          completedCheckpoints: [],
          statusOverride: null,
          updatedAt: '',
        },
      },
    },
  });
  assert.deepEqual(
    sortPlanEntries(entries).map((entry) => entry.plan.id),
    ['spaces/study-plans/b', 'spaces/study-plans/a']
  );
  assert.equal(filterPlanEntries(entries, 'active').length, 2);
  assert.equal(filterPlanEntries(entries, 'completed').length, 0);
  assert.deepEqual(
    PLAN_TABS.map((tab) => tab.key),
    ['active', 'completed', 'paused', 'all']
  );
});

test('journal 相对路径解析为可链接文档 id', () => {
  const value = plan();
  assert.equal(resolvePlanLinkedDocId(value, value.journal), 'self/journal/demo');
  assert.equal(resolvePlanLinkedDocId(value, null), null);
});
test('卡片主按钮：全学完才去复习；空计划进入详情；未学完继续学习', () => {
  const emptyPlan = plan({
    id: 'spaces/study-plans/empty',
    stages: [{ index: 1, title: '阶段一', upstream: [], coreDocs: [], checkpoints: [] }],
  });
  const emptyProgress = derivePlanProgressFor(emptyPlan, {
    learningState: null,
    reviewState: null,
    dueIds: [],
    weakSpots: null,
  });
  assert.deepEqual(planPrimaryAction(emptyProgress), { kind: 'detail' });

  const currentPlan = plan();
  const current = derivePlanProgressFor(currentPlan, {
    learningState: null,
    reviewState: null,
    dueIds: [],
    weakSpots: null,
  });
  assert.equal(planPrimaryAction(current).kind, 'continue');

  const learnedState = {
    version: 1,
    updatedAt: '',
    docs: {
      'wiki/demo/01': {
        status: 'learned' as const,
        reviewEnabled: true,
        lastPlanId: currentPlan.id,
        updatedAt: '',
      },
      'wiki/demo/02': {
        status: 'learned' as const,
        reviewEnabled: true,
        lastPlanId: currentPlan.id,
        updatedAt: '',
      },
    },
    plans: {},
  };
  const learned = derivePlanProgressFor(currentPlan, {
    learningState: learnedState,
    reviewState: null,
    dueIds: [],
    weakSpots: null,
  });
  assert.deepEqual(planPrimaryAction(learned), { kind: 'review' });
});
