import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  computeWindow,
  formatMarkdown,
  main,
  parseFrontmatter,
  parseSessionFile,
  runWeeklyDigest,
  toJson,
} from '../../kb-skills/synova-interview/scripts/weekly-digest.mjs';
import { makeTempDir, writeFile } from './helpers.mjs';

const NOW = new Date(2026, 11, 8, 12, 0, 0);

const FIRST_ROUND = `---
company: 示例公司A
role: 后端工程师
round: 一面
date: 2026-12-05
outcome: pass
input_source: transcript
interviewer_role: 技术负责人
stated_priorities:
  - speaker: 技术负责人
    quote: "我们最缺的是能把线上稳定性讲清楚的人"
related:
  - ../../sources/interviews-ext/example-company-a/jd.md
---

## 面试官表露的优先级

- **技术负责人**：「我们最缺的是能把线上稳定性讲清楚的人」

## 真题与逐题自评

**Q：缓存一致性怎么设计？**

- 自评：🔴 有缺口

## 新暴露的薄弱点 / 题库更新

- 系统设计：缓存一致性
- 可观测性：只讲了日志，没讲指标

## 可沉淀或待补的新故事

- 灰度发布的分批放量

## 下一轮 / 后续行动

- [ ] 补缓存失效与降级
`;

const SECOND_ROUND = `---
company: 示例公司A
role: 后端工程师
round: 二面
date: 2026-12-03
outcome: reject
input_source: recall
stated_priorities:
  - speaker: Hiring manager
    quote: "这个岗位前半年主要补齐可观测性"
---

## 面试官表露的优先级

## 真题与逐题自评

## 新暴露的薄弱点 / 题库更新

- 系统设计：缓存一致性

## 可沉淀或待补的新故事

- 故障复盘的止损顺序

## 下一轮 / 后续行动
`;

const OLD_ROUND = `---
company: 示例公司B
role: 后端工程师
round: 一面
date: 2026-11-01
outcome: pending
input_source: transcript
---

## 新暴露的薄弱点 / 题库更新

- 数据库：索引失效
`;

const PRACTICE = `---
company: 练习
round: mock
date: 2026-12-04
outcome: pending
input_source: practice
---
`;

const NO_FRONTMATTER = `# 随手记

没有 frontmatter。
`;

const UNDATED = `---
company: 示例公司D
outcome: pending
---
`;

function makeFixtureKb() {
  const kb = makeTempDir('synova-interview-digest-');
  writeFile(path.join(kb, 'self', 'interviews', '2026-12-05-example-a-first.md'), FIRST_ROUND);
  writeFile(path.join(kb, 'self', 'interviews', '2026-12-03-example-a-second.md'), SECOND_ROUND);
  writeFile(path.join(kb, 'self', 'interviews', '2026-11-01-example-b-first.md'), OLD_ROUND);
  writeFile(path.join(kb, 'self', 'interviews', '2026-12-04-practice.md'), PRACTICE);
  writeFile(path.join(kb, 'self', 'interviews', 'no-date.md'), NO_FRONTMATTER);
  writeFile(path.join(kb, 'self', 'interviews', 'undated.md'), UNDATED);
  return kb;
}

function runMain(argv) {
  const out = [];
  const err = [];
  const code = main(argv, {
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
  });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

test('parseFrontmatter keeps dates as strings and parses priorities and lists', () => {
  const { data, hasFrontmatter } = parseFrontmatter(`---
company: 示例公司A
date: 2026-12-05
practice: false
stated_priorities:
  - speaker: 技术负责人
    quote: "最缺稳定性"
related:
  - ../../sources/a.md
  - ../../sources/b.md
---
正文
`);

  assert.equal(hasFrontmatter, true);
  assert.equal(data.company, '示例公司A');
  assert.equal(data.date, '2026-12-05');
  assert.equal(data.practice, false);
  assert.deepEqual(data.stated_priorities, [{ speaker: '技术负责人', quote: '最缺稳定性' }]);
  assert.deepEqual(data.related, ['../../sources/a.md', '../../sources/b.md']);
});

test('parseSessionFile extracts fixed H2 sections and priorities', () => {
  const parsed = parseSessionFile(FIRST_ROUND);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.session.company, '示例公司A');
  assert.equal(parsed.session.round, '一面');
  assert.equal(parsed.session.date, '2026-12-05');
  assert.equal(parsed.session.outcome, 'pass');
  assert.deepEqual(parsed.session.statedPriorities, [
    { speaker: '技术负责人', quote: '我们最缺的是能把线上稳定性讲清楚的人' },
  ]);
  assert.deepEqual(parsed.session.gaps, [
    '系统设计：缓存一致性',
    '可观测性：只讲了日志，没讲指标',
  ]);
  assert.deepEqual(parsed.session.pendingStories, ['灰度发布的分批放量']);

  const fallback = parseSessionFile(`---
company: 示例公司C
date: 2026-12-01
outcome: pending
---

## 面试官表露的优先级

- **Hiring manager**：「补齐可观测性」
`);
  assert.deepEqual(fallback.session.statedPriorities, [
    { speaker: 'Hiring manager', quote: '补齐可观测性' },
  ]);
});

test('parseSessionFile skips practice/mock sessions and files without frontmatter', () => {
  assert.deepEqual(parseSessionFile(PRACTICE), { ok: false, reason: 'practice-session' });
  assert.deepEqual(parseSessionFile(NO_FRONTMATTER), { ok: false, reason: 'no-frontmatter' });
});

