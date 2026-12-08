import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { selectStandaloneDocs } from '../src/lib/kb/learning-model';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

function md(title: string, status: string, body = '正文。'): string {
  return `---
title: ${title}
domain: demo
status: ${status}
---
# ${title}

${body}
`;
}

/**
 * 同一张孤点夹具表同时驱动 App 与 CLI：
 * - App 走 KbIndexManager 的 corpus + learning-model 转发；
 * - CLI 走 `synova study brief --json` 的 standalone 输出。
 * 两边必须来自同一个 `selectStandaloneDocs` 谓词并返回完全一致的 id/顺序。
 */
function makeParityKb(): string {
  const kbRoot = makeTempKb('sb-standalone-parity-', {
    'sources/raw/inbox-source.md': md('待消化原始资料', 'inbox'),
    'sources/raw/raw.html': '<html><body>raw</body></html>',
    'wiki/demo/inbox.md': md('待消化 Wiki', 'inbox'),
    'wiki/demo/digesting.md': md('消化中 Wiki', 'digesting'),
    'wiki/demo/evergreen.md': md('常青 Wiki', 'evergreen'),
    'wiki/_maps/demo-map.md': md('示例地图', 'evergreen', '- [待消化 Wiki](../demo/inbox.md)\n'),
    'wiki/plan/active-core.md': md('活跃计划核心', 'inbox'),
    'wiki/plan/paused-core.md': md('暂停计划核心', 'inbox'),
    'wiki/demo/legacy-rated.md': md('旧复习记录', 'evergreen'),
    'wiki/demo/learned.md': md('已学完', 'inbox'),
    'wiki/demo/archived.md': md('已归档', 'inbox'),
    'wiki/demo/in-progress.md': md('学习中', 'inbox'),
    'self/projects/demo.md': md('个人项目', 'inbox'),
    'spaces/study-plans/active.md': `---
title: 活跃计划
plan_status: active
---
# 活跃计划

## 学习阶段

### 阶段一

1. [活跃计划核心](../../wiki/plan/active-core.md)
`,
    'spaces/study-plans/paused.md': `---
title: 暂停计划
plan_status: paused
---
# 暂停计划

## 学习阶段

### 阶段一

1. [暂停计划核心](../../wiki/plan/paused-core.md)
`,
  });

  fs.mkdirSync(path.join(kbRoot, '.kb'), { recursive: true });
  fs.writeFileSync(
    path.join(kbRoot, '.kb/learning-state.json'),
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        docs: {
          'wiki/demo/learned': {
            status: 'learned',
            reviewEnabled: true,
            lastPlanId: null,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          'wiki/demo/archived': {
            status: 'archived',
            reviewEnabled: false,
            lastPlanId: null,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          'wiki/demo/in-progress': {
            status: 'in_progress',
            reviewEnabled: true,
            lastPlanId: null,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        },
        plans: {},
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(kbRoot, '.kb/review-state.json'),
    JSON.stringify(
      {
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        docs: {
          'wiki/demo/legacy-rated': {
            docId: 'wiki/demo/legacy-rated',
            mastery: 'partial',
            dueDate: '2099-01-01',
            dueAt: '2099-01-01T00:00:00.000Z',
            reviewCount: 3,
            streak: 2,
            fsrsCard: {
              due: '2099-01-01T00:00:00.000Z',
              stability: 1,
              difficulty: 5,
              scheduled_days: 1,
              reps: 3,
              lapses: 0,
              learning_steps: 0,
              state: 2,
            },
            logs: [],
          },
        },
      },
      null,
      2
    )
  );
  return kbRoot;
}

test('同一夹具表：App 与 CLI synova study brief 的孤点结果完全一致', async () => {
  const kbRoot = makeParityKb();
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  try {
    const corpus = manager.getCorpus();
    const appDocs = selectStandaloneDocs({
      docs: corpus.docs,
      plans: corpus.plans,
      learningState: corpus.learningState,
      reviewState: corpus.reviewState,
    });

    const chunks: string[] = [];
    const ui = {
      print: (value: string) => chunks.push(String(value)),
      info: () => {},
      ok: () => {},
      warn: () => {},
    };
    const { runStudy } = (await import('../cli/src/commands/study.js')) as any;
    const code = await runStudy(
      ['brief'],
      { json: true, kb: kbRoot },
      { ui, cwd: kbRoot, env: process.env }
    );
    assert.equal(code, 0);
    const payload = JSON.parse(chunks.join(''));

    assert.deepEqual(
      appDocs.map((doc) => doc.id),
      payload.standalone.docs.map((doc: { id: string }) => doc.id)
    );
    assert.deepEqual(
      appDocs.map((doc) => doc.relPath),
      payload.standalone.docs.map((doc: { relPath: string }) => doc.relPath)
    );
    assert.equal(payload.standalone.total, appDocs.length);

    const ids = appDocs.map((doc) => doc.id);
    assert.ok(ids.includes('sources/raw/inbox-source'));
    assert.ok(ids.includes('wiki/demo/inbox'));
    assert.ok(ids.includes('wiki/demo/digesting'));
    assert.ok(ids.includes('wiki/demo/in-progress'));
    assert.ok(ids.includes('wiki/plan/paused-core'));
    for (const rejected of [
      'sources/raw/raw.html',
      'wiki/demo/evergreen',
      'wiki/_maps/demo-map',
      'wiki/plan/active-core',
      'wiki/demo/legacy-rated',
      'wiki/demo/learned',
      'wiki/demo/archived',
      'self/projects/demo',
    ]) {
      assert.ok(!ids.includes(rejected), `不应进入孤点：${rejected}`);
    }
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});