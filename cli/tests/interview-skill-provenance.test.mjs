import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  buildResult,
  extractClaims,
  formatMarkdown,
  main,
  parseStoryBank,
  toJson,
} from '../../kb-skills/synova-interview/scripts/story-provenance-check.mjs';
import { makeTempDir, writeFile } from './helpers.mjs';

const PROFILE = `# 个人简历事实

- 主导订单服务重构，P99 延迟从 180ms 降到 100ms。
- 覆盖 30 名内部用户，灰度发布 3 轮。
- 历史上支撑过 50 个业务方。
`;

const PROJECT_A = `# 示例项目 A

为运营团队搭建灰度发布平台，支持 30 名内部用户分批放量。
`;

const STORY_BANK = `# STAR+R 故事库

## 延迟优化

**Provenance:** source: self/profile.md

把订单服务的 P99 延迟从 180ms 压到 100ms。

## 灰度发布

把灰度发布平台推广到 30 余名内部用户，覆盖 3 轮放量。

## 压测口径

**Provenance:** user-stated 2026-11-20

压测峰值达到 10k QPS，平均响应 40%。

## 历史口径

**Provenance:** user-cannot-confirm

早期系统支撑过 50 个业务方，具体数字记不清了。

## 无标记故事

我们把灰度发布平台分 5 批放量，每批观察 24 小时。

## 无标记无重合

数据库迁移窗口约 4 小时。

## 显式未确认

**Provenance:** derived-unverified

早期活动峰值达到 777 次。

## 失效来源

**Provenance:** source: self/profile-missing.md

峰值 321 次。

## 越界来源

**Provenance:** source: ../outside.md

峰值 654 次。

## 过期确认

**Provenance:** user-stated 2026-13-40

峰值 999 次。
`;

