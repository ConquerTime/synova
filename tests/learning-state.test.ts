import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as learningCoreModule from '../cli/src/lib/learning-state/core.js';
import * as learningModelModule from '../cli/src/lib/learning-state/model.js';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

const learningCore = learningCoreModule as any;
const learningModel = learningModelModule as any;

function makeKb(): string {
  return makeTempKb('sb-learning-state-', { 'wiki/demo/a.md': '# A\n' });
}

test('缺失 .kb/learning-state.json 自动初始化，写入后原子读回', () => {
  const kbRoot = makeKb();
  try {
    const filePath = path.join(kbRoot, '.kb', 'learning-state.json');
    assert.equal(fs.existsSync(filePath), false);

    const loaded = learningCore.loadLearningStateFile(kbRoot);
    assert.equal(loaded.recovered, 'missing');
    assert.equal(fs.existsSync(filePath), true);
    assert.deepEqual(loaded.state.docs, {});
    assert.deepEqual(loaded.state.plans, {});

    const next = learningModel.setDocLearning(loaded.state, 'wiki/demo/a', {
      status: 'in_progress',
      lastPlanId: 'spaces/study-plans/demo',
    });
    learningCore.saveLearningStateFile(kbRoot, next);
    const reloaded = learningCore.loadLearningStateFile(kbRoot);
    assert.equal(reloaded.recovered, null);
    assert.equal(reloaded.state.docs['wiki/demo/a'].status, 'in_progress');
    assert.equal(reloaded.state.docs['wiki/demo/a'].lastPlanId, 'spaces/study-plans/demo');
    assert.ok(reloaded.state.docs['wiki/demo/a'].startedAt);
    const disk = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(disk.version, 1);
    assert.equal(disk.docs['wiki/demo/a'].status, 'in_progress');
  } finally {
    removeTempKb(kbRoot);
  }
});

test('损坏文件先备份再重建为空状态', () => {
  const kbRoot = makeKb();
  try {
    const dir = path.join(kbRoot, '.kb');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, 'learning-state.json');
    fs.writeFileSync(filePath, '{ not valid json ', 'utf8');

    const loaded = learningCore.loadLearningStateFile(kbRoot);
    assert.equal(loaded.recovered, 'corrupt');
    assert.ok(loaded.backup && fs.existsSync(loaded.backup));
    assert.deepEqual(loaded.state.docs, {});
    const repaired = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(repaired.version, 1);
  } finally {
    removeTempKb(kbRoot);
  }
});

test('旧 review-state 推导：reviewCount > 0 视为 learned，学习记录优先', () => {
  const reviewState = {
    docs: {
      'wiki/demo/rated': { docId: 'wiki/demo/rated', reviewCount: 3 },
      'wiki/demo/fresh': { docId: 'wiki/demo/fresh', reviewCount: 0 },
    },
  };
  assert.equal(
    learningModel.deriveDocLearningStatus('wiki/demo/rated', { docs: {} }, reviewState),
    'learned'
  );
  assert.equal(
    learningModel.deriveDocLearningStatus('wiki/demo/fresh', { docs: {} }, reviewState),
    'not_started'
  );
  assert.equal(
    learningModel.deriveDocLearningStatus(
      'wiki/demo/rated',
      { docs: { 'wiki/demo/rated': { status: 'in_progress' } } },
      reviewState
    ),
    'in_progress'
  );
});

test('标记 not_started 清除学习时间戳；learned 记录 learnedAt', () => {
  const now = new Date('2026-01-01T00:00:00.000Z');
  let state = learningModel.emptyLearningState(now);
  state = learningModel.setDocLearning(state, 'wiki/demo/a', { status: 'in_progress' }, now);
  assert.ok(state.docs['wiki/demo/a'].startedAt);
  state = learningModel.setDocLearning(state, 'wiki/demo/a', { status: 'learned' }, now);
  assert.ok(state.docs['wiki/demo/a'].learnedAt);
  state = learningModel.setDocLearning(state, 'wiki/demo/a', { status: 'not_started' }, now);
  assert.equal(state.docs['wiki/demo/a'].startedAt, undefined);
  assert.equal(state.docs['wiki/demo/a'].learnedAt, undefined);
});

