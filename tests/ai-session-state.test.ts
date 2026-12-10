import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareSessionsDesc,
  consumeActiveStreamMeta,
  deriveChatSessionTitle,
  isSafeAiSessionId,
  normalizeAiSessionRecord,
  normalizeFocusKeys,
  resolveActiveSessionAfterDelete,
  resolveDefaultRecallTab,
  resolveStreamFinishContext,
  shouldPersistChatTurn,
  type ActiveStreamMetaMap,
  type AiChatSessionRecord,
  type AiQuizSessionRecord,
} from '../src/lib/kb/ai-session-state';

function makeChatSession(
  overrides: Partial<AiChatSessionRecord> = {}
): AiChatSessionRecord {
  return {
    version: 1,
    id: 'ai-feynman-1',
    docId: 'wiki/topic/note',
    mode: 'feynman',
    title: '核心原理复述',
    createdAt: '2026-12-10T01:00:00.000Z',
    updatedAt: '2026-12-10T01:05:00.000Z',
    messages: [
      { id: 'u1', role: 'user', text: '帮我复述一下核心原理' },
      { id: 'a1', role: 'assistant', text: '好的，请先用自己的话讲一遍。' },
    ],
    ...overrides,
  };
}

function makeQuizSession(
  overrides: Partial<AiQuizSessionRecord> = {}
): AiQuizSessionRecord {
  return {
    version: 1,
    id: 'ai-quiz-1',
    docId: 'wiki/topic/note',
    mode: 'quiz',
    title: '为什么需要唯一索引？',
    createdAt: '2026-12-10T01:10:00.000Z',
    updatedAt: '2026-12-10T01:10:00.000Z',
    questions: [
      {
        id: 'q1',
        type: 'concept',
        question: '为什么需要唯一索引？',
        hint: '从并发写入的原子性思考。',
        keyPoints: ['数据库唯一约束在事务提交时兜底'],
      },
    ],
    ...overrides,
  };
}

test('isSafeAiSessionId accepts safe identifiers and rejects traversal or invalid characters', () => {
  assert.equal(isSafeAiSessionId('ai-feynman-abc_123'), true);
  assert.equal(isSafeAiSessionId('1'), true);
  assert.equal(isSafeAiSessionId('a'.repeat(96)), true);

  for (const bad of [
    '',
    ' ',
    '-leading-dash',
    '_leading-underscore',
    '.hidden',
    '..',
    '../secret',
    'nested/id',
    'win\\id',
    'id.json',
    'id%2Fslash',
    'id\0null',
    'a'.repeat(97),
  ]) {
    assert.equal(isSafeAiSessionId(bad), false, `expected invalid id: ${bad}`);
  }
});

