import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildInterviewCardBridgeAction,
  buildInterviewDebriefBridgeAction,
  buildSprintLinksForDoc,
  buildSprintLinksForPlan,
} from '../src/lib/kb/interview-bridge';
import type { KbDocSummary, KbEdge, StudyPlan } from '../src/lib/kb/types';

function doc(overrides: Partial<KbDocSummary> & { id: string }): KbDocSummary {
  return {
    relPath: `${overrides.id}.md`,
    fileUri: `file:///${overrides.id}.md`,
    title: overrides.id,
    kind: 'md',
    layer: 'wiki',
    domain: 'demo',
    status: 'evergreen',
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

function edge(source: string, target: string): KbEdge {
  return { id: `${source}->${target}`, source, target, kind: 'related' };
}

const DOCS = [
  doc({ id: 'wiki/demo/one', title: '第一篇' }),
  doc({ id: 'wiki/demo/two', title: '第二篇' }),
  doc({
    id: 'spaces/interview-sprints/company-a',
    relPath: 'spaces/interview-sprints/company-a.md',
    layer: 'spaces',
    title: '示例公司 A 一轮',
  }),
  doc({
    id: 'spaces/interview-sprints/company-b',
    relPath: 'spaces/interview-sprints/company-b.md',
    layer: 'spaces',
    title: '示例公司 B 二轮',
  }),
];

const EDGES = [
  edge('spaces/interview-sprints/company-a', 'wiki/demo/one'),
  edge('spaces/interview-sprints/company-a', 'wiki/demo/two'),
  edge('spaces/interview-sprints/company-b', 'wiki/demo/two'),
  edge('wiki/demo/one', 'spaces/interview-sprints/company-a'),
];

function plan(coreIds: string[]): StudyPlan {
  return {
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
        coreDocs: coreIds.map((docId, index) => ({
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

test('正向：冲刺包按出链匹配文档，去重并统计 matchedDocCount', () => {
  const links = buildSprintLinksForDoc('wiki/demo/two', { docs: DOCS, edges: EDGES });
  assert.deepEqual(
    links.map((link) => [link.id, link.matchedDocCount]),
    [
      ['spaces/interview-sprints/company-a', 1],
      ['spaces/interview-sprints/company-b', 1],
    ]
  );

  const planLinks = buildSprintLinksForPlan(plan(['wiki/demo/one', 'wiki/demo/two']), {
    docs: DOCS,
    edges: EDGES,
  });
  assert.deepEqual(
    planLinks.map((link) => [link.id, link.matchedDocCount]),
    [
      ['spaces/interview-sprints/company-a', 2],
      ['spaces/interview-sprints/company-b', 1],
    ]
  );
});

test('正向：无关联、缺 edges 或 undefined 输入返回空数组', () => {
  assert.deepEqual(buildSprintLinksForDoc('wiki/demo/missing', { docs: DOCS, edges: EDGES }), []);
  assert.deepEqual(buildSprintLinksForDoc('wiki/demo/one', { docs: DOCS, edges: null }), []);
  assert.deepEqual(buildSprintLinksForDoc(null, { docs: null, edges: null }), []);
  assert.deepEqual(buildSprintLinksForPlan(null, {}), []);
});

test('反向卡片：docId 与 sourceFile 双路径解析，未入复习给出 needsEnroll', () => {
  const docsById = new Map(DOCS.map((entry) => [entry.id, entry]));
  const byDocId = buildInterviewCardBridgeAction(
    {
      id: 'card-1',
      docId: 'wiki/demo/one',
      sourceFile: 'wiki/demo/one.md',
      topic: '示例主题',
      question: '如何解释示例机制？',
      answerMarkdown: '示例答案',
    },
    docsById,
    { docs: {} }
  );
  assert.ok(byDocId);
  assert.equal(byDocId.docId, 'wiki/demo/one');
  assert.equal(byDocId.needsEnroll, true);
  assert.equal(byDocId.queueInput.channel, 'interview-debrief');
  assert.equal(byDocId.queueInput.kind, 'question');
  assert.equal(byDocId.queueInput.intent, 'deepen');
  assert.equal(byDocId.queueInput.relPath, 'wiki/demo/one.md');
  assert.equal(byDocId.queueInput.dedupeKey, 'interview-card:card-1');
  assert.ok(byDocId.queueInput.note.includes('示例主题'));

  const enrolled = buildInterviewCardBridgeAction(
    {
      id: 'card-2',
      sourceFile: 'wiki/demo/two.md',
      topic: '示例主题',
      question: '示例问题',
      answerMarkdown: '',
    },
    docsById,
    {
      docs: {
        'wiki/demo/two': {
          docId: 'wiki/demo/two',
          mastery: 'partial',
          dueDate: '2026-01-01',
          dueAt: '2026-01-01T00:00:00.000Z',
          reviewCount: 2,
          streak: 1,
          fsrsCard: {
            due: '2026-01-01T00:00:00.000Z',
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
    }
  );
  assert.ok(enrolled);
  assert.equal(enrolled.docId, 'wiki/demo/two');
  assert.equal(enrolled.needsEnroll, false);
});

test('反向卡片：无法落点 Markdown 文档时隐藏动作（不给死按钮）', () => {
  const docsById = new Map(DOCS.map((entry) => [entry.id, entry]));
  assert.equal(
    buildInterviewCardBridgeAction(
      undefined,
      docsById
    ),
    null
  );
  assert.equal(
    buildInterviewCardBridgeAction(
      {
        id: 'card-missing',
        sourceFile: 'sources/raw/file.html',
        docId: undefined,
        topic: '',
        question: '',
        answerMarkdown: '',
      },
      docsById
    ),
    null
  );
  assert.equal(
    buildInterviewCardBridgeAction(
      {
        id: 'card-unknown',
        sourceFile: 'wiki/demo/unknown.md',
        docId: undefined,
        topic: '',
        question: '',
        answerMarkdown: '',
      },
      docsById
    ),
    null
  );
});

test('反向复盘：payload 带场次与 gaps，dedupeKey 幂等；旧数据缺 sections 零报错', () => {
  const docsById = new Map(DOCS.map((entry) => [entry.id, entry]));
  docsById.set(
    'self/interviews/demo',
    doc({ id: 'self/interviews/demo', relPath: 'self/interviews/demo.md', layer: 'self' })
  );
  const action = buildInterviewDebriefBridgeAction(
    {
      id: 'debrief-1',
      docId: 'self/interviews/demo',
      sourceFile: 'self/interviews/demo.md',
      company: '示例公司 A',
      round: '二面',
      sections: {
        priorities: '',
        questions: '',
        gaps: '分布式一致性解释不清楚',
        nextSteps: '',
      },
    },
    docsById
  );
  assert.ok(action);
  assert.equal(action.docId, 'self/interviews/demo');
  assert.equal(action.queueInput.dedupeKey, 'interview-debrief:debrief-1');
  assert.ok(action.queueInput.note.includes('示例公司 A · 二面'));
  assert.ok(action.queueInput.note.includes('分布式一致性解释不清楚'));

  const legacy = buildInterviewDebriefBridgeAction(
    {
      id: 'debrief-legacy',
      sourceFile: 'self/interviews/demo.md',
      company: '',
      round: '',
      sections: undefined as any,
    },
    docsById
  );
  assert.ok(legacy);
  assert.equal(legacy.queueInput.dedupeKey, 'interview-debrief:debrief-legacy');
  assert.ok(legacy.queueInput.note.includes('短板摘要'));
  assert.equal(buildInterviewDebriefBridgeAction(null, docsById), null);
});

test('正向：反斜杠 relPath 的冲刺包仍参与关联匹配（POSIX 归一）', () => {
  const docs = [
    ...DOCS,
    doc({
      id: 'spaces/interview-sprints/company-c',
      relPath: 'spaces\\interview-sprints\\company-c.md',
      layer: 'spaces',
      title: '示例公司 C 一面',
    }),
  ];
  const edges = [...EDGES, edge('spaces/interview-sprints/company-c', 'wiki/demo/one')];
  const links = buildSprintLinksForDoc('wiki/demo/one', { docs, edges });
  assert.ok(links.some((link) => link.id === 'spaces/interview-sprints/company-c'));
});