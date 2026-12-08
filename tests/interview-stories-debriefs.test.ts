import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { InterviewCorpusManager } from '../src/lib/interview/corpus';
import { parseDebriefsDirectory } from '../src/lib/interview/parsers/debriefs-parser';
import { parseStoryBank } from '../src/lib/interview/parsers/stories-parser';
import { InterviewStore } from '../src/lib/interview/store';
import { classifyStoryProvenance } from '../src/lib/interview/story-provenance';
import {
  normalizeDebriefList,
  normalizeStoryList,
} from '../src/lib/interview/view-normalizers';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

const STORY_BANK = `# STAR+R 故事库

## 场景索引

| 故事 | 适用场景 |
|---|---|
| 跨团队推进灰度发布 | 冲突处理、协作 |
| 线上任务批量失败复盘 | 故障应急 |
| 需求范围收缩的取舍 | 取舍判断 |
| 旧数据迁移的口径说明 | 数据一致性 |
| 缓存失效兜底策略 | 稳定性设计 |
| 性能优化的量化复盘 | 性能调优 |

## 故事正文

### 跨团队推进灰度发布

**S（情境）**：两个团队对发布节奏判断不一致。

**T（任务）**：两周内统一灰度窗口与回滚标准。

**A（行动）**：先拆分验证清单，再逐条对齐失败边界。

**R（结果）**：发布窗口由三周缩短到两周。

**Reflection（反思）**：先对齐失败边界，再讨论排期。

**适用追问**：
- 如果对方拒绝 **灰度** 怎么办？先对齐 \`回滚清单\`。
- 如果窗口继续压缩，如何用 [降级清单](https://example.com/checklist) 排优先级？

| 追问 | 意图 |
|---|---|
| 为什么先谈失败边界？ | 验证取舍 |

**Provenance:** source: self/projects/demo-project.md

### 线上任务批量失败复盘

**S**：凌晨批量任务连续失败。

**T**：恢复任务并定位根因。

**A**：先切只读降级，再回放失败样本。

**R**：四十分钟内恢复。

**Provenance:** user-stated 2026-11-01

### 需求范围收缩的取舍

**S**：排期收紧。

**T**：保留核心链路。

**A**：按影响面裁剪需求。

**R**：按时上线。

**Provenance:** supported-by-ground-truth

### 旧数据迁移的口径说明

**S**：历史数据字段不一致。

**T**：迁移过程可回滚。

**A**：双写并比对差异。

**R**：差异可追踪。

### 缓存失效兜底策略

**S**：缓存与主库存在短暂不一致。

**T**：避免读到过期数据。

**A**：读取时校验版本号并回源。

**R**：不一致窗口收敛。

**Provenance:** derived-unverified

### 性能优化的量化复盘

**S**：查询响应偏慢。

**T**：定位瓶颈。

**A**：拆分热点路径并缓存。

**R**：响应时间下降。

**Provenance:** user-cannot-confirm
`;

const DEBRIEF_TWO = `---
company: 示例公司 A
role: 前端工程师
round: 二面
date: 2026-11-04
outcome: pass
input_source: transcript
interviewer_role: 技术负责人
stated_priorities:
  - speaker: 技术负责人
    quote: 更看重故障定位的系统性思考
  - speaker: 面试官
    quote: 希望讲清楚方案取舍
related:
  - ../../self/projects/demo-project.md
---

# 2026-11-04 示例公司 A 二面

## 面试官表露的优先级

- 故障定位要讲清排查路径。

## 真题与逐题自评

- 真题一：讲一个降级方案。

## 新暴露的薄弱点 / 题库更新

- 需要补充缓存失效设计。

## 下一轮 / 后续行动

- 下周完成三面准备。
`;

const DEBRIEF_ONE = `---
company: 示例公司 B
date: 2026-11-01
outcome: reject
---

# 一面记录

正文内容。
`;

const DEBRIEF_THREE_NO_FRONTMATTER = `# 三面记录

## 下一轮 / 后续行动

- 等待结果。
`;

