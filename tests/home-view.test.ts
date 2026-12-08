import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHomeView,
  homeReviewCta,
  isActiveInterviewGap,
  standaloneBarCopy,
} from '../src/lib/kb/home-view';
import type { KbDocSummary, StudyPlan, WeakSpotSummary } from '../src/lib/kb/types';

const EMPTY_WEAK: WeakSpotSummary = {
  activeCount: 0,
  docCount: 0,
  driftedCount: 0,
  spots: [],
  drifted: [],
};

function doc(overrides: Partial<KbDocSummary> & { id: string }): KbDocSummary {
  return {
    relPath: `${overrides.id}.md`,
    fileUri: `file:///${overrides.id}.md`,
    title: overrides.id,
    kind: 'md',
    layer: 'wiki',
    domain: 'demo',
    status: 'inbox',
    tags: [],
    excerpt: '',
    mtimeMs: 1000,
    mtimeIso: new Date(1000).toISOString(),
    wordCount: 10,
    sectionCount: 1,
    mermaidCount: 0,
    oralSegmentCount: 0,
    outboundCount: 0,
    backlinkCount: 0,
    outboundIds: [],
    ...overrides,
  };
}

function plan(id: string, docIds: string[]): StudyPlan {
  return {
    id,
    relPath: `${id}.md`,
    title: id,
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
        coreDocs: docIds.map((docId, index) => ({
          label: docId,
          rawTarget: `${docId}.md`,
          relPath: `${docId}.md`,
          docId,
          kind: 'md',
          layer: 'wiki',
          broken: false,
          orderNumber: index + 1,
        })),
        checkpoints: [],
      },
    ],
  };
}

test('homeReviewCta：弱点优先，其次到期，双 0 清零', () => {
  assert.deepEqual(homeReviewCta(2, 3), {
    state: 'weak',
    label: '开始今日复习（先补弱点）',
    href: '/review?tab=weak-spots',
    weakCount: 2,
    dueCount: 3,
    secondary: null,
  });
  assert.deepEqual(homeReviewCta(0, 3), {
    state: 'due',
    label: '开始今日到期复习',
    href: '/review',
    weakCount: 0,
    dueCount: 3,
    secondary: null,
  });
  assert.deepEqual(homeReviewCta(0, 0), {
    state: 'clear',
    label: '今日记忆已清零',
    href: '/review',
    weakCount: 0,
    dueCount: 0,
    secondary: { label: '去推进学习计划', href: '/plans' },
  });
});