test('computeWindow supports days and since with a local today', () => {
  assert.deepEqual(computeWindow({ days: 7, now: NOW }), {
    from: '2026-12-02',
    to: '2026-12-08',
    days: 7,
    since: false,
  });
  assert.deepEqual(computeWindow({ days: 14, now: NOW }), {
    from: '2026-11-25',
    to: '2026-12-08',
    days: 14,
    since: false,
  });
  assert.deepEqual(computeWindow({ since: '2026-12-01', now: NOW }), {
    from: '2026-12-01',
    to: '2026-12-08',
    days: 8,
    since: true,
  });
});

test('runWeeklyDigest aggregates outcomes, priorities, recurring gaps and stories', () => {
  const kb = makeFixtureKb();
  const result = runWeeklyDigest({ kb, now: NOW });

  assert.equal(result.missingDir, false);
  assert.equal(result.sessionCount, 2);
  assert.deepEqual(result.outcomes, { pass: 1, reject: 1, pending: 0, unknown: 0 });
  assert.deepEqual(
    result.sessions.map((session) => session.date),
    ['2026-12-03', '2026-12-05']
  );
  assert.equal(result.statedPriorities.length, 2);
  assert.equal(result.recurringGaps.length, 1);
  assert.equal(result.recurringGaps[0].gap, '系统设计：缓存一致性');
  assert.equal(result.recurringGaps[0].count, 2);
  assert.equal(result.pendingStories.length, 2);

  const skipped = new Map(result.skipped.map((entry) => [entry.file, entry.reason]));
  assert.equal(skipped.get('2026-12-04-practice.md'), 'practice-session');
  assert.equal(skipped.get('no-date.md'), 'no-frontmatter');
  assert.equal(skipped.get('undated.md'), 'invalid-date');
});

test('--since widens the window and includes the older real session', () => {
  const kb = makeFixtureKb();
  const result = runWeeklyDigest({ kb, since: '2026-11-01', now: NOW });
  assert.equal(result.sessionCount, 3);
  assert.deepEqual(result.outcomes, { pass: 1, reject: 1, pending: 1, unknown: 0 });
});

test('empty directory and empty window produce graceful summaries', () => {
  const empty = makeTempDir('synova-interview-digest-empty-');
  const emptyResult = runWeeklyDigest({ kb: empty, now: NOW });
  assert.equal(emptyResult.missingDir, true);
  assert.equal(emptyResult.sessionCount, 0);
  assert.ok(formatMarkdown(emptyResult).includes('未找到 `self/interviews/`'));

  const kb = makeFixtureKb();
  const noRecords = runWeeklyDigest({ kb, since: '2027-01-01', now: NOW });
  assert.equal(noRecords.missingDir, false);
  assert.equal(noRecords.sessionCount, 0);
  assert.ok(formatMarkdown(noRecords).includes('本窗口没有真实面试复盘记录'));
});

test('missing date falls back to the YYYY-MM-DD filename prefix', () => {
  const kb = makeTempDir('synova-interview-digest-fallback-');
  writeFile(
    path.join(kb, 'self', 'interviews', '2026-12-06-example-c-first.md'),
    `---
company: 示例公司C
round: 一面
outcome: pending
input_source: recall
---

## 新暴露的薄弱点 / 题库更新

- 网络：超时重试
`
  );
  const result = runWeeklyDigest({ kb, now: NOW });
  assert.equal(result.sessionCount, 1);
  assert.equal(result.sessions[0].date, '2026-12-06');
  assert.equal(result.gaps[0].gap, '网络：超时重试');
});

test('toJson and formatMarkdown expose the documented shape', () => {
  const kb = makeFixtureKb();
  const result = runWeeklyDigest({ kb, now: NOW });
  const json = toJson(result);

  assert.deepEqual(Object.keys(json).sort(), [
    'gaps',
    'kbRoot',
    'missingDir',
    'outcomes',
    'pendingStories',
    'recurringGaps',
    'sessionCount',
    'sessions',
    'skipped',
    'statedPriorities',
    'window',
  ]);
  assert.equal(json.sessionCount, 2);
  assert.deepEqual(json.window, { from: '2026-12-02', to: '2026-12-08', days: 7, since: false });
  assert.notEqual(json.kbRoot, kb);
  assert.equal(json.kbRoot.startsWith('/'), false);

  const sinceJson = toJson(runWeeklyDigest({ kb, since: '2026-12-01', now: NOW }));
  assert.equal(sinceJson.window.since, true);

  const markdown = formatMarkdown(result);
  assert.ok(markdown.includes('系统设计：缓存一致性（2 次'));
  assert.ok(markdown.includes('我们最缺的是能把线上稳定性讲清楚的人'));
  assert.ok(markdown.includes('故障复盘的止损顺序'));
  assert.equal(markdown.includes(kb), false);
  assert.ok(markdown.includes(path.basename(kb)));
});

test('main handles --help and invalid arguments', () => {
  const help = runMain(['--help']);
  assert.equal(help.code, 0);
  assert.ok(help.stdout.includes('用法'));

  assert.equal(runMain(['--days', '0']).code, 2);
  assert.equal(runMain(['--since', '2026-13-40']).code, 2);
  assert.equal(runMain(['--bogus']).code, 2);
});