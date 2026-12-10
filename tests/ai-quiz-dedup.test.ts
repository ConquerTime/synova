import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { KbIndexManager } from '../src/lib/kb/index-manager';
import { buildRecallSystemPrompt } from '../src/lib/kb/ai-provider';
import {
  buildQuizGenerateLabel,
  collectQuizDedupMemory,
  QUIZ_DEDUP_LIMIT,
  type AiQuizQuestionRecord,
  type AiQuizSessionRecord,
} from '../src/lib/kb/ai-session-state';
import { AiSessionStore } from '../src/lib/kb/ai-session-store';
import {
  createAiSessionItemHandlers,
  createAiSessionsCollectionHandlers,
} from '../src/lib/kb/ai-session-http';
import { createAiQuizPostHandler } from '../src/lib/kb/ai-quiz-http';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

function makeQuizQuestions(tag: string): AiQuizQuestionRecord[] {
  return [
    {
      id: `${tag}-q1`,
      type: 'concept',
      question: `[${tag}] 概念题：幂等键如何保证唯一？`,
      hint: `SECRET_HINT_${tag}_1`,
      keyPoints: [`SECRET_KP_${tag}_1`],
    },
    {
      id: `${tag}-q2`,
      type: 'tradeoff',
      question: `[${tag}] 取舍题：退避抖动与重试预算怎么平衡？`,
      hint: `SECRET_HINT_${tag}_2`,
      keyPoints: [`SECRET_KP_${tag}_2`],
    },
    {
      id: `${tag}-q3`,
      type: 'scenario',
      question: `[${tag}] 场景题：超时后下游已提交怎么处理？`,
      hint: `SECRET_HINT_${tag}_3`,
      keyPoints: [`SECRET_KP_${tag}_3`],
    },
  ];
}

test('collectQuizDedupMemory orders newest first, caps at 30, and omits hint/keyPoints', () => {
  const sessions: AiQuizSessionRecord[] = [];
  for (let i = 1; i <= 12; i += 1) {
    const ts = new Date(Date.UTC(2026, 11, 1, 0, i, 0)).toISOString();
    sessions.push({
      version: 1,
      id: `ai-quiz-set-${String(i).padStart(2, '0')}`,
      docId: 'wiki/topic/idempotency',
      mode: 'quiz',
      title: `Set ${i}`,
      createdAt: ts,
      updatedAt: ts,
      questions: makeQuizQuestions(`S${i}`),
    });
  }

  // Pass intentionally unsorted order to verify newest-first sorting
  const shuffled = [...sessions.slice(5), ...sessions.slice(0, 5)];
  const memory = collectQuizDedupMemory(shuffled);

  assert.equal(memory.length, QUIZ_DEDUP_LIMIT);
  assert.equal(memory.length, 30);
  // Newest set S12 appears first; oldest sets S1 and S2 (6 questions) are excluded
  assert.match(memory[0].question, /^\[S12\]/);
  assert.match(memory[29].question, /^\[S3\]/);
  assert.equal(
    memory.some((item) => item.question.includes('[S1]') || item.question.includes('[S2]')),
    false
  );
  // Strictly type + question only
  for (const item of memory) {
    assert.deepEqual(Object.keys(item).sort(), ['question', 'type']);
  }
});

test('buildQuizGenerateLabel covers first-time, dedup, focus, and loading states', () => {
  assert.equal(
    buildQuizGenerateLabel({ loading: false, focusMode: false, dedupCount: 0 }),
    '围绕当前知识生成 3 题'
  );
  assert.equal(
    buildQuizGenerateLabel({ loading: false, focusMode: true, dedupCount: 0 }),
    '围绕卡壳点生成 3 题'
  );
  assert.equal(
    buildQuizGenerateLabel({ loading: false, focusMode: false, dedupCount: 6 }),
    '生成新 3 题（避开已有 6 题）'
  );
  assert.equal(
    buildQuizGenerateLabel({ loading: false, focusMode: true, dedupCount: 30 }),
    '围绕卡壳点生成新 3 题（避开已有 30 题）'
  );
  assert.match(
    buildQuizGenerateLabel({ loading: true, focusMode: false, dedupCount: 6 }),
    /已带 6 道历史题干与题型避重/
  );
});