test('stories-parser parses STAR blocks, scene index and 4-tier provenance mapping', () => {
  const kb = makeTempKb('sb-stories-parse-', {
    'self/stories/story-bank.md': STORY_BANK,
  });
  try {
    const { stories, sceneIndex } = parseStoryBank(kb);

    assert.equal(stories.length, 6);
    assert.equal(sceneIndex.length, 6);

    const byTitle = new Map(stories.map((story) => [story.title, story]));
    const first = byTitle.get('跨团队推进灰度发布');
    assert.ok(first, 'missing first story');
    assert.equal(first.situational, '两个团队对发布节奏判断不一致。');
    assert.equal(first.task, '两周内统一灰度窗口与回滚标准。');
    assert.ok(first.action.includes('验证清单'));
    assert.equal(first.result, '发布窗口由三周缩短到两周。');
    assert.equal(first.reflection, '先对齐失败边界，再讨论排期。');
    assert.equal(
      first.followUpMarkdown,
      [
        '- 如果对方拒绝 **灰度** 怎么办？先对齐 `回滚清单`。',
        '- 如果窗口继续压缩，如何用 [降级清单](https://example.com/checklist) 排优先级？',
        '',
        '| 追问 | 意图 |',
        '|---|---|',
        '| 为什么先谈失败边界？ | 验证取舍 |',
      ].join('\n')
    );
    assert.ok(first.followUpMarkdown.includes('**灰度**'));
    assert.ok(first.followUpMarkdown.includes('`回滚清单`'));
    assert.ok(first.followUpMarkdown.includes('[降级清单](https://example.com/checklist)'));
    assert.ok(first.followUpMarkdown.includes('| 追问 | 意图 |'));
    assert.deepEqual(first.scenes, ['冲突处理', '协作']);
    assert.equal(first.provenanceTier, 'A');
    assert.ok(first.provenanceRaw.includes('source: self/projects/demo-project.md'));
    assert.equal(first.sourceFile, 'self/stories/story-bank.md');
    assert.equal(first.docId, 'self/stories/story-bank');

    assert.equal(byTitle.get('线上任务批量失败复盘')?.provenanceTier, 'A');
    assert.equal(byTitle.get('需求范围收缩的取舍')?.provenanceTier, 'B');
    assert.equal(byTitle.get('旧数据迁移的口径说明')?.provenanceTier, 'C');
    assert.equal(byTitle.get('旧数据迁移的口径说明')?.provenanceRaw, '');
    assert.equal(byTitle.get('缓存失效兜底策略')?.provenanceTier, 'C');
    assert.equal(byTitle.get('性能优化的量化复盘')?.provenanceTier, 'D');
  } finally {
    removeTempKb(kb);
  }
});

test('classifyStoryProvenance maps every marker to the expected tier', () => {
  assert.equal(classifyStoryProvenance('source: self/projects/demo.md'), 'A');
  assert.equal(classifyStoryProvenance('user-stated 2026-11-01'), 'A');
  assert.equal(classifyStoryProvenance('supported-by-ground-truth'), 'B');
  assert.equal(classifyStoryProvenance('derived-unverified'), 'C');
  assert.equal(classifyStoryProvenance(''), 'C');
  assert.equal(classifyStoryProvenance(undefined), 'C');
  assert.equal(classifyStoryProvenance('user-cannot-confirm'), 'D');
  // D 是硬覆盖：同时出现其他标记也不能降级
  assert.equal(
    classifyStoryProvenance('source: self/projects/demo.md; user-cannot-confirm'),
    'D'
  );
});

test('stories-parser degrades to empty results when the story bank is missing or empty', () => {
  const missingKb = makeTempKb('sb-stories-missing-', {});
  const emptyKb = makeTempKb('sb-stories-empty-', {
    'self/stories/story-bank.md': '',
  });
  try {
    assert.deepEqual(parseStoryBank(missingKb), { stories: [], sceneIndex: [] });
    assert.deepEqual(parseStoryBank(emptyKb), { stories: [], sceneIndex: [] });
  } finally {
    removeTempKb(missingKb);
    removeTempKb(emptyKb);
  }
});