test('buildHomeView：置顶计划优先，最多 2 个，CTA 随进度切换', () => {
  const learningState = {
    version: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    docs: {
      'wiki/p1/a': { status: 'learned' as const, reviewEnabled: true, lastPlanId: null, updatedAt: '2026-01-01T00:00:00.000Z' },
    },
    plans: {
      'spaces/study-plans/p1': {
        pinned: false,
        lastDocId: null,
        completedCheckpoints: [],
        statusOverride: null,
        updatedAt: '2026-01-05T00:00:00.000Z',
      },
      'spaces/study-plans/p2': {
        pinned: true,
        lastDocId: null,
        completedCheckpoints: [],
        statusOverride: null,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      'spaces/study-plans/p3': {
        pinned: false,
        lastDocId: null,
        completedCheckpoints: [],
        statusOverride: null,
        updatedAt: '2026-01-09T00:00:00.000Z',
      },
    },
  };
  const view = buildHomeView({
    docs: [doc({ id: 'wiki/p1/a' }), doc({ id: 'wiki/p1/b' })],
    plans: [
      plan('spaces/study-plans/p1', ['wiki/p1/a', 'wiki/p1/b']),
      plan('spaces/study-plans/p2', ['wiki/p1/a']),
      plan('spaces/study-plans/p3', ['wiki/p1/a', 'wiki/p1/b']),
    ],
    learningState,
    reviewState: { version: 1, updatedAt: '', docs: {} },
    dueIds: [],
    weakSpots: EMPTY_WEAK,
    revisionItems: [],
  });
  assert.deepEqual(
    view.focusPlans.map((focus) => focus.plan.id),
    ['spaces/study-plans/p2', 'spaces/study-plans/p3']
  );
  assert.equal(view.focusPlans[0].cta.kind, 'review');
  assert.equal(view.focusPlans[1].cta.label, '继续学习：wiki/p1/b');
});

test('buildHomeView：无进行中计划给建计划空态；孤点收件箱带预览', () => {
  const view = buildHomeView({
    docs: [
      doc({ id: 'wiki/demo/one', mtimeMs: 3000 }),
      doc({ id: 'wiki/demo/two', mtimeMs: 2000 }),
      doc({ id: 'wiki/demo/three', mtimeMs: 1000 }),
      doc({ id: 'wiki/demo/four', mtimeMs: 500 }),
    ],
    plans: [],
    reviewState: { version: 1, updatedAt: '', docs: {} },
    dueIds: [],
    weakSpots: EMPTY_WEAK,
    revisionItems: [],
  });
  assert.equal(view.focusPlans.length, 0);
  assert.equal(view.emptyPlanCta.href, '/plans');
  assert.equal(view.standalone.total, 4);
  assert.deepEqual(
    view.standalone.preview.map((entry) => entry.id),
    ['wiki/demo/one', 'wiki/demo/two', 'wiki/demo/three']
  );
});

test('buildHomeView：面试冲刺入口与面试复盘缺口计数；旧数据 undefined 零报错', () => {
  const view = buildHomeView({
    docs: [
      doc({ id: 'spaces/interview-sprints/company-a', relPath: 'spaces/interview-sprints/company-a.md', layer: 'spaces', status: 'digesting' }),
      doc({ id: 'wiki/demo/one' }),
    ],
    plans: null,
    learningState: undefined,
    reviewState: null,
    dueIds: null,
    weakSpots: null,
    revisionItems: [
      {
        id: 'rq_1',
        channel: 'interview-debrief',
        status: 'open',
        relPath: 'self/interviews/demo.md',
        kind: 'question',
        intent: 'deepen',
        note: '',
        anchor: { kind: 'document' },
        layer: 'self',
        docKind: 'md',
      } as any,
      {
        id: 'rq_2',
        channel: 'doc-reader',
        status: 'open',
        relPath: 'wiki/demo/one.md',
        note: '',
        anchor: { kind: 'document' },
      } as any,
      {
        id: 'rq_3',
        channel: 'interview-debrief',
        status: 'resolved',
        relPath: 'self/interviews/demo.md',
        note: '',
        anchor: { kind: 'document' },
      } as any,
    ],
  });
  assert.deepEqual(
    view.interview.sprints.map((sprint) => sprint.id),
    ['spaces/interview-sprints/company-a']
  );
  assert.equal(view.interview.gapCount, 1);
  assert.equal(view.review.state, 'clear');
  assert.equal(view.standalone.total, 1);
  assert.equal(view.health.total, 0);
});

test('isActiveInterviewGap 只认 open/needs-info 且 channel=interview-debrief', () => {
  assert.equal(isActiveInterviewGap({ channel: 'interview-debrief', status: 'open' } as any), true);
  assert.equal(isActiveInterviewGap({ channel: 'interview-debrief', status: 'needs-info' } as any), true);
  assert.equal(isActiveInterviewGap({ channel: 'interview-debrief', status: 'applied' } as any), false);
  assert.equal(isActiveInterviewGap({ channel: 'doc-reader', status: 'open' } as any), false);
  assert.equal(isActiveInterviewGap(null), false);
});

test('standaloneBarCopy 随派生学习态返回按钮文案；已学完/归档不再展示孤点动作', () => {
  assert.deepEqual(standaloneBarCopy('not_started'), {
    primaryLabel: '消化完成 · 加入定期复习',
    archiveLabel: '读完归档 · 不入复习',
  });
  assert.deepEqual(standaloneBarCopy('in_progress'), {
    primaryLabel: '消化完成 · 加入定期复习',
    archiveLabel: '读完归档 · 不入复习',
  });
  assert.equal(standaloneBarCopy('learned'), null);
  assert.equal(standaloneBarCopy('archived'), null);
});

test('buildHomeView：反斜杠 relPath 的面试冲刺包仍被识别', () => {
  const view = buildHomeView({
    docs: [
      doc({
        id: 'spaces/interview-sprints/company-c',
        relPath: 'spaces\\interview-sprints\\company-c.md',
        layer: 'spaces',
        status: 'digesting',
      }),
    ],
    plans: [],
    reviewState: { version: 1, updatedAt: '', docs: {} },
    dueIds: [],
    weakSpots: EMPTY_WEAK,
    revisionItems: [],
  });
  assert.deepEqual(
    view.interview.sprints.map((sprint) => sprint.id),
    ['spaces/interview-sprints/company-c']
  );
});