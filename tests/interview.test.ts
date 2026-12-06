import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildCoachMessages,
  buildCoachSystemPrompt,
  buildReviewMessages,
  buildReviewSystemPrompt,
} from '../src/lib/interview/ai-prompts';
import { InterviewCorpusManager } from '../src/lib/interview/corpus';
import { parseKnowledgeCorpus } from '../src/lib/interview/parsers/knowledge-parser';
import {
  normalizeFeishuMarkdown,
  stripFrontmatter,
} from '../src/lib/interview/parsers/markdown-utils';
import { parseProjectsDirectory } from '../src/lib/interview/parsers/projects-parser';
import { pickDefaultScriptId } from '../src/lib/interview/script-selection';
import { getScriptAvailability } from '../src/lib/interview/script-availability';
import { findProvenanceMatches } from '../src/lib/interview/provenance-highlighter';
import { computeNextReview, InterviewStore } from '../src/lib/interview/store';
import { createInterviewFixture, createInterviewFixtureProfile } from './helpers/interview-fixture';
import type { InterviewProfile } from '../src/lib/interview/profile';
import { removeTempKb } from './helpers/kb-fixtures';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

test('stripFrontmatter and normalizeFeishuMarkdown strip YAML frontmatter and clean Feishu quirks', () => {
  const raw = `---
title: 示例文档
domain: ai-agent
---
&#x20; → Thought: foo
\`\`\`Plain Text
a_b\\[0\\]
\`\`\``;
  const { content, data } = stripFrontmatter(raw);
  assert.equal(data.title, '示例文档');
  assert.ok(!content.includes('domain: ai-agent'));
  const out = normalizeFeishuMarkdown(content);
  assert.ok(!out.includes('&#x20;'));
  assert.ok(out.includes('```text'));
  assert.ok(out.includes('a_b[0]'));
});

test('provenance matcher enforces A/B/C/D tiers accurately', () => {
  const catalog = createInterviewFixtureProfile().provenance;
  const atlasMatches = findProvenanceMatches(
    '课堂启动耗时从十余秒压到 4 秒，查询响应百毫秒级，覆盖 36 种语句形态。',
    'atlas',
    catalog
  );
  const tierByPattern = new Map(atlasMatches.map((m) => [m.text, m.entry.tier]));
  assert.equal(tierByPattern.get('4 秒'), 'D');
  assert.equal(tierByPattern.get('百毫秒级'), 'A');
  assert.equal(tierByPattern.get('36 种语句形态'), 'A');

  const novaMatches = findProvenanceMatches(
    '预览热更新 180ms，回退十余秒降至五秒内，默认 8 秒快照与 0.65/0.35 权重。',
    'nova',
    catalog
  );
  const novaMap = new Map(novaMatches.map((m) => [m.text, m.entry.tier]));
  assert.equal(novaMap.get('180ms'), 'C');
  assert.equal(novaMap.get('十余秒降至五秒内'), 'A');
  assert.equal(novaMap.get('8 秒'), 'B');
  assert.equal(novaMap.get('0.65/0.35'), 'B');
});

