import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVerdictProtocolInstruction,
  parseAssistantMessage,
  resolveVerdictBubbleState,
  SYNOVA_VERDICT_MARKER,
  type SynovaVerdict,
} from '../src/lib/kb/ai-verdict';
import type { MatchedWeakSpot } from '../src/lib/kb/weak-spots';
import {
  buildRecallSystemPrompt,
  collectFocusSpotContext,
} from '../src/lib/kb/ai-provider';
import { parseMarkdownDoc } from '../src/lib/kb/parser';

const FOCUS_DOC = `---
title: 弱点聚焦示例
domain: demo
---

# 弱点聚焦示例

## 架构

主流程说明 **核心锚点**。

### 子节

子节补充 **边界条件**。

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

## 其他

普通内容。
`;

test('parseAssistantMessage strips a complete verdict tag and validates it', () => {
  const raw = [
    '你讲清了主流程，但还没有说明失败重试的边界。',
    `${SYNOVA_VERDICT_MARKER}:{"verdict":"pass","weakSpotKey":"h2:架构","reason":"覆盖核心机制","missingPoints":[]}-->`,
  ].join('\n');

  const parsed = parseAssistantMessage(raw);
  assert.equal(parsed.text, '你讲清了主流程，但还没有说明失败重试的边界。');
  assert.deepEqual(parsed.verdict, {
    verdict: 'pass',
    weakSpotKey: 'h2:架构',
    reason: '覆盖核心机制',
    missingPoints: [],
  });
});

test('parseAssistantMessage keeps text around the tag and lets the last valid verdict win', () => {
  const raw = [
    '第一段。',
    `${SYNOVA_VERDICT_MARKER}:{"verdict":"fail","weakSpotKey":"h2:架构","reason":"缺边界","missingPoints":["重试"]}-->`,
    '第二段。',
    `${SYNOVA_VERDICT_MARKER}:{"verdict":"partial","weakSpotKey":"h2:架构","reason":"接近","missingPoints":["超时"]}-->`,
  ].join('\n');

  const parsed = parseAssistantMessage(raw);
  assert.equal(parsed.text, '第一段。\n\n第二段。');
  assert.equal(parsed.verdict?.verdict, 'partial');
  assert.deepEqual(parsed.verdict?.missingPoints, ['超时']);
});

test('parseAssistantMessage degrades malformed or schema-invalid JSON to verdict null while hiding the tag', () => {
  const malformed = parseAssistantMessage(
    `正文。\n${SYNOVA_VERDICT_MARKER}:{"verdict":"pass"-->`
  );
  assert.equal(malformed.text, '正文。');
  assert.equal(malformed.verdict, null);

  const invalid = parseAssistantMessage(
    `正文。\n${SYNOVA_VERDICT_MARKER}:{"verdict":"maybe","weakSpotKey":"h2:x","reason":"","missingPoints":[]}-->`
  );
  assert.equal(invalid.text, '正文。');
  assert.equal(invalid.verdict, null);

  const missingKey = parseAssistantMessage(
    `正文。\n${SYNOVA_VERDICT_MARKER}:{"verdict":"pass","reason":"","missingPoints":[]}-->`
  );
  assert.equal(missingKey.verdict, null);
});

test('parseAssistantMessage hides streaming partial marker tails without eating normal text', () => {
  assert.equal(
    parseAssistantMessage(`正在分析${SYNOVA_VERDICT_MARKER.slice(0, 9)}`).text,
    '正在分析'
  );
  assert.equal(
    parseAssistantMessage(
      `正在分析\n${SYNOVA_VERDICT_MARKER}:{"verdict":"pa`
    ).text,
    '正在分析'
  );
  assert.equal(parseAssistantMessage('小于号 < 不是协议').text, '小于号 < 不是协议');
});

test('buildVerdictProtocolInstruction names the focused keys and requires an unfenced final line', () => {
  const instruction = buildVerdictProtocolInstruction(['h2:架构', 'mermaid:架构:0']);
  assert.ok(instruction.includes('h2:架构'));
  assert.ok(instruction.includes('mermaid:架构:0'));
  assert.ok(instruction.includes(SYNOVA_VERDICT_MARKER));
  assert.ok(instruction.includes('不能放进代码块'));
});