test('normalizeAiSessionRecord tolerates legacy and partial fixtures while rejecting broken shapes', () => {
  const legacyChat = normalizeAiSessionRecord(
    {
      docId: 'wiki/topic/note',
      mode: 'interviewer',
      updatedAt: '2026-12-09T12:00:00.000Z',
      messages: [
        { role: 'user', parts: [{ type: 'text', text: '**重试风暴** 怎么治理？' }] },
        { role: 'assistant', content: '先看退避抖动与并发上限。', partial: true },
      ],
    },
    'legacy-int-01'
  );

  assert.ok(legacyChat && legacyChat.mode === 'interviewer');
  assert.equal(legacyChat.version, 1);
  assert.equal(legacyChat.id, 'legacy-int-01');
  assert.equal(legacyChat.createdAt, '2026-12-09T12:00:00.000Z');
  assert.equal(legacyChat.updatedAt, '2026-12-09T12:00:00.000Z');
  assert.equal(legacyChat.title, '重试风暴 怎么治理？');
  assert.equal(legacyChat.messages.length, 2);
  assert.equal(legacyChat.messages[0].id, 'msg-1');
  assert.equal(legacyChat.messages[0].text, '**重试风暴** 怎么治理？');
  assert.equal(legacyChat.messages[1].partial, true);
  assert.equal(legacyChat.focusWeakSpotKeys, undefined);

  const legacyQuiz = normalizeAiSessionRecord(
    {
      id: 'legacy-quiz-01',
      docId: 'wiki/topic/note',
      mode: 'quiz',
      createdAt: '2026-12-09T10:00:00.000Z',
      questions: [
        {
          question: '什么是 **幂等键**？',
        },
      ],
    },
    'fallback-ignored'
  );

  assert.ok(legacyQuiz && legacyQuiz.mode === 'quiz');
  assert.equal(legacyQuiz.version, 1);
  assert.equal(legacyQuiz.id, 'legacy-quiz-01');
  assert.equal(legacyQuiz.updatedAt, '2026-12-09T10:00:00.000Z');
  assert.equal(legacyQuiz.title, '什么是 幂等键？');
  assert.equal(legacyQuiz.questions[0].id, 'q-1');
  assert.equal(legacyQuiz.questions[0].type, 'concept');
  assert.equal(legacyQuiz.questions[0].hint, '');
  assert.deepEqual(legacyQuiz.questions[0].keyPoints, []);

  // Reject broken shapes
  assert.equal(normalizeAiSessionRecord(null, 'x'), null);
  assert.equal(normalizeAiSessionRecord({ docId: '', mode: 'feynman', messages: [] }, 'x'), null);
  assert.equal(
    normalizeAiSessionRecord({ id: '../evil', docId: 'wiki/a', mode: 'feynman', messages: [{ role: 'user', text: 'hi' }] }),
    null
  );
  assert.equal(
    normalizeAiSessionRecord({ id: 'ok', docId: 'wiki/a', mode: 'unknown', messages: [{ role: 'user', text: 'hi' }] }),
    null
  );
  assert.equal(
    normalizeAiSessionRecord({ id: 'ok', docId: 'wiki/a', mode: 'quiz', questions: [] }),
    null
  );
});

test('resolveDefaultRecallTab picks the newest updated mode across all 3 modes and defaults to feynman', () => {
  assert.equal(
    resolveDefaultRecallTab({ feynman: [], quiz: [], interviewer: [] }),
    'feynman'
  );

  const fey = makeChatSession({ updatedAt: '2026-12-10T01:00:00.000Z' });
  const intr = makeChatSession({
    id: 'ai-int-1',
    mode: 'interviewer',
    updatedAt: '2026-12-10T02:00:00.000Z',
  });
  const quiz = makeQuizSession({ updatedAt: '2026-12-10T03:00:00.000Z' });

  assert.equal(
    resolveDefaultRecallTab({ feynman: [fey], quiz: [], interviewer: [intr] }),
    'interviewer'
  );
  assert.equal(
    resolveDefaultRecallTab({ feynman: [fey], quiz: [quiz], interviewer: [intr] }),
    'quiz'
  );
});

