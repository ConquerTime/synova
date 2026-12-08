import assert from 'node:assert/strict';
import test from 'node:test';
import * as learningModelModule from '../cli/src/lib/learning-state/model.js';
import type { KbDocSummary, StudyPlan } from '../src/lib/kb/types';

const learningModel = learningModelModule as any;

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

function plan(id: string, status: 'active' | 'paused' | 'completed', docIds: string[]): StudyPlan {
  return {
    id,
    relPath: `${id}.md`,
    title: id,
    domain: 'demo',
    status,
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

const BASE_DOCS: KbDocSummary[] = [
  doc({ id: 'wiki/demo/inbox-recent', relPath: 'wiki/demo/inbox-recent.md', mtimeMs: 5000 }),
  doc({ id: 'wiki/demo/digesting', relPath: 'wiki/demo/digesting.md', status: 'digesting', mtimeMs: 4000 }),
  doc({ id: 'sources/raw/article', relPath: 'sources/raw/article.md', layer: 'sources', status: 'inbox', mtimeMs: 3000 }),
  doc({ id: 'wiki/demo/tie-a', relPath: 'wiki/demo/tie-a.md', mtimeMs: 2000 }),
  doc({ id: 'wiki/demo/tie-b', relPath: 'wiki/demo/tie-b.md', mtimeMs: 2000 }),
];

test('selectStandaloneDocs：仅 sources/wiki 的 inbox/digesting，按 mtime 倒序并稳定 id 升序', () => {
  const selected = learningModel.selectStandaloneDocs({
    docs: BASE_DOCS,
    plans: [],
    learningState: { docs: {}, plans: {} },
    reviewState: { docs: {} },
  });
  assert.deepEqual(
    selected.map((entry: KbDocSummary) => entry.id),
    [
      'wiki/demo/inbox-recent',
      'wiki/demo/digesting',
      'sources/raw/article',
      'wiki/demo/tie-a',
      'wiki/demo/tie-b',
    ]
  );
});

test('selectStandaloneDocs 拒绝：非 md、非 sources/wiki、wiki/_maps、活跃计划核心文档', () => {
  const docs: KbDocSummary[] = [
    ...BASE_DOCS,
    doc({ id: 'wiki/demo/html', relPath: 'wiki/demo/html.html', kind: 'html' }),
    doc({ id: 'self/projects/demo', relPath: 'self/projects/demo.md', layer: 'self' }),
    doc({ id: 'spaces/interview-sprints/qb', relPath: 'spaces/interview-sprints/qb.md', layer: 'spaces' }),
    doc({ id: 'wiki/_maps/demo-map', relPath: 'wiki/_maps/demo-map.md' }),
    doc({ id: 'wiki/plan/core', relPath: 'wiki/plan/core.md' }),
  ];
  const selected = learningModel.selectStandaloneDocs({
    docs,
    plans: [plan('spaces/study-plans/active', 'active', ['wiki/plan/core'])],
    learningState: { docs: {}, plans: {} },
    reviewState: { docs: {} },
  });
  const ids = selected.map((entry: KbDocSummary) => entry.id);
  assert.ok(!ids.includes('wiki/demo/html'));
  assert.ok(!ids.includes('self/projects/demo'));
  assert.ok(!ids.includes('spaces/interview-sprints/qb'));
  assert.ok(!ids.includes('wiki/_maps/demo-map'));
  assert.ok(!ids.includes('wiki/plan/core'));
});

test('selectStandaloneDocs：暂停/完成计划不阻止孤点；已学完、已归档、旧数据 reviewCount>0 一律拒绝', () => {
  const docs: KbDocSummary[] = [
    doc({ id: 'wiki/plan/paused-doc', relPath: 'wiki/plan/paused-doc.md' }),
    doc({ id: 'wiki/plan/completed-doc', relPath: 'wiki/plan/completed-doc.md' }),
    doc({ id: 'wiki/demo/learned', relPath: 'wiki/demo/learned.md' }),
    doc({ id: 'wiki/demo/archived', relPath: 'wiki/demo/archived.md' }),
    doc({ id: 'wiki/demo/legacy-rated', relPath: 'wiki/demo/legacy-rated.md' }),
    doc({ id: 'wiki/demo/in-progress', relPath: 'wiki/demo/in-progress.md' }),
  ];
  const selected = learningModel.selectStandaloneDocs({
    docs,
    plans: [
      plan('spaces/study-plans/paused', 'paused', ['wiki/plan/paused-doc']),
      plan('spaces/study-plans/completed', 'completed', ['wiki/plan/completed-doc']),
    ],
    learningState: {
      docs: {
        'wiki/demo/learned': { status: 'learned', reviewEnabled: true },
        'wiki/demo/archived': { status: 'archived', reviewEnabled: false },
        'wiki/demo/in-progress': { status: 'in_progress', reviewEnabled: true },
      },
      plans: {},
    },
    reviewState: {
      docs: {
        'wiki/demo/legacy-rated': { docId: 'wiki/demo/legacy-rated', reviewCount: 2 },
      },
    },
  });
  const ids = selected.map((entry: KbDocSummary) => entry.id);
  assert.ok(ids.includes('wiki/plan/paused-doc'));
  assert.ok(ids.includes('wiki/plan/completed-doc'));
  assert.ok(ids.includes('wiki/demo/in-progress'));
  assert.ok(!ids.includes('wiki/demo/learned'));
  assert.ok(!ids.includes('wiki/demo/archived'));
  assert.ok(!ids.includes('wiki/demo/legacy-rated'));
});

test('selectStandaloneDocs：缺 docs/plans/learningState/reviewState 输入零报错', () => {
  assert.deepEqual(
    learningModel.selectStandaloneDocs({
      docs: undefined,
      plans: undefined,
      learningState: undefined,
      reviewState: undefined,
    }),
    []
  );
});