test('POST /api/ai/quiz injects active dedup memory (<=30, no hints/keyPoints), persists atomically, excludes deleted sets, and skips save on error', async () => {
  const kbRoot = makeTempKb('sb-ai-quiz-', {
    'wiki/topic/idempotency.md':
      '# 分布式幂等与重试\n\n## 幂等键状态机\n\n使用唯一索引和状态流转。\n',
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });
  const capturedSystems: string[] = [];
  let genCount = 0;
  let shouldFail = false;

  const quizPost = createAiQuizPostHandler({
    getIndexManager: () => manager,
    resolveLanguageModel: () => ({
      model: {} as any,
      provider: 'openai-compatible',
      modelId: 'mock-model',
    }),
    generateQuiz: async ({ system }) => {
      capturedSystems.push(system);
      if (shouldFail) {
        throw new Error('simulated model timeout');
      }
      genCount += 1;
      return makeQuizQuestions(`GEN${genCount}`);
    },
  });

  const sessionsApi = createAiSessionsCollectionHandlers({
    getIndexManager: () => manager,
  });
  const sessionItemApi = createAiSessionItemHandlers({
    getIndexManager: () => manager,
  });

  const makeQuizReq = (focusWeakSpotKeys?: string[]) =>
    new Request('http://localhost:3210/api/ai/quiz', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'localhost:3210',
        origin: 'http://localhost:3210',
      },
      body: JSON.stringify({
        docId: 'wiki/topic/idempotency',
        ...(focusWeakSpotKeys ? { focusWeakSpotKeys } : {}),
      }),
    });

  try {
    // 1. First generation -> 0 dedup memory, persists set 1
    const res1 = await quizPost(makeQuizReq(['h2:幂等键状态机']));
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as any;
    assert.equal(body1.ok, true);
    assert.equal(body1.dedupCount, 0);
    assert.equal(body1.questions.length, 3);
    assert.equal(body1.session.mode, 'quiz');
    assert.deepEqual(body1.session.focusWeakSpotKeys, ['h2:幂等键状态机']);
    assert.equal(capturedSystems[0].includes('历史已出题目'), false);

    // 3-way defaultMode should now resolve to 'quiz'
    const getAfter1 = (await (
      await sessionsApi.GET(
        new Request('http://localhost:3210/api/ai/sessions?docId=wiki/topic/idempotency')
      )
    ).json()) as any;
    assert.equal(getAfter1.defaultMode, 'quiz');
    assert.equal(getAfter1.quizDedupCount, 3);
    assert.equal(getAfter1.sessions.quiz.length, 1);

    // 2. Second generation -> injects set 1's 3 (type + question) WITHOUT hint/keyPoints
    await new Promise((r) => setTimeout(r, 10));
    const res2 = await quizPost(makeQuizReq());
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as any;
    assert.equal(body2.dedupCount, 3);
    assert.ok(capturedSystems[1].includes('[GEN1] 概念题'));
    assert.ok(capturedSystems[1].includes('[GEN1] 取舍题'));
    assert.ok(capturedSystems[1].includes('[GEN1] 场景题'));
    assert.equal(capturedSystems[1].includes('SECRET_HINT_GEN1'), false);
    assert.equal(capturedSystems[1].includes('SECRET_KP_GEN1'), false);

    // 3. Delete set 1 -> third generation must NOT see GEN1 in dedup prompt, only GEN2
    const delRes = await sessionItemApi.DELETE(
      new Request(`http://localhost:3210/api/ai/sessions/${body1.session.id}`, {
        method: 'DELETE',
        headers: {
          host: 'localhost:3210',
          origin: 'http://localhost:3210',
        },
      }),
      { params: Promise.resolve({ id: body1.session.id }) }
    );
    assert.equal(delRes.status, 200);

    await new Promise((r) => setTimeout(r, 10));
    const res3 = await quizPost(makeQuizReq());
    assert.equal(res3.status, 200);
    const body3 = (await res3.json()) as any;
    assert.equal(body3.dedupCount, 3);
    assert.equal(capturedSystems[2].includes('[GEN1]'), false);
    assert.ok(capturedSystems[2].includes('[GEN2] 概念题'));

    // 4. Failure must NOT persist empty/partial quiz session
    const sessionsDir = path.join(kbRoot, '.kb', 'ai-sessions');
    const filesBeforeFail = fs.readdirSync(sessionsDir).sort();
    shouldFail = true;
    const failRes = await quizPost(makeQuizReq());
    assert.equal(failRes.status, 502);
    const filesAfterFail = fs.readdirSync(sessionsDir).sort();
    assert.deepEqual(filesAfterFail, filesBeforeFail);

    // 5. Cap at 30 questions when 12 sets exist on disk
    shouldFail = false;
    const store = new AiSessionStore(kbRoot);
    for (let i = 1; i <= 10; i += 1) {
      store.saveQuizSession({
        docId: 'wiki/topic/idempotency',
        questions: makeQuizQuestions(`BULK${i}`),
        now: new Date(Date.UTC(2026, 11, 20, 0, i, 0)),
      });
    }
    const resCapped = await quizPost(makeQuizReq());
    assert.equal(resCapped.status, 200);
    const bodyCapped = (await resCapped.json()) as any;
    assert.equal(bodyCapped.dedupCount, 30);
    const lastSystem = capturedSystems[capturedSystems.length - 1];
    assert.ok(lastSystem.includes('[BULK10]'));
    assert.equal(lastSystem.includes('[GEN2]'), false);

    // Also verify buildRecallSystemPrompt directly excludes hints/keyPoints
    const doc = manager.getDocContext('wiki/topic/idempotency')!.doc;
    const promptStr = buildRecallSystemPrompt('quiz', doc, [], {
      previousQuizQuestions: [{ type: 'concept', question: '已出过的题干 X' }],
    });
    assert.ok(promptStr.includes('已出过的题干 X'));
    assert.ok(promptStr.includes('历史已出题目'));
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});