test('双进度聚合：学习分母含未学文档，复习分母只计已学文档', () => {
  const plan = {
    id: 'spaces/study-plans/demo',
    relPath: 'spaces/study-plans/demo.md',
    title: '示例计划',
    domain: 'demo',
    status: 'active',
    statusSource: 'default',
    structureMode: 'explicit',
    journal: null,
    labRef: null,
    map: null,
    related: [],
    stages: [
      {
        index: 1,
        title: '阶段一',
        upstream: [],
        coreDocs: [
          { label: 'A', rawTarget: 'a.md', relPath: 'wiki/demo/a.md', docId: 'wiki/demo/a', kind: 'md', layer: 'wiki', broken: false, orderNumber: 1 },
          { label: 'B', rawTarget: 'b.md', relPath: 'wiki/demo/b.md', docId: 'wiki/demo/b', kind: 'md', layer: 'wiki', broken: false, orderNumber: 2 },
          { label: 'C', rawTarget: 'c.md', relPath: 'wiki/demo/c.md', docId: 'wiki/demo/c', kind: 'md', layer: 'wiki', broken: false, orderNumber: 3 },
        ],
        checkpoints: [{ key: '1.1', label: '练习一' }],
      },
    ],
  };

  let learningState = learningModel.emptyLearningState(new Date('2026-01-03T00:00:00.000Z'));
  learningState = learningModel.setDocLearning(learningState, 'wiki/demo/a', { status: 'learned' });
  learningState = learningModel.setDocLearning(learningState, 'wiki/demo/b', { status: 'learned' });
  learningState = learningModel.setDocLearning(learningState, 'wiki/demo/c', { status: 'learned' });
  learningState = learningModel.setDocLearning(learningState, 'wiki/demo/d', { status: 'learned' });
  learningState = learningModel.togglePlanCheckpoint(learningState, plan.id, '1.1', true);

  const reviewState = {
    docs: {
      'wiki/demo/a': { docId: 'wiki/demo/a', mastery: 'strong', reviewCount: 3, dueDate: '2026-02-01' },
      'wiki/demo/b': { docId: 'wiki/demo/b', mastery: 'partial', reviewCount: 1, dueDate: '2026-01-03' },
      'wiki/demo/c': { docId: 'wiki/demo/c', mastery: 'untested', reviewCount: 0, enrolledAt: '2026-01-02T00:00:00.000Z', dueDate: '2026-01-04' },
      // d is learned but not part of the plan: it must not affect this plan.
      'wiki/demo/d': { docId: 'wiki/demo/d', mastery: 'gap', reviewCount: 2, dueDate: '2026-01-01' },
    },
  };

  const progress = learningModel.derivePlanProgress(plan, {
    learningState,
    reviewState,
    dueDocIds: ['wiki/demo/b'],
    now: new Date('2026-01-03T00:00:00.000Z'),
  });

  assert.equal(progress.learning.total, 3);
  assert.equal(progress.learning.learned, 3);
  assert.equal(progress.learning.ratio, 1);
  assert.equal(progress.learning.currentStage, null);
  assert.equal(progress.learning.nextDoc, null);
  assert.equal(progress.learning.allLearned, true);
  assert.equal(progress.learning.checkpointsDone, 1);
  assert.equal(progress.learning.checkpointsTotal, 1);

  assert.equal(progress.review.learnedTotal, 3);
  assert.equal(progress.review.strong, 1);
  assert.equal(progress.review.partial, 1);
  assert.equal(progress.review.enrolledPending, 1);
  assert.equal(progress.review.gap, 0);
  assert.equal(progress.review.dueCount, 1);
});

test('下一篇推荐优先未学完的 lastDocId，否则当前阶段首个未学完文档', () => {
  const plan = {
    id: 'p',
    relPath: 'spaces/study-plans/p.md',
    title: 'P',
    domain: 'demo',
    status: 'active',
    statusSource: 'default',
    structureMode: 'explicit',
    journal: null,
    labRef: null,
    map: null,
    related: [],
    stages: [
      {
        index: 1,
        title: '阶段一',
        upstream: [],
        coreDocs: [
          { label: 'A', rawTarget: 'a.md', relPath: 'wiki/a.md', docId: 'wiki/a', kind: 'md', layer: 'wiki', broken: false, orderNumber: 1 },
          { label: 'B', rawTarget: 'b.md', relPath: 'wiki/b.md', docId: 'wiki/b', kind: 'md', layer: 'wiki', broken: false, orderNumber: 2 },
        ],
        checkpoints: [],
      },
    ],
  };
  let learningState = learningModel.emptyLearningState();
  learningState = learningModel.setDocLearning(learningState, 'wiki/a', { status: 'learned' });
  const progress = learningModel.derivePlanProgress(plan, { learningState, reviewState: { docs: {} } });
  assert.equal(progress.learning.nextDoc?.docId, 'wiki/b');
  assert.equal(progress.learning.currentStage?.title, '阶段一');

  const withLast = learningModel.setPlanLastDoc(learningState, 'p', 'wiki/a');
  const progress2 = learningModel.derivePlanProgress(plan, { learningState: withLast, reviewState: { docs: {} } });
  assert.equal(progress2.learning.nextDoc?.docId, 'wiki/b');
});
test('统一到期谓词：reviewEnabled=false 与未首测占位均不计到期', () => {
  const now = new Date('2026-01-03T00:00:00.000Z');
  const reviewState = {
    docs: {
      'wiki/demo/disabled': {
        docId: 'wiki/demo/disabled',
        mastery: 'partial',
        reviewCount: 2,
        dueDate: '2026-01-01',
      },
      'wiki/demo/placeholder': {
        docId: 'wiki/demo/placeholder',
        mastery: 'untested',
        reviewCount: 0,
        dueDate: '2026-01-01',
      },
      'wiki/demo/enrolled': {
        docId: 'wiki/demo/enrolled',
        mastery: 'untested',
        reviewCount: 0,
        enrolledAt: '2026-01-02T00:00:00.000Z',
        dueDate: '2026-01-01',
      },
      'wiki/demo/gap': {
        docId: 'wiki/demo/gap',
        mastery: 'gap',
        reviewCount: 1,
        dueDate: '2099-01-01',
      },
    },
  };
  const learningState = {
    version: 1,
    updatedAt: '',
    docs: {
      'wiki/demo/disabled': { status: 'learned', reviewEnabled: false },
    },
    plans: {},
  };
  assert.equal(
    learningModel.isReviewRecordDue('wiki/demo/disabled', { reviewState, learningState, now }),
    false
  );
  assert.equal(
    learningModel.isReviewRecordDue('wiki/demo/placeholder', { reviewState, learningState, now }),
    false
  );
  assert.equal(
    learningModel.isReviewRecordDue('wiki/demo/enrolled', { reviewState, learningState, now }),
    true
  );
  assert.equal(
    learningModel.isReviewRecordDue('wiki/demo/gap', { reviewState, learningState, now }),
    true
  );
  assert.equal(
    learningModel.isReviewRecordDue('wiki/demo/missing', { reviewState, learningState, now }),
    false
  );
});
