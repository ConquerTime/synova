import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import {
  createLearningDocHandlers,
  createLearningHandlers,
  createLearningPlanHandlers,
} from '../src/lib/kb/learning-service';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

function createFixture() {
  const kbRoot = makeTempKb('sb-learning-api-', {
    'wiki/demo/01-first.md': '# 一\n\n正文。\n',
    'wiki/demo/02-second.md': '# 二\n\n正文。\n',
    'spaces/study-plans/demo.md': `---
title: 示例计划
plan_status: active
---
# 示例计划

## 学习阶段

### 阶段一

- [ ] 练习一

1. [一](../../wiki/demo/01-first.md)
2. [二](../../wiki/demo/02-second.md)
`,
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  return {
    kbRoot,
    manager,
    learning: createLearningHandlers({ getIndexManager: () => manager }),
    doc: createLearningDocHandlers({ getIndexManager: () => manager }),
    plan: createLearningPlanHandlers({ getIndexManager: () => manager }),
  };
}

function jsonRequest(body: unknown): Request {
  return new Request('http://localhost/api/learning/doc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function readJson(res: Response): Promise<any> {
  return res.json();
}

function cleanup(fixture: ReturnType<typeof createFixture>): void {
  fixture.manager.close();
  removeTempKb(fixture.kbRoot);
}

test('GET /api/learning 暴露 plans 与初始化后的 learningState', async () => {
  const fixture = createFixture();
  try {
    const res = fixture.learning.GET();
    assert.equal(res.status, 200);
    const body = await readJson(res);
    assert.equal(body.ok, true);
    assert.equal(body.plans.length, 1);
    assert.equal(body.plans[0].id, 'spaces/study-plans/demo');
    assert.deepEqual(body.learningState.docs, {});
    assert.ok(fs.existsSync(path.join(fixture.kbRoot, '.kb', 'learning-state.json')));
  } finally {
    cleanup(fixture);
  }
});

test('POST /api/learning/doc 标记学完并联动 enrollForReview', async () => {
  const fixture = createFixture();
  try {
    const res = await fixture.doc.POST(
      jsonRequest({
        docId: 'wiki/demo/01-first',
        status: 'learned',
        planId: 'spaces/study-plans/demo',
        enrollReview: true,
      })
    );
    assert.equal(res.status, 200);
    const body = await readJson(res);
    assert.equal(body.learningState.docs['wiki/demo/01-first'].status, 'learned');
    assert.equal(body.learningState.docs['wiki/demo/01-first'].lastPlanId, 'spaces/study-plans/demo');
    assert.equal(body.enrolled, true);

    const reviewState = JSON.parse(
      fs.readFileSync(path.join(fixture.kbRoot, '.kb', 'review-state.json'), 'utf8')
    );
    const record = reviewState.docs['wiki/demo/01-first'];
    assert.ok(record.enrolledAt);
    assert.equal(record.reviewCount, 0);

    const after = await readJson(fixture.learning.GET());
    assert.equal(after.learningState.docs['wiki/demo/01-first'].status, 'learned');
  } finally {
    cleanup(fixture);
  }
});

test('POST /api/learning/plan 勾选检查点、置顶与 lastDocId 持久化', async () => {
  const fixture = createFixture();
  try {
    const checkpoint = await fixture.plan.POST(
      jsonRequest({
        action: 'toggle-checkpoint',
        planId: 'spaces/study-plans/demo',
        key: '1.1',
        done: true,
      })
    );
    assert.equal(checkpoint.status, 200);
    let body = await readJson(checkpoint);
    assert.deepEqual(body.learningState.plans['spaces/study-plans/demo'].completedCheckpoints, ['1.1']);

    const pinned = await readJson(
      await fixture.plan.POST(
        jsonRequest({ action: 'set-pin', planId: 'spaces/study-plans/demo', pinned: true })
      )
    );
    assert.equal(pinned.learningState.plans['spaces/study-plans/demo'].pinned, true);

    const lastDoc = await readJson(
      await fixture.plan.POST(
        jsonRequest({
          action: 'set-last-doc',
          planId: 'spaces/study-plans/demo',
          docId: 'wiki/demo/02-second',
        })
      )
    );
    assert.equal(
      lastDoc.learningState.plans['spaces/study-plans/demo'].lastDocId,
      'wiki/demo/02-second'
    );

    const undone = await readJson(
      await fixture.plan.POST(
        jsonRequest({
          action: 'toggle-checkpoint',
          planId: 'spaces/study-plans/demo',
          key: '1.1',
          done: false,
        })
      )
    );
    assert.deepEqual(undone.learningState.plans['spaces/study-plans/demo'].completedCheckpoints, []);
  } finally {
    cleanup(fixture);
  }
});

test('未找到计划或文档时返回 404，参数非法时返回 400', async () => {
  const fixture = createFixture();
  try {
    const unknownPlan = await fixture.doc.POST(
      jsonRequest({ docId: 'wiki/demo/01-first', status: 'learned', planId: 'missing' })
    );
    assert.equal(unknownPlan.status, 404);

    const unknownDoc = await fixture.doc.POST(
      jsonRequest({ docId: 'wiki/demo/none', status: 'learned' })
    );
    assert.equal(unknownDoc.status, 404);

    const invalid = await fixture.plan.POST(
      jsonRequest({ action: 'toggle-checkpoint', planId: 'spaces/study-plans/demo' })
    );
    assert.equal(invalid.status, 400);
  } finally {
    cleanup(fixture);
  }
});
test('撤销学完禁用复习并清除未首测 enrolledAt，再次学完恢复次日排期', async () => {
  const fixture = createFixture();
  try {
    const first = await readJson(
      await fixture.doc.POST(
        jsonRequest({
          docId: 'wiki/demo/01-first',
          status: 'learned',
          planId: 'spaces/study-plans/demo',
          enrollReview: true,
        })
      )
    );
    assert.equal(first.learningState.docs['wiki/demo/01-first'].reviewEnabled, true);
    assert.ok(
      JSON.parse(
        fs.readFileSync(path.join(fixture.kbRoot, '.kb', 'review-state.json'), 'utf8')
      ).docs['wiki/demo/01-first'].enrolledAt
    );

    const undo = await readJson(
      await fixture.doc.POST(
        jsonRequest({
          docId: 'wiki/demo/01-first',
          status: 'in_progress',
          planId: 'spaces/study-plans/demo',
          reviewEnabled: false,
          enrollReview: false,
        })
      )
    );
    assert.equal(undo.learningState.docs['wiki/demo/01-first'].reviewEnabled, false);
    const undoneRecord = JSON.parse(
      fs.readFileSync(path.join(fixture.kbRoot, '.kb', 'review-state.json'), 'utf8')
    ).docs['wiki/demo/01-first'];
    assert.equal(undoneRecord.enrolledAt, undefined);
    assert.equal(undoneRecord.reviewCount, 0);

    const again = await readJson(
      await fixture.doc.POST(
        jsonRequest({
          docId: 'wiki/demo/01-first',
          status: 'learned',
          planId: 'spaces/study-plans/demo',
          enrollReview: true,
        })
      )
    );
    assert.equal(again.learningState.docs['wiki/demo/01-first'].reviewEnabled, true);
    assert.equal(again.enrolled, true);
    const reEnrolled = JSON.parse(
      fs.readFileSync(path.join(fixture.kbRoot, '.kb', 'review-state.json'), 'utf8')
    ).docs['wiki/demo/01-first'];
    assert.ok(reEnrolled.enrolledAt);
    assert.equal(reEnrolled.dueDate, new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  } finally {
    cleanup(fixture);
  }
});