test('debriefs-parser parses frontmatter, H2 sections and sorts by date desc', () => {
  const kb = makeTempKb('sb-debriefs-parse-', {
    'self/interviews/2026-11-04-demo-round-two.md': DEBRIEF_TWO,
    'self/interviews/2026-11-01-demo-round-one.md': DEBRIEF_ONE,
    'self/interviews/2026-11-09-demo-round-three.md': DEBRIEF_THREE_NO_FRONTMATTER,
  });
  try {
    const debriefs = parseDebriefsDirectory(kb);
    assert.deepEqual(
      debriefs.map((debrief) => debrief.date),
      ['2026-11-09', '2026-11-04', '2026-11-01']
    );

    const two = debriefs[1];
    assert.equal(two.company, '示例公司 A');
    assert.equal(two.role, '前端工程师');
    assert.equal(two.round, '二面');
    assert.equal(two.outcome, 'pass');
    assert.equal(two.inputSource, 'transcript');
    assert.equal(two.interviewerRole, '技术负责人');
    assert.deepEqual(two.related, ['../../self/projects/demo-project.md']);
    assert.deepEqual(two.statedPriorities, [
      { speaker: '技术负责人', quote: '更看重故障定位的系统性思考' },
      { speaker: '面试官', quote: '希望讲清楚方案取舍' },
    ]);
    assert.ok(two.sections.priorities.includes('排查路径'));
    assert.ok(two.sections.questions.includes('降级方案'));
    assert.ok(two.sections.gaps.includes('缓存失效设计'));
    assert.ok(two.sections.nextSteps.includes('三面准备'));
    assert.equal(two.bodyMarkdown.includes('## 真题与逐题自评'), true);
    assert.equal(two.sourceFile, 'self/interviews/2026-11-04-demo-round-two.md');
    assert.equal(two.docId, 'self/interviews/2026-11-04-demo-round-two');

    const one = debriefs[2];
    assert.equal(one.company, '示例公司 B');
    assert.equal(one.outcome, 'reject');
    assert.equal(one.role, '');
    assert.deepEqual(one.statedPriorities, []);
    assert.equal(one.sections.nextSteps, '');

    const three = debriefs[0];
    assert.equal(three.company, '');
    assert.equal(three.outcome, 'unknown');
    assert.equal(three.date, '2026-11-09');
    assert.ok(three.sections.nextSteps.includes('等待结果'));
  } finally {
    removeTempKb(kb);
  }
});

test('debriefs-parser returns [] when self/interviews is missing', () => {
  const kb = makeTempKb('sb-debriefs-missing-', {});
  try {
    assert.deepEqual(parseDebriefsDirectory(kb), []);
  } finally {
    removeTempKb(kb);
  }
});