test('POST /api/ai/quiz deduplicates repeated or empty question ids from model output', async () => {
  const kbRoot = makeTempKb('sb-ai-quiz-ids-', {
    'wiki/topic/idempotency.md': '# 分布式幂等\n\n## 幂等键\n\n正文。\n',
  });
  const manager = new KbIndexManager(kbRoot, { watchEnabled: false });

  const quizPost = createAiQuizPostHandler({
    getIndexManager: () => manager,
    resolveLanguageModel: () => ({
      model: {} as any,
      provider: 'openai-compatible',
      modelId: 'mock-model',
    }),
    generateQuiz: async () => [
      { id: 'q1', type: 'concept', question: '题一', hint: 'h1', keyPoints: ['k1'] },
      { id: 'q1', type: 'tradeoff', question: '题二', hint: 'h2', keyPoints: ['k2'] },
      { id: '   ', type: 'scenario', question: '题三', hint: 'h3', keyPoints: ['k3'] },
      { id: 'q-3', type: 'concept', question: '题四', hint: 'h4', keyPoints: ['k4'] },
    ],
  });

  try {
    const res = await quizPost(
      new Request('http://localhost:3210/api/ai/quiz', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          host: 'localhost:3210',
          origin: 'http://localhost:3210',
        },
        body: JSON.stringify({ docId: 'wiki/topic/idempotency' }),
      })
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    const ids = (body.questions as Array<{ id: string }>).map((q) => q.id);
    assert.equal(new Set(ids).size, ids.length, `expected strictly unique ids, got ${ids.join(', ')}`);
    assert.deepEqual(ids, ['q1', 'q1-2', 'q-3', 'q-3-2']);
    assert.deepEqual(
      (body.session.questions as Array<{ id: string }>).map((q) => q.id),
      ids
    );
  } finally {
    manager.close();
    removeTempKb(kbRoot);
  }
});