test('collectFocusSpotContext resolves H2 groups with child H3 bodies and Mermaid source', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/focus.md',
    '/tmp/kb',
    FOCUS_DOC,
    1733000000000
  );
  const spots = collectFocusSpotContext(doc, ['h2:架构', 'mermaid:架构:0', 'h2:架构']);

  assert.equal(spots.length, 2);
  assert.equal(spots[0].kind, 'h2');
  assert.equal(spots[0].title, '架构');
  assert.match(spots[0].body, /主流程说明/);
  assert.match(spots[0].body, /### 子节/);
  assert.match(spots[0].body, /边界条件/);
  assert.equal(spots[1].kind, 'mermaid');
  assert.match(spots[1].body, /```mermaid/);
  assert.match(spots[1].body, /flowchart LR/);
});

test('buildRecallSystemPrompt injects focus context and verdict protocol only in focus mode', () => {
  const doc = parseMarkdownDoc(
    '/tmp/kb/wiki/demo/focus.md',
    '/tmp/kb',
    FOCUS_DOC,
    1733000000000
  );

  const plain = buildRecallSystemPrompt('feynman', doc, []);
  assert.equal(plain.includes('【当前聚焦卡壳点'), false);
  assert.equal(plain.includes(SYNOVA_VERDICT_MARKER), false);

  const focused = buildRecallSystemPrompt('feynman', doc, [], {
    focusWeakSpotKeys: ['h2:架构', 'mermaid:架构:0'],
  });
  assert.ok(focused.includes('【当前聚焦卡壳点'));
  assert.ok(focused.includes('《架构》'));
  assert.ok(focused.includes('子节'));
  assert.ok(focused.includes('flowchart LR'));
  assert.ok(focused.includes(`${SYNOVA_VERDICT_MARKER}:`));
  assert.ok(focused.includes('h2:架构'));

  const interviewer = buildRecallSystemPrompt('interviewer', doc, [], {
    focusWeakSpotKeys: ['h2:架构'],
  });
  assert.ok(interviewer.includes(SYNOVA_VERDICT_MARKER));

  const quiz = buildRecallSystemPrompt('quiz', doc, [], {
    focusWeakSpotKeys: ['h2:架构'],
  });
  assert.ok(quiz.includes('weakSpotKey'));
  assert.ok(quiz.includes('weakSpotTitle'));
  assert.equal(quiz.includes(SYNOVA_VERDICT_MARKER), false);
});

// 改名回退后的对账结果：存储 key 与当前结构 key 不同。
const DRIFTED_MATCH: MatchedWeakSpot = {
  key: 'h2:旧架构',
  currentKey: 'h2:架构',
  kind: 'h2',
  anchorId: '架构',
  title: '架构',
  titleSnapshot: '旧架构',
  stuckCount: 1,
  markedAt: '2026-12-01T00:00:00.000Z',
};

function verdictOf(overrides: Partial<SynovaVerdict>): SynovaVerdict {
  return {
    verdict: 'pass',
    weakSpotKey: 'h2:架构',
    reason: '覆盖核心机制',
    missingPoints: [],
    ...overrides,
  };
}

const BUBBLE_BASE = {
  verdict: verdictOf({}),
  match: DRIFTED_MATCH,
  focusKeys: ['h2:架构'],
  confirmedKeys: new Set<string>(),
  isStreaming: false,
};

test('resolveVerdictBubbleState allows confirmation only when all five conditions hold', () => {
  assert.deepEqual(resolveVerdictBubbleState(BUBBLE_BASE), {
    canConfirm: true,
    showMissing: false,
  });

  // 聚焦归属同时接受当前结构 key 与判定携带的存储 key。
  assert.equal(
    resolveVerdictBubbleState({
      ...BUBBLE_BASE,
      verdict: verdictOf({ weakSpotKey: 'h2:旧架构' }),
      focusKeys: ['h2:旧架构'],
    }).canConfirm,
    true
  );
  assert.equal(
    resolveVerdictBubbleState({
      ...BUBBLE_BASE,
      verdict: verdictOf({ weakSpotKey: 'h2:旧架构' }),
      focusKeys: ['h2:架构'],
    }).canConfirm,
    true
  );
});

test('resolveVerdictBubbleState rejects confirmation when any single condition fails', () => {
  // 无判定 / 非 pass 判定
  assert.equal(
    resolveVerdictBubbleState({ ...BUBBLE_BASE, verdict: null }).canConfirm,
    false
  );
  assert.equal(
    resolveVerdictBubbleState({
      ...BUBBLE_BASE,
      verdict: verdictOf({ verdict: 'partial' }),
    }).canConfirm,
    false
  );
  // 判定 key 未对账到活跃弱点
  assert.equal(
    resolveVerdictBubbleState({ ...BUBBLE_BASE, match: null }).canConfirm,
    false
  );
  // 判定 key 不在当前聚焦集合
  assert.equal(
    resolveVerdictBubbleState({ ...BUBBLE_BASE, focusKeys: [] }).canConfirm,
    false
  );
  assert.equal(
    resolveVerdictBubbleState({
      ...BUBBLE_BASE,
      focusKeys: ['h2:其他'],
    }).canConfirm,
    false
  );
  // 已确认过同一判定 key
  assert.equal(
    resolveVerdictBubbleState({
      ...BUBBLE_BASE,
      confirmedKeys: new Set(['h2:架构']),
    }).canConfirm,
    false
  );
  // 流式期间禁止确认
  assert.equal(
    resolveVerdictBubbleState({ ...BUBBLE_BASE, isStreaming: true }).canConfirm,
    false
  );
});

test('resolveVerdictBubbleState shows missing points only for non-pass verdicts outside streaming', () => {
  assert.equal(
    resolveVerdictBubbleState({
      ...BUBBLE_BASE,
      verdict: verdictOf({ verdict: 'partial', missingPoints: ['超时边界'] }),
    }).showMissing,
    true
  );
  assert.equal(
    resolveVerdictBubbleState({
      ...BUBBLE_BASE,
      verdict: verdictOf({ verdict: 'fail' }),
    }).showMissing,
    true
  );
  assert.equal(resolveVerdictBubbleState(BUBBLE_BASE).showMissing, false);
  assert.equal(
    resolveVerdictBubbleState({ ...BUBBLE_BASE, verdict: null }).showMissing,
    false
  );
  assert.equal(
    resolveVerdictBubbleState({
      ...BUBBLE_BASE,
      verdict: verdictOf({ verdict: 'fail' }),
      isStreaming: true,
    }).showMissing,
    false
  );
});