test('InterviewCorpusManager watches self/stories and self/interviews for syncIfChanged', () => {
  const kb = makeTempKb('sb-interview-watch-', {
    'self/stories/story-bank.md': STORY_BANK,
    'self/interviews/2026-11-04-demo-round-two.md': DEBRIEF_TWO,
  });
  const emptyKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-interview-watch-empty-'));
  try {
    const manager = new InterviewCorpusManager(kb, new InterviewStore(kb), [
      'http://localhost:3210/interview',
    ]);
    const initial = manager.getPayload();
    assert.equal(initial.stories.length, 6);
    assert.equal(initial.storySceneIndex.length, 6);
    assert.equal(initial.debriefs.length, 1);

    const unchanged = manager.syncIfChanged();
    assert.equal(unchanged.changed, false);

    fs.appendFileSync(
      path.join(kb, 'self', 'stories', 'story-bank.md'),
      `
### 新增故事

**S**：新增情境。

**T**：新增任务。

**A**：新增行动。

**R**：新增结果。

**Provenance:** supported-by-ground-truth
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(kb, 'self', 'interviews', '2026-11-05-demo-round-two.md'),
      `---
company: 示例公司 C
date: 2026-11-05
outcome: pending
---

# 二面记录
`,
      'utf8'
    );

    const changed = manager.syncIfChanged();
    assert.equal(changed.changed, true);
    assert.ok(changed.changedFiles.includes('self/stories/story-bank.md'));
    assert.ok(changed.changedFiles.includes('self/interviews/2026-11-05-demo-round-two.md'));

    const next = manager.getPayload();
    assert.equal(next.stories.length, 7);
    assert.equal(next.debriefs.length, 2);
    assert.equal(next.debriefs[0].date, '2026-11-05');

    const emptyManager = new InterviewCorpusManager(emptyKb, new InterviewStore(emptyKb), [
      'http://localhost:3210/interview',
    ]);
    const emptyPayload = emptyManager.getPayload();
    assert.deepEqual(emptyPayload.stories, []);
    assert.deepEqual(emptyPayload.debriefs, []);
  } finally {
    removeTempKb(kb);
    fs.rmSync(emptyKb, { recursive: true, force: true });
  }
});
test('debriefs-parser rejects rolled-over dates, accepts single priorities and ignores non-string scalars', () => {
  const kb = makeTempKb('sb-debriefs-edge-', {
    'self/interviews/invalid-date.md': `---
company: 示例公司 D
date: 2026-02-30
role: false
stated_priorities:
  speaker: 面试官
  quote: 单对象也需要保留
---

# 非法日期
`,
    'self/interviews/2024-02-29-single-priority.md': `---
company: 示例公司 E
date: 2024-02-29
stated_priorities: 单字符串优先级
---

# 单字符串优先级
`,
    'self/interviews/2026-11-03-numeric-priority.md': `---
company: 示例公司 F
date: 2026-11-03
stated_priorities: 42
---

# 非数组优先级
`,
  });
  try {
    const debriefs = parseDebriefsDirectory(kb);
    const byId = new Map(debriefs.map((debrief) => [debrief.id, debrief]));

    const invalid = byId.get('invalid-date');
    assert.ok(invalid, 'missing invalid-date debrief');
    assert.equal(invalid.date, '');
    assert.equal(invalid.role, '');
    assert.deepEqual(invalid.statedPriorities, [
      { speaker: '面试官', quote: '单对象也需要保留' },
    ]);

    const leap = byId.get('2024-02-29-single-priority');
    assert.equal(leap?.date, '2024-02-29');
    assert.deepEqual(leap?.statedPriorities, [{ speaker: '', quote: '单字符串优先级' }]);

    assert.deepEqual(byId.get('2026-11-03-numeric-priority')?.statedPriorities, []);
    assert.deepEqual(
      debriefs.map((debrief) => debrief.date),
      ['2026-11-03', '2024-02-29', '']
    );
  } finally {
    removeTempKb(kb);
  }
});

test('normalizeStoryList / normalizeDebriefList defend against legacy or undefined payloads', () => {
  assert.deepEqual(normalizeStoryList(undefined), []);
  assert.deepEqual(normalizeStoryList(null), []);
  assert.deepEqual(normalizeStoryList('bad'), []);
  assert.deepEqual(normalizeDebriefList(undefined), []);
  assert.deepEqual(normalizeDebriefList({}), []);

  // 旧缓存只有 followUpPrompts、缺少 followUpMarkdown 与其他字段时不得抛错
  const [legacyStory] = normalizeStoryList([
    { id: 'story-1', title: '旧缓存故事', situational: '背景', followUpPrompts: ['旧追问'] },
  ]);
  assert.equal(legacyStory.followUpMarkdown, '');
  assert.equal(legacyStory.task, '');
  assert.deepEqual(legacyStory.scenes, []);
  assert.equal(legacyStory.provenanceTier, 'C');
  assert.equal(legacyStory.provenanceRaw, '');

  const [emptyStory] = normalizeStoryList([undefined]);
  assert.equal(emptyStory.id, 'story-1');
  assert.equal(emptyStory.title, '未命名故事');
  assert.equal(emptyStory.followUpMarkdown, '');
  assert.deepEqual(emptyStory.scenes, []);

  const [legacyDebrief] = normalizeDebriefList([{ id: 'd1', company: '示例公司 G' }]);
  assert.equal(legacyDebrief.outcome, 'unknown');
  assert.deepEqual(legacyDebrief.statedPriorities, []);
  assert.deepEqual(legacyDebrief.related, []);
  assert.equal(legacyDebrief.sections.nextSteps, '');
  assert.equal(legacyDebrief.bodyMarkdown, '');

  const [nullDebrief] = normalizeDebriefList([null]);
  assert.equal(nullDebrief.id, 'debrief-1');
  assert.equal(nullDebrief.company, '');
  assert.equal(nullDebrief.outcome, 'unknown');
});
