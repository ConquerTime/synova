import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { buildHomeView } from '../src/lib/kb/home-view';
import { buildPlanEntries } from '../src/lib/kb/plan-view';
import { selectStandaloneDocs } from '../src/lib/kb/learning-model';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

/**
 * Phase 2 旧数据视图夹具：无 `.kb/learning-state.json`、旧版 `.kb/review-state.json`
 * （无 enrolledAt）、旧版 `.kb/revision-queue.json`（无 kind/planId/interview-debrief），
 * 以及没有 `## 学习阶段` 的旧计划，都必须零报错地驱动 `/`、`/plans` 与孤点视图。
 */
function writeLegacyKb(): string {
  const kbRoot = makeTempKb('sb-phase2-legacy-', {
    'wiki/demo/standalone.md': `---
title: 待消化单篇
domain: demo
status: inbox
---
# 待消化单篇

正文。
`,
    'wiki/demo/plan-doc.md': `---
title: 旧计划核心文档
domain: demo
status: inbox
---
# 旧计划核心文档

正文。
`,
    'wiki/demo/rated.md': `---
title: 旧复习记录
domain: demo
status: evergreen
---
# 旧复习记录

正文。
`,
    'spaces/study-plans/legacy.md': `---
title: 旧版学习计划
status: digesting
related:
  - ../../wiki/demo/plan-doc.md
---
# 旧版学习计划

没有学习阶段节的旧计划正文。
`,
  });

  fs.mkdirSync(path.join(kbRoot, '.kb'), { recursive: true });
  fs.writeFileSync(
    path.join(kbRoot, '.kb/review-state.json'),
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2025-01-01T00:00:00.000Z',
        docs: {
          'wiki/demo/rated': {
            docId: 'wiki/demo/rated',
            mastery: 'partial',
            dueDate: '2020-01-01',
            dueAt: '2020-01-01T00:00:00.000Z',
            reviewCount: 2,
            streak: 1,
            fsrsCard: {
              due: '2020-01-01T00:00:00.000Z',
              stability: 1,
              difficulty: 5,
              scheduled_days: 1,
              reps: 2,
              lapses: 0,
              learning_steps: 0,
              state: 2,
            },
            logs: [],
            // 旧数据：没有 enrolledAt
          },
        },
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(kbRoot, '.kb/revision-queue.json'),
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2025-01-01T00:00:00.000Z',
        items: [
          {
            // 旧数据：没有 kind / planId / interview-debrief
            id: 'rq_legacy',
            channel: 'doc-reader',
            relPath: 'wiki/demo/standalone.md',
            layer: 'wiki',
            docKind: 'md',
            anchor: { kind: 'document' },
            targetPath: null,
            intent: null,
            note: '旧修订项',
            aiSnapshot: null,
            dedupeKey: null,
            status: 'open',
            changeSummary: null,
            changedFiles: [],
            history: [],
            createdAt: '2025-01-01T00:00:00.000Z',
            updatedAt: '2025-01-01T00:00:00.000Z',
            closedAt: null,
          },
        ],
      },
      null,
      2
    )
  );
  return kbRoot;
}

test('旧版 .kb 与无 ## 学习阶段 的旧计划：corpus / home / plans / standalone 零报错', () => {
  const kbRoot = writeLegacyKb();
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  try {
    const corpus = manager.getCorpus();
    assert.ok(fs.existsSync(path.join(kbRoot, '.kb/learning-state.json')));
    assert.equal(corpus.plans.length, 1);
    assert.equal(corpus.plans[0].structureMode, 'fallback');

    const entries = buildPlanEntries({
      plans: corpus.plans,
      learningState: corpus.learningState,
      reviewState: corpus.reviewState,
      dueIds: corpus.dueIds,
      weakSpots: corpus.weakSpots,
    });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].progress.learning.total, 1);

    const home = buildHomeView({
      docs: corpus.docs,
      plans: corpus.plans,
      learningState: corpus.learningState,
      reviewState: corpus.reviewState,
      dueIds: corpus.dueIds,
      weakSpots: corpus.weakSpots,
      revisionItems: [],
      health: corpus.health,
    });
    assert.equal(home.focusPlans.length, 1);
    assert.equal(home.review.state, 'due');

    const standalone = selectStandaloneDocs({
      docs: corpus.docs,
      plans: corpus.plans,
      learningState: corpus.learningState,
      reviewState: corpus.reviewState,
    });
    assert.deepEqual(
      standalone.map((doc) => doc.id),
      ['wiki/demo/standalone']
    );
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});

test('空知识库：corpus / home 视图全部降级为 0，不抛异常', () => {
  const kbRoot = makeTempKb('sb-phase2-empty-', {
    'sources/.gitkeep': '',
    'wiki/.gitkeep': '',
    'self/.gitkeep': '',
    'spaces/.gitkeep': '',
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  try {
    const corpus = manager.getCorpus();
    const home = buildHomeView({
      docs: corpus.docs,
      plans: corpus.plans,
      learningState: corpus.learningState,
      reviewState: corpus.reviewState,
      dueIds: corpus.dueIds,
      weakSpots: corpus.weakSpots,
      revisionItems: [],
      health: corpus.health,
    });
    assert.equal(home.focusPlans.length, 0);
    assert.equal(home.standalone.total, 0);
    assert.equal(home.review.state, 'clear');
    assert.equal(home.interview.sprints.length, 0);
    assert.equal(home.health.total, 0);
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});