function makeFixtureKb() {
  const kb = makeTempDir('synova-interview-provenance-');
  writeFile(path.join(kb, 'self', 'profile.md'), PROFILE);
  writeFile(path.join(kb, 'self', 'projects', 'project-a.md'), PROJECT_A);
  writeFile(path.join(kb, 'self', 'stories', 'story-bank.md'), STORY_BANK);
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

test('extractClaims covers Chinese/English numbers, ranges, k and ms', () => {
  const cases = [
    ['30 余名', 30, 'person'],
    ['50 个', 50, 'item'],
    ['2~3 分钟', 2, 'min'],
    ['40%', 40, '%'],
    ['10k', 10, 'k'],
    ['100ms', 100, 'ms'],
    ['30 users', 30, 'person'],
    ['2-3 minutes', 2, 'min'],
    ['3 轮', 3, 'round'],
  ];

  for (const [text, value, unit] of cases) {
    const claims = extractClaims(text);
    assert.equal(claims.length, 1, `${text} should yield exactly one claim`);
    assert.equal(claims[0].values[0], value, text);
    assert.equal(claims[0].unit, unit, text);
  }

  const range = extractClaims('2~3 分钟')[0];
  assert.deepEqual(range.values, [2, 3]);
  assert.deepEqual(extractClaims('2026-12-01'), []);

  for (const text of ['10%~20%', '10-20%', '10% - 20%']) {
    const claims = extractClaims(text);
    assert.equal(claims.length, 1, `${text} should yield one range claim`);
    assert.deepEqual(claims[0].values, [10, 20], text);
    assert.equal(claims[0].unit, '%', text);
  }
});

test('parseStoryBank splits H2 blocks and reads the first Provenance marker', () => {
  const stories = parseStoryBank(`# 故事库

## 有标记

**Provenance:** user-stated 2026-12-01

覆盖 30 名用户。

## 无标记

覆盖 3 轮放量。
`);

  assert.equal(stories.length, 2);
  assert.equal(stories[0].title, '有标记');
  assert.equal(stories[0].provenance, 'user-stated 2026-12-01');
  assert.equal(stories[1].title, '无标记');
  assert.equal(stories[1].provenance, null);
});

test('classifies existing, supported, derived and user-cannot-confirm buckets', () => {
  const kb = makeFixtureKb();
  const result = buildResult({ kb });

  const existing = result.buckets.existing.map((entry) => entry.claim);
  for (const claim of ['180ms', '100ms', '30 余名', '3 轮', '10k', '40%']) {
    assert.ok(existing.includes(claim), `expected ${claim} in existing: ${existing.join(', ')}`);
  }

  const supported = result.buckets['supported-by-ground-truth'].map((entry) => entry.claim);
  assert.ok(supported.includes('5 批'), 'context overlap should support 5 批');
  assert.ok(supported.includes('24 小时'), 'context overlap should support 24 小时');

  const derived = result.buckets['derived-unverified'].map((entry) => entry.claim);
  for (const claim of ['4 小时', '777 次', '321 次', '654 次', '999 次']) {
    assert.ok(derived.includes(claim), `expected ${claim} in derived: ${derived.join(', ')}`);
  }

  const cannotConfirm = result.buckets['user-cannot-confirm'].map((entry) => entry.claim);
  assert.deepEqual(cannotConfirm, ['50 个']);
});

test('existing requires same-sentence or same-paragraph context, not just number+unit', () => {
  const kb = makeTempDir('synova-interview-context-');
  writeFile(
    path.join(kb, 'self', 'profile.md'),
    '# 事实\n\n- 支付网关的响应时间是 100ms，优化后为 80ms。\n'
  );
  writeFile(
    path.join(kb, 'self', 'stories', 'story-bank.md'),
    `# 故事库

## 同语境

**Provenance:** source: self/profile.md

支付网关的响应时间从 100ms 降到 80ms。

## 不同语境

物流仓库的入库任务耗时 100ms。
`
  );

  const result = buildResult({ kb });
  const existing = result.buckets.existing.map((entry) => `${entry.story}:${entry.claim}`);
  assert.ok(existing.includes('同语境:100ms'));
  assert.ok(existing.includes('同语境:80ms'));
  assert.equal(
    existing.includes('不同语境:100ms'),
    false,
    'same number+unit in an unrelated context must not be existing'
  );
});

test('user-cannot-confirm never decays into existing even when Ground Truth has the figure', () => {
  const kb = makeFixtureKb();
  // profile.md deliberately contains "50 个": the numeric heuristic alone would
  // place the story claim in `existing`. The explicit marker must win.
  const first = buildResult({ kb });
  const second = buildResult({ kb });

  assert.deepEqual(
    first.buckets['user-cannot-confirm'].map((entry) => entry.claim),
    ['50 个']
  );
  assert.equal(
    first.buckets.existing.some((entry) => entry.claim === '50 个'),
    false
  );
  assert.deepEqual(first.buckets, second.buckets);
});

test('invalid user-stated dates and missing or unsafe source paths downgrade to derived', () => {
  const kb = makeFixtureKb();
  const result = buildResult({ kb });
  const reasons = new Map(
    result.buckets['derived-unverified'].map((entry) => [entry.claim, entry.reason])
  );

  assert.match(reasons.get('999 次'), /日期非法/);
  assert.match(reasons.get('321 次'), /不存在/);
  assert.match(reasons.get('654 次'), /越界/);
  assert.match(reasons.get('777 次'), /显式 derived-unverified/);
});

test('missing story-bank or Ground Truth degrades gracefully', () => {
  const empty = makeTempDir('synova-interview-empty-');
  const emptyResult = buildResult({ kb: empty });
  assert.equal(emptyResult.stories, 0);
  assert.equal(emptyResult.claimCount, 0);
  assert.ok(emptyResult.diagnostics.some((entry) => entry.code === 'missing-story-bank'));
  assert.ok(emptyResult.diagnostics.some((entry) => entry.code === 'missing-profile'));
  assert.ok(emptyResult.diagnostics.some((entry) => entry.code === 'missing-projects'));

  const onlyStories = makeTempDir('synova-interview-no-gt-');
  writeFile(
    path.join(onlyStories, 'self', 'stories', 'story-bank.md'),
    '# 故事库\n\n## 单条\n\n峰值 42 次。\n'
  );
  const result = buildResult({ kb: onlyStories });
  assert.equal(result.claimCount, 1);
  assert.equal(result.buckets['derived-unverified'][0].claim, '42 次');
  assert.ok(result.diagnostics.some((entry) => entry.code === 'missing-profile'));
});

test('--help exits 0 and --json returns all four bucket keys', () => {
  const help = runMain(['--help']);
  assert.equal(help.code, 0);
  assert.ok(help.stdout.includes('用法'));

  const kb = makeFixtureKb();
  const json = runMain(['--kb', kb, '--json']);
  assert.equal(json.code, 0);
  const parsed = JSON.parse(json.stdout);
  assert.deepEqual(Object.keys(parsed.buckets).sort(), [
    'derived-unverified',
    'existing',
    'supported-by-ground-truth',
    'user-cannot-confirm',
  ]);
  assert.ok(parsed.claimCount > 0);
  assert.equal(parsed.storyBank, 'self/stories/story-bank.md');
});

test('--fail-on-unverified exits 1 only when derived claims exist', () => {
  const kb = makeFixtureKb();
  assert.equal(runMain(['--kb', kb, '--fail-on-unverified']).code, 1);

  const clean = makeTempDir('synova-interview-clean-');
  writeFile(path.join(clean, 'self', 'profile.md'), '# 事实\n\n- 覆盖 30 名用户。\n');
  writeFile(
    path.join(clean, 'self', 'stories', 'story-bank.md'),
    '# 故事库\n\n## 一条\n\n**Provenance:** user-stated 2026-12-01\n\n覆盖 30 名用户。\n'
  );
  assert.equal(runMain(['--kb', clean, '--fail-on-unverified']).code, 0);
});

test('unknown arguments exit 2', () => {
  assert.equal(runMain(['--bogus']).code, 2);
});

test('reports and JSON do not print the absolute KB path', () => {
  const kb = makeFixtureKb();
  const result = buildResult({ kb });

  const markdown = formatMarkdown(result);
  assert.equal(markdown.includes(kb), false);
  assert.ok(markdown.includes(path.basename(kb)));

  const json = toJson(result);
  assert.notEqual(json.kbRoot, kb);
  assert.equal(json.kbRoot.startsWith('/'), false);
  assert.equal(json.storyBank, 'self/stories/story-bank.md');
});