test('compareSessionsDesc sorts newest updatedAt first with createdAt and id tie-breakers', () => {
  const list = [
    makeChatSession({ id: 'a', createdAt: '2026-12-10T01:00:00.000Z', updatedAt: '2026-12-10T02:00:00.000Z' }),
    makeChatSession({ id: 'b', createdAt: '2026-12-10T01:30:00.000Z', updatedAt: '2026-12-10T02:00:00.000Z' }),
    makeChatSession({ id: 'c', createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T03:00:00.000Z' }),
  ];
  list.sort(compareSessionsDesc);
  assert.deepEqual(
    list.map((s) => s.id),
    ['c', 'b', 'a']
  );
});

test('resolveActiveSessionAfterDelete falls back to next newest or null when deleting active session', () => {
  const sessions = [
    makeChatSession({ id: 's-new' }),
    makeChatSession({ id: 's-old' }),
  ];

  // Deleting non-active leaves active untouched
  assert.equal(resolveActiveSessionAfterDelete(sessions, 's-new', 's-old'), 's-new');
  // Deleting while in draft (null) stays in draft
  assert.equal(resolveActiveSessionAfterDelete(sessions, null, 's-old'), null);
  // Deleting active falls back to next newest
  assert.equal(resolveActiveSessionAfterDelete(sessions, 's-new', 's-new'), 's-old');
  // Deleting the only active session falls back to null
  assert.equal(
    resolveActiveSessionAfterDelete([makeChatSession({ id: 'only' })], 'only', 'only'),
    null
  );
});

test('shouldPersistChatTurn enforces completed or partial visible assistant output', () => {
  assert.equal(shouldPersistChatTurn([]), false);
  assert.equal(
    shouldPersistChatTurn([{ id: 'u1', role: 'user', text: '只有用户输入' }]),
    false
  );
  assert.equal(
    shouldPersistChatTurn([
      { id: 'u1', role: 'user', text: '你好' },
      { id: 'a1', role: 'assistant', text: '   \n  ' },
    ]),
    false
  );
  // Hidden verdict tag alone is not visible output
  assert.equal(
    shouldPersistChatTurn([
      { id: 'u1', role: 'user', text: '你好' },
      {
        id: 'a1',
        role: 'assistant',
        text: '<!--SYNOVA_VERDICT:{"verdict":"pass","weakSpotKey":"h2:a","reason":"ok","missingPoints":[]}-->',
      },
    ]),
    false
  );
  // Completed turn with visible text + hidden verdict passes
  assert.equal(
    shouldPersistChatTurn([
      { id: 'u1', role: 'user', text: '我的回答' },
      {
        id: 'a1',
        role: 'assistant',
        text: '讲得很清楚。\n<!--SYNOVA_VERDICT:{"verdict":"pass","weakSpotKey":"h2:a","reason":"ok","missingPoints":[]}-->',
      },
    ]),
    true
  );
  // Stopped mid-stream with partial visible text passes
  assert.equal(
    shouldPersistChatTurn([
      { id: 'u1', role: 'user', text: '我的回答' },
      { id: 'a1', role: 'assistant', text: '前半段已经输出', partial: true },
    ]),
    true
  );
  // Second turn failed before assistant emitted text -> latest message is user, rejected
  assert.equal(
    shouldPersistChatTurn([
      { id: 'u1', role: 'user', text: '第一轮' },
      { id: 'a1', role: 'assistant', text: '第一轮回复' },
      { id: 'u2', role: 'user', text: '第二轮失败请求' },
    ]),
    false
  );
});

test('deriveChatSessionTitle strips markdown noise and truncates cleanly', () => {
  const title = deriveChatSessionTitle([
    {
      id: 'u1',
      role: 'user',
      text: '先看 **Redis `SET NX`** 与 [网关文档](wiki/demo) 的关系\n第二行细节',
    },
  ]);
  assert.equal(title, '先看 Redis SET NX 与 网关文档 的关系 第二行细节');
});

test('resolveStreamFinishContext & consumeActiveStreamMeta enforce cross-document isolation and single consumption', () => {
  const store: ActiveStreamMetaMap = {
    feynman: {
      docId: 'wiki/topic/doc-a',
      sessionId: 'ai-feynman-a1',
      focusWeakSpotKeys: ['h2:spot-a'],
    },
    interviewer: null,
  };

  // Cross-doc abort after switching from doc-a to doc-b: boundDocId is doc-b -> must ignore and NOT overwrite or consume doc-a meta
  const crossDoc = resolveStreamFinishContext(store, 'feynman', 'wiki/topic/doc-b', false);
  assert.equal(crossDoc, null);
  assert.equal(store.feynman?.docId, 'wiki/topic/doc-a');

  // Matching doc consumes exactly once so stop() fallback cannot double-persist
  const matched = resolveStreamFinishContext(store, 'feynman', 'wiki/topic/doc-a', false);
  assert.deepEqual(matched, {
    docId: 'wiki/topic/doc-a',
    sessionId: 'ai-feynman-a1',
    focusWeakSpotKeys: ['h2:spot-a'],
  });
  assert.equal(store.feynman, null);

  // Subsequent stop() fallback check returns null (no double write)
  assert.equal(consumeActiveStreamMeta(store, 'feynman', 'wiki/topic/doc-a'), null);

  // Error finish releases matching meta without returning a persistable context
  store.interviewer = {
    docId: 'wiki/topic/doc-b',
    sessionId: null,
  };
  assert.equal(resolveStreamFinishContext(store, 'interviewer', 'wiki/topic/doc-b', true), null);
  assert.equal(store.interviewer, null);

  // normalizeFocusKeys deduplicates and strips blanks
  assert.deepEqual(normalizeFocusKeys([' h2:a ', '', 'h2:a', 'h2:b']), ['h2:a', 'h2:b']);
  assert.equal(normalizeFocusKeys(['  ']), undefined);
});