test('fixture interview corpus parses 3 projects, 12 scripts, 21 cards, and 2 chapters with valid source files', () => {
  const fixtureKb = createInterviewFixture();
  try {
    const profile = createInterviewFixtureProfile();
    const projRes = parseProjectsDirectory(fixtureKb, profile);
    const knowRes = parseKnowledgeCorpus(fixtureKb, profile);

    assert.deepEqual(
      projRes.projectOverviews.map((p) => p.slug),
      ['orion', 'nova', 'atlas']
    );

    for (const ov of projRes.projectOverviews) {
      assert.ok(ov.sixtySecondPitch.length > 50, `${ov.slug} missing 60s pitch`);
      assert.ok(ov.hooks.length >= 3, `${ov.slug} hooks < 3`);
      assert.ok(ov.honestBoundaries.length >= 3, `${ov.slug} boundaries < 3`);
      assert.ok(ov.crossFaqRoutes.length >= 2, `${ov.slug} crossFaqRoutes < 2`);
    }

    assert.equal(
      projRes.scripts.some((s) => s.projectSlug === 'project'),
      false,
      'must not leak bogus "project" slug'
    );

    const scriptIds = new Set(projRes.scripts.map((s) => s.id));
    for (const expectedId of [
      'example-intro-20s',
      'orion-60s',
      'orion-2min',
      'nova-60s',
      'nova-2min',
      'atlas-60s',
      'atlas-1min-walkthrough',
      'atlas-2min',
      'orion-inventory-deep',
      'orion-dashboard-90s',
      'orion-price-deep',
      'lumen-demo',
    ]) {
      assert.ok(scriptIds.has(expectedId), `missing script ${expectedId}`);
    }
    assert.equal(projRes.scripts.length, 12);

    const orionFollowUps = projRes.cards.filter((c) => c.projectSlug === 'orion');
    const novaFollowUps = projRes.cards.filter((c) => c.projectSlug === 'nova');
    const atlasFollowUps = projRes.cards.filter((c) => c.projectSlug === 'atlas');
    assert.equal(orionFollowUps.length, 7);
    assert.equal(novaFollowUps.length, 4);
    assert.equal(atlasFollowUps.length, 2);
    assert.equal(projRes.cards.length, 13);

    const baguwenCards = knowRes.cards.filter((c) => c.category === 'baguwen');
    const fullstackCards = knowRes.cards.filter((c) => c.category === 'fullstack');
    const qbCards = knowRes.cards.filter((c) => c.category === 'question-bank');
    const xmmCards = knowRes.cards.filter((c) => c.category === 'interview');
    const haCards = knowRes.cards.filter((c) => c.category === 'hello-agents');

    assert.equal(baguwenCards.length, 1);
    assert.equal(fullstackCards.length, 3);
    assert.equal(qbCards.length, 2);
    assert.equal(xmmCards.length, 1);
    assert.equal(haCards.length, 1);
    assert.ok(
      fullstackCards.some((c) => c.mermaidBlocks.length > 0),
      'expected a fullstack mermaid diagram card'
    );
    assert.equal(knowRes.cards.length, 8);

    const allCards = [...projRes.cards, ...knowRes.cards];
    assert.equal(allCards.length, 21);
    assert.equal(knowRes.chapters.length, 2);

    const qp01 = qbCards.find((c) => c.id === 'QB:Q-EX1');
    assert.ok(qp01, 'missing QB:Q-EX1');
    assert.equal(qp01.seedStatus, 'partial');
    assert.ok(qp01.tags.includes('nova'), 'question-bank tags must use the profile project slug');
    assert.ok(qp01.historicalEvidence?.detailFeedbackMarkdown?.includes('7分钟'));

    assert.ok(
      xmmCards[0].tags.includes('示例公司 A'),
      'mianjing tags must come from knowledge.companyTags'
    );
    assert.equal(
      xmmCards.some((c) => c.sourceFile.includes('sample-excluded-bank.md')),
      false,
      'knowledge.excludeFiles must skip configured files'
    );

    assert.equal(pickDefaultScriptId(projRes.scripts), 'orion-2min');
    assert.equal(pickDefaultScriptId([]), '');
    const without2min = projRes.scripts.filter((script) => script.id !== 'orion-2min');
    assert.equal(pickDefaultScriptId(without2min), 'orion-60s');
    const without60 = without2min.filter((script) => script.id !== 'orion-60s');
    assert.equal(pickDefaultScriptId(without60), 'orion-inventory-deep');
    assert.deepEqual(getScriptAvailability('orion', ['orion-2min']), {
      has60: false,
      has2min: true,
    });
    assert.deepEqual(getScriptAvailability('orion', ['orion-60s', 'orion-2min']), {
      has60: true,
      has2min: true,
    });
    assert.deepEqual(getScriptAvailability('orion', []), { has60: false, has2min: false });

    const qf01 = qbCards.find((c) => c.id === 'QB:Q-DM1');
    assert.ok(qf01, 'missing QB:Q-DM1');
    assert.equal(qf01.seedStatus, 'gap');

    for (const item of [...projRes.scripts, ...allCards, ...knowRes.chapters]) {
      assert.ok(
        fs.existsSync(path.join(fixtureKb, item.sourceFile)),
        `missing sourceFile on disk: ${item.sourceFile}`
      );
      assert.ok(item.docId && !item.docId.endsWith('.md'), `invalid docId: ${item.docId}`);
    }
  } finally {
    removeTempKb(fixtureKb);
  }
});

