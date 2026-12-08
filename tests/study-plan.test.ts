import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import * as planCoreModule from '../cli/src/lib/study-plan/core.js';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

const planCore = planCoreModule as any;

function resolveFrom(docs: Record<string, string>) {
  return (fromRelPath: string, rawTarget: string) => {
    const relPath = planCore.resolveRelativePath(fromRelPath, rawTarget);
    if (!relPath) return null;
    const id = relPath.replace(/\.md$/i, '');
    return { docId: docs[relPath] ? id : null, broken: !docs[relPath] };
  };
}

const docs = {
  'wiki/demo/01-first.md': '# 一',
  'wiki/demo/02-second.md': '# 二',
  'wiki/demo/03-third.md': '# 三',
  'sources/demo/raw.md': '# 原始资料',
  'self/projects/demo.md': '# 示例项目',
};

const planMarkdown = `---
title: 示例学习计划
domain: demo
plan_status: active
journal: ../../self/journal/demo.md
lab_ref: lab/example-starter
map: ../../wiki/_maps/demo-map.md
related:
  - ../../wiki/demo/01-first.md
  - ../../self/projects/demo.md
---

# 示例学习计划

## 学习阶段

### 阶段一：基础

- 资料：[原始资料](../../sources/demo/raw.md)
- 上游：[专题地图](../../wiki/_maps/demo-map.md)
- [ ] 用三句话复述核心概念
- [ ] 画出数据流图

1. [第一篇](../../wiki/demo/01-first.md)
2. [断链占位](../../wiki/demo/missing.md)
3. [第二篇](../../wiki/demo/02-second.md)

### 阶段二：实践

1. [示例项目](../../self/projects/demo.md)
2. [第三篇](../../wiki/demo/03-third.md)

- [ ] 记录一次实验失败与修正
`;

test('显式 ## 学习阶段：多阶段、上游资料、核心顺序与断链占位', () => {
  const plan = planCore.parseStudyPlan({
    planId: 'spaces/study-plans/demo',
    relPath: 'spaces/study-plans/demo.md',
    markdown: planMarkdown,
    resolveLink: resolveFrom(docs),
  });

  assert.equal(plan.structureMode, 'explicit');
  assert.equal(plan.title, '示例学习计划');
  assert.equal(plan.status, 'active');
  assert.equal(plan.journal, '../../self/journal/demo.md');
  assert.equal(plan.labRef, 'lab/example-starter');
  assert.equal(plan.stages.length, 2);

  const [first, second] = plan.stages;
  assert.equal(first.title, '阶段一：基础');
  assert.equal(first.upstream.length, 2);
  assert.equal(first.upstream[0].layer, 'sources');
  assert.equal(first.upstream[0].broken, false);

  assert.equal(first.coreDocs.length, 3);
  assert.deepEqual(
    first.coreDocs.map((doc: any) => doc.orderNumber),
    [1, null, 2]
  );
  assert.equal(first.coreDocs[1].broken, true);
  assert.equal(first.coreDocs[0].docId, 'wiki/demo/01-first');
  assert.equal(first.coreDocs[2].docId, 'wiki/demo/02-second');

  assert.deepEqual(
    first.checkpoints.map((checkpoint: any) => checkpoint.key),
    ['1.1', '1.2']
  );
  assert.equal(first.checkpoints[0].label, '用三句话复述核心概念');

  assert.equal(second.title, '阶段二：实践');
  assert.equal(second.coreDocs[0].docId, 'self/projects/demo');
  assert.deepEqual(
    second.checkpoints.map((checkpoint: any) => checkpoint.key),
    ['2.1']
  );
});

test('Frontmatter 护栏：绝对/越界 lab_ref 与 journal 被拒绝', () => {
  const frontmatter = planCore.normalizePlanFrontmatter({
    plan_status: 'paused',
    journal: '/absolute/private.md',
    lab_ref: '../outside/lab',
    map: '/abs/path.md',
  });
  assert.equal(frontmatter.status, 'paused');
  assert.equal(frontmatter.journal, null);
  assert.equal(frontmatter.labRef, null);
  assert.equal(frontmatter.map, null);
});

test('状态推断：stale → paused，evergreen → completed，其余 active', () => {
  assert.equal(planCore.normalizePlanFrontmatter({ status: 'stale' }).status, 'paused');
  assert.equal(planCore.normalizePlanFrontmatter({ status: 'evergreen' }).status, 'completed');
  assert.equal(planCore.normalizePlanFrontmatter({ status: 'digesting' }).status, 'active');
  assert.equal(planCore.normalizePlanFrontmatter({ plan_status: 'nope' }).status, 'active');
});