test('InterviewStore isolates state in .kb/interview-state.json without touching .kb/review-state.json', () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-interview-store-'));
  const fixtureKb = createInterviewFixture();
  try {
    const store = new InterviewStore(tmpKb);
    const corpus = parseKnowledgeCorpus(fixtureKb, createInterviewFixtureProfile());
    const seeded = store.loadState(corpus.cards);

    assert.equal(seeded.cards['QB:Q-DM1']?.status, 'gap');
    assert.equal(seeded.cards['QB:Q-EX1']?.status, 'partial');
    assert.ok(fs.existsSync(path.join(tmpKb, '.kb', 'interview-state.json')));
    assert.equal(fs.existsSync(path.join(tmpKb, '.kb', 'review-state.json')), false);

    const day1 = new Date('2026-11-30T10:00:00.000Z');
    const gapSchedule = computeNextReview(undefined, 'gap', day1);
    assert.equal(gapSchedule.dueDate, '2026-12-01');

    // Same-day retry after gap should NOT inflate interval to +7 days
    const afterGap = store.updateCardProgress('TEST:1', { status: 'gap' }, day1);
    const retrySameDay = computeNextReview(afterGap.cards['TEST:1'], 'strong', day1);
    assert.equal(retrySameDay.sameDayRetry, true);
    assert.equal(retrySameDay.dueDate, '2026-12-03');

    const day2 = new Date('2026-12-01T10:00:00.000Z');
    const firstStrong = computeNextReview(undefined, 'strong', day2);
    assert.equal(firstStrong.dueDate, '2026-12-08');

    const afterFirstStrong = store.updateCardProgress('TEST:2', { status: 'strong' }, day2);
    const secondStrong = computeNextReview(
      afterFirstStrong.cards['TEST:2'],
      'strong',
      new Date('2026-12-08T10:00:00.000Z')
    );
    assert.equal(secondStrong.dueDate, '2026-12-22');

    const withRehearsal = store.recordRehearsal({
      scriptId: 'orion-2min',
      durationSeconds: 96,
      targetSeconds: 120,
      mode: 'skeleton',
      checkedHooks: ['hook-1'],
      hardSegmentIds: ['orion-seg-2'],
      logRun: true,
    });
    assert.equal(withRehearsal.scripts['orion-2min']?.runs.length, 1);
    assert.deepEqual(withRehearsal.scripts['orion-2min']?.hardSegmentIds, ['orion-seg-2']);

    store.saveSession({
      id: 'session-test-1',
      preset: 'due-weak',
      title: 'Test Drill',
      startedAt: day1.toISOString(),
      completedAt: day1.toISOString(),
      totalSeconds: 180,
      turns: [],
    });
    assert.equal(store.listSessions().length, 1);
    assert.ok(fs.existsSync(path.join(tmpKb, '.kb', 'interview-sessions', 'session-test-1.json')));
  } finally {
    removeTempKb(fixtureKb);
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('InterviewCorpusManager detects in-place edits and atomic temp+rename saves automatically', () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-interview-sync-'));
  try {
    fs.mkdirSync(path.join(tmpKb, 'self', 'projects'), { recursive: true });
    const targetFile = path.join(tmpKb, 'self', 'projects', 'index.md');
    fs.writeFileSync(
      targetFile,
      `---
title: 项目索引
domain: career
---
# 索引
## 二、角色与结果
| 项目 | 职责动作 | 量化结果 |
|---|---|---|
| Orion 订单编排 | 核心研发 | 初始版本 |

## 三、60 秒开场稿
### Orion 订单编排
> 初始第一版口述稿内容用于测试实时同步是否生效。
`,
      'utf8'
    );

    fs.writeFileSync(
      path.join(tmpKb, 'self', 'projects', '_interview-profile.json'),
      JSON.stringify({
        version: 1,
        projects: [
          {
            slug: 'orion',
            title: 'Orion 订单编排',
            strategy: 'standard',
            mainFile: 'self/projects/index.md',
            overviewFile: 'self/projects/index.md',
            aliases: ['Orion'],
            sections: {
              pitch60: '60 秒',
              pitch2min: '两分钟主线稿',
              hooks: '钩子',
              followups: '追问预案',
              boundaries: '诚实边界',
              modules: '分模块展开',
              cheatSheet: '速查卡',
            },
          },
        ],
        provenance: [],
      }),
      'utf8'
    );

    const store = new InterviewStore(tmpKb);
    const manager = new InterviewCorpusManager(tmpKb, store, ['http://localhost:3210/interview']);
    const initial = manager.getPayload();
    const initialPitch =
      initial.scripts.find((s) => s.id === 'orion-60s')?.segments[0]?.plainText ?? '';
    assert.ok(initialPitch.includes('初始第一版'));

    const unchanged = manager.syncIfChanged();
    assert.equal(unchanged.changed, false);

    // Simulate editor atomic save (write temp file + rename over index.md)
    const tmpFile = path.join(tmpKb, 'self', 'projects', '.index.md.tmp');
    fs.writeFileSync(
      tmpFile,
      `---
title: 项目索引
domain: career
---
# 索引
## 二、角色与结果
| 项目 | 职责动作 | 量化结果 |
|---|---|---|
| Orion 订单编排 | 核心研发 | 原子更新后版本 |

## 三、60 秒开场稿
### Orion 订单编排
> 这是经过原子重命名更新后的第二版口述稿。
`,
      'utf8'
    );
    fs.renameSync(tmpFile, targetFile);

    const updated = manager.getPayload();
    const updatedPitch =
      updated.scripts.find((s) => s.id === 'orion-60s')?.segments[0]?.plainText ?? '';
    assert.ok(
      updatedPitch.includes('第二版口述稿'),
      `expected updated text, got: ${updatedPitch}`
    );
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('all adapted doc-templates parse cleanly when copied into an isolated 4-layer kbRoot', () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-interview-templates-'));
  const templatesDir = path.join(APP_ROOT, 'doc-templates');
  try {
    fs.mkdirSync(path.join(tmpKb, 'self', 'projects'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'wiki', 'ai-agent'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'wiki', 'frontend-fullstack'), { recursive: true });
    fs.mkdirSync(path.join(tmpKb, 'sources', 'interviews-ext'), { recursive: true });

    fs.copyFileSync(
      path.join(templatesDir, '01-project-walkthrough.template.md'),
      path.join(tmpKb, 'self', 'projects', 'demo-project-walkthrough.md')
    );
    fs.copyFileSync(
      path.join(templatesDir, '02-project-deep-dive.template.md'),
      path.join(tmpKb, 'self', 'projects', 'demo-sandbox-deep.md')
    );
    fs.copyFileSync(
      path.join(templatesDir, '03-baguwen-chapter.template.md'),
      path.join(tmpKb, 'wiki', 'ai-agent', '10-demo-sandbox.md')
    );
    fs.writeFileSync(
      path.join(tmpKb, 'wiki', 'ai-agent', '11-draft-digesting.md'),
      `---
title: 11 未学习消化草稿
domain: ai-agent
status: digesting
tags: [draft]
---
# 11 未学习消化草稿

**Q1：这条消化中的草稿题卡不应进入面试抽测库？**

A：是的，\`digesting\` 与 \`inbox\` 状态的专题不应混入成熟抽测卡组。
`,
      'utf8'
    );
    fs.copyFileSync(
      path.join(templatesDir, '04-fullstack-topic.template.md'),
      path.join(tmpKb, 'wiki', 'frontend-fullstack', '11-demo-webgpu.md')
    );
    fs.copyFileSync(
      path.join(templatesDir, '05-mianjing-bank.template.md'),
      path.join(tmpKb, 'sources', 'interviews-ext', 'demo-2026-12.md')
    );

    const demoProfile: InterviewProfile = {
      version: 1,
      projects: [
        {
          slug: 'demo',
          title: 'Demo Project',
          strategy: 'standard',
          mainFile: 'self/projects/demo-project-walkthrough.md',
          overviewFile: 'self/projects/demo-project-walkthrough.md',
          sections: {
            pitch60: '60 秒版本',
            pitch2min: '两分钟主线稿',
            hooks: '必埋钩子',
            followups: '追问预案',
            boundaries: '诚实边界',
            modules: '分模块展开',
            cheatSheet: '速查卡',
          },
          deepDives: [
            {
              id: 'demo-sandbox-deep',
              projectSlug: 'demo',
              file: 'self/projects/demo-sandbox-deep.md',
              kind: 'timed-h2',
              headingPattern: '^\\d+\\.',
              title: 'Demo 沙箱深挖',
              targetSeconds: 180,
            },
          ],
        },
      ],
      provenance: [],
      standaloneScripts: [],
      knowledge: {
        companyTags: ['示例公司 A'],
      },
    };

    const projRes = parseProjectsDirectory(tmpKb, demoProfile);
    const demoOverview = projRes.projectOverviews.find((p) => p.slug === 'demo');
    assert.ok(demoOverview, 'expected auto-discovered demo projectOverview');
    assert.ok(demoOverview.hooks.length >= 3, 'expected demo hooks >= 3');
    assert.ok(demoOverview.honestBoundaries.length >= 2, 'expected demo boundaries >= 2');

    const scriptIds = new Set(projRes.scripts.map((s) => s.id));
    assert.ok(scriptIds.has('demo-60s'), 'expected demo-60s script');
    assert.ok(scriptIds.has('demo-2min'), 'expected demo-2min script');
    assert.ok(scriptIds.has('demo-sandbox-deep'), 'expected demo-sandbox-deep script');
    assert.ok(
      projRes.cards.some((c) => c.projectSlug === 'demo'),
      'expected project-followup cards for demo'
    );

    const knowRes = parseKnowledgeCorpus(tmpKb, demoProfile);
    assert.ok(
      knowRes.cards.some(
        (c) =>
          c.category === 'baguwen' &&
          c.sourceFile === 'wiki/ai-agent/10-demo-sandbox.md' &&
          c.docId === 'wiki/ai-agent/10-demo-sandbox'
      ),
      'expected baguwen cards from wiki/ai-agent/10-demo-sandbox.md'
    );
    assert.equal(
      knowRes.cards.some((c) => c.sourceFile === 'wiki/ai-agent/11-draft-digesting.md'),
      false,
      'digesting wiki drafts must not leak into interview cards'
    );
    assert.equal(
      knowRes.chapters.some((ch) => ch.sourceFile === 'wiki/ai-agent/11-draft-digesting.md'),
      false,
      'digesting wiki drafts must not leak into interview chapters'
    );
    assert.ok(
      knowRes.cards.some(
        (c) =>
          c.category === 'fullstack' &&
          c.sourceFile === 'wiki/frontend-fullstack/11-demo-webgpu.md' &&
          c.mermaidBlocks.length > 0
      ),
      'expected fullstack mermaid card from wiki/frontend-fullstack/11-demo-webgpu.md'
    );
    assert.ok(
      knowRes.cards.some(
        (c) =>
          c.category === 'interview' &&
          c.sourceFile === 'sources/interviews-ext/demo-2026-12.md' &&
          c.tags.includes('示例公司 A')
      ),
      'expected mianjing card with configured company tag'
    );
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('AI review and coach prompt builders enforce provenance rules and incorporate follow-up context', () => {
  const overview = {
    slug: 'nova' as const,
    title: 'Nova',
    cvName: 'Nova AI IDE',
    roleVerbs: '核心前端研发',
    cvMetricsSummary: '回退从十余秒降至五秒内',
    sixtySecondPitch: '...',
    oneLineClosing: '...',
    dTierWarnings: ['禁止宣称 180ms 为线上 P99'],
    cheatSheet: { metrics: [], tradeoffs: [], oneLineSummary: '' },
    hooks: [],
    honestBoundaries: [],
    crossFaqRoutes: [],
    sourceFiles: [],
  };

  const reviewReq = {
    question: '请介绍你在 Nova 项目里如何实现快照回退？',
    referenceAnswer: '使用默认 8 秒自动快照，支持十余秒降至五秒内回退。',
    userAnswer: '我们做了自动保存，回退很快。',
    projectOverview: overview,
    followUpHistory: [
      {
        prompt: '二层追问',
        userReply: '默认每 8 秒触发一次增量快照。',
        aiReply: '补齐了触发周期。',
      },
    ],
    followUpUserReply: '异常退出前会强制等备份同步完成。',
  };

  const reviewSys = buildReviewSystemPrompt(reviewReq);
  assert.ok(reviewSys.includes('四维评分'));
  assert.ok(reviewSys.includes('核心前端研发'));
  assert.ok(reviewSys.includes('禁止宣称 180ms 为线上 P99'));

  const reviewMsgs = buildReviewMessages(reviewReq);
  assert.equal(reviewMsgs.length, 4);
  assert.equal(reviewMsgs[0].role, 'user');
  assert.equal(reviewMsgs[1].role, 'assistant');
  assert.equal(reviewMsgs[2].role, 'user');
  assert.equal(reviewMsgs[3].role, 'user');
  assert.ok(reviewMsgs[3].content.includes('异常退出前会强制等备份同步完成'));

  const coachReq = {
    question: reviewReq.question,
    referenceAnswer: reviewReq.referenceAnswer,
    userAnswer: reviewReq.userAnswer,
    projectOverview: overview,
    aiReviewMarkdown: '### 2. 四维评分\n- 主要缺口：缺少快照触发机制与回退链路细节。',
    followUpHistory: reviewReq.followUpHistory,
  };

  const coachSys = buildCoachSystemPrompt(coachReq);
  assert.ok(coachSys.includes('零编造原则'));
  assert.ok(coachSys.includes('核心前端研发'));
  assert.ok(coachSys.includes('禁止宣称 180ms 为线上 P99'));
  assert.ok(coachSys.includes('口述升级示范稿'));
  assert.ok(coachSys.includes('关键改写对照'));
  assert.ok(coachSys.includes('30 秒口述记忆骨架'));

  const coachMsgs = buildCoachMessages(coachReq);
  assert.equal(coachMsgs.length, 1);
  assert.equal(coachMsgs[0].role, 'user');
  assert.ok(coachMsgs[0].content.includes('此前 AI 面试官的点评与指出缺口'));
  assert.ok(coachMsgs[0].content.includes('缺少快照触发机制'));
  assert.ok(coachMsgs[0].content.includes('默认每 8 秒触发一次增量快照'));
});

test('InterviewStore migrates legacy card ids from profile rules', () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-interview-migrate-'));
  try {
    fs.mkdirSync(path.join(tmpKb, '.kb'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpKb, '.kb', 'interview-state.json'),
      JSON.stringify({
        version: 1,
        updatedAt: new Date(0).toISOString(),
        cards: {
          'OLD:1': {
            cardId: 'OLD:1',
            status: 'gap',
            dueDate: '2026-12-01',
            reviewCount: 2,
            streak: 0,
          },
        },
        scripts: {},
      }),
      'utf8'
    );
    const store = new InterviewStore(tmpKb);
    const state = store.loadState([], [
      { pattern: '^OLD:(\\d+)$', replacement: 'new:$1' },
    ]);
    assert.equal(state.cards['OLD:1'], undefined);
    assert.equal(state.cards['new:1']?.status, 'gap');
    assert.equal(state.cards['new:1']?.cardId, 'new:1');
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});