test('无 ## 学习阶段 的旧计划 fallback 到显式传入的阅读成员', () => {
  const legacy = `# 旧计划\n\n正文里没有阶段节。\n\n- [第一篇](../../wiki/demo/01-first.md)\n`;
  const fallbackMembers = [
    {
      label: '第一篇',
      rawTarget: '../../wiki/demo/01-first.md',
      relPath: 'wiki/demo/01-first.md',
      docId: 'wiki/demo/01-first',
      kind: 'md',
      layer: 'wiki',
      broken: false,
    },
    {
      label: '断链',
      rawTarget: '../../wiki/demo/missing.md',
      relPath: 'wiki/demo/missing.md',
      docId: null,
      kind: 'md',
      layer: 'wiki',
      broken: true,
    },
  ];
  const plan = planCore.parseStudyPlan({
    relPath: 'spaces/study-plans/legacy.md',
    markdown: legacy,
    fallbackMembers,
    fallbackTitle: '示例地图',
    resolveLink: resolveFrom(docs),
  });
  assert.equal(plan.structureMode, 'fallback');
  assert.equal(plan.stages.length, 1);
  assert.equal(plan.stages[0].title, '示例地图');
  assert.deepEqual(
    plan.stages[0].coreDocs.map((doc: any) => doc.orderNumber),
    [1, null]
  );
  assert.equal(plan.stages[0].checkpoints.length, 0);
});

test('索引层暴露 plans：显式计划解析与无阶段旧计划 fallback 均不报错', () => {
  const kbRoot = makeTempKb('sb-study-plan-', {
    'wiki/demo/01-first.md': '# 一\n',
    'wiki/demo/02-second.md': '# 二\n',
    'wiki/_maps/demo-map.md': '# 地图\n\n## 阅读路线\n\n1. [一](../demo/01-first.md)\n2. [二](../demo/02-second.md)\n',
    'spaces/study-plans/explicit.md': `---
title: 显式计划
map: ../../wiki/_maps/demo-map.md
---
# 显式计划

## 学习阶段

### 阶段一

1. [一](../../wiki/demo/01-first.md)
2. [二](../../wiki/demo/02-second.md)
`,
    'spaces/study-plans/legacy.md': `---
title: 旧计划
map: ../../wiki/_maps/demo-map.md
---
# 旧计划

没有学习阶段节。
`,
    'spaces/study-plans/_draft.md': '# 草稿\n',
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  try {
    const corpus = manager.getCorpus();
    assert.equal(corpus.plans.length, 2);
    const explicit = corpus.plans.find((plan) => plan.id.endsWith('/explicit'))!;
    assert.equal(explicit.structureMode, 'explicit');
    assert.equal(explicit.stages[0].coreDocs.length, 2);
    const legacy = corpus.plans.find((plan) => plan.id.endsWith('/legacy'))!;
    assert.equal(legacy.structureMode, 'fallback');
    assert.equal(legacy.stages[0].coreDocs.length, 2);
    assert.equal(legacy.stages[0].coreDocs[0].docId, 'wiki/demo/01-first');
    assert.equal(corpus.plans.some((plan) => plan.relPath.includes('_draft')), false);
    assert.ok(corpus.learningState);
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});
test('普通无序列表链接不进入核心学习项，后续有序/任务项从 1 编号', () => {
  const markdown = `# 计划

## 学习阶段

### 阶段一

- [参见笔记](../../wiki/demo/03-third.md)
- 资料：[原始资料](../../sources/demo/raw.md)
1. [第一篇](../../wiki/demo/01-first.md)
- [ ] [任务项](../../wiki/demo/02-second.md)
`;
  const plan = planCore.parseStudyPlan({
    relPath: 'spaces/study-plans/demo.md',
    markdown,
    resolveLink: resolveFrom(docs),
  });
  const first = plan.stages[0];
  assert.deepEqual(
    first.coreDocs.map((doc: any) => doc.label),
    ['第一篇', '任务项']
  );
  assert.deepEqual(
    first.coreDocs.map((doc: any) => doc.orderNumber),
    [1, 2]
  );
  assert.equal(first.coreDocs.some((doc: any) => doc.label === '参见笔记'), false);
  assert.equal(first.upstream.length, 1);
  assert.equal(first.upstream[0].label, '原始资料');
});

test('代码围栏里的 ## 学习阶段 不触发 explicit，仍走 fallback', () => {
  const markdown = `# 计划

\`\`\`md
## 学习阶段
### 示例阶段
1. [示例](../../wiki/demo/01-first.md)
\`\`\`

正文。
`;
  const plan = planCore.parseStudyPlan({
    relPath: 'spaces/study-plans/demo.md',
    markdown,
    fallbackMembers: [
      {
        label: '第一篇',
        rawTarget: '../../wiki/demo/01-first.md',
        relPath: 'wiki/demo/01-first.md',
        docId: 'wiki/demo/01-first',
        kind: 'md',
        layer: 'wiki',
        broken: false,
      },
    ],
    fallbackTitle: '回退阶段',
    resolveLink: resolveFrom(docs),
  });
  assert.equal(plan.structureMode, 'fallback');
  assert.equal(plan.stages[0].title, '回退阶段');
  assert.equal(plan.stages[0].coreDocs.length, 1);
});

test('公开学习计划模板的 map 相对路径指向 wiki/_maps', () => {
  const text = fs.readFileSync(
    path.join(process.cwd(), 'doc-templates/11-study-plan.template.md'),
    'utf8'
  );
  assert.match(text, /^map: \.\.\/\.\.\/wiki\/_maps\/example-map\.md$/m);
});
