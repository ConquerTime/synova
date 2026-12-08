import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDocDetailPhase } from '../src/lib/kb/doc-detail-phase';

test('有 id、无正文、未结束、错误为空 → loading', () => {
  assert.equal(
    resolveDocDetailPhase({
      docId: 'doc-a',
      hasData: false,
      settled: false,
      error: '',
    }),
    'loading'
  );
});

test('有 id、无正文、未结束、错误非空 → loading', () => {
  assert.equal(
    resolveDocDetailPhase({
      docId: 'doc-a',
      hasData: false,
      settled: false,
      error: '上一次失败',
    }),
    'loading'
  );
});

test('有 id、无正文、已结束、错误为空 → loading', () => {
  assert.equal(
    resolveDocDetailPhase({
      docId: 'doc-a',
      hasData: false,
      settled: true,
      error: '',
    }),
    'loading'
  );
});

test('有 id、无正文、已结束、错误只有空白 → loading', () => {
  assert.equal(
    resolveDocDetailPhase({
      docId: 'doc-a',
      hasData: false,
      settled: true,
      error: ' \n\t ',
    }),
    'loading'
  );
});

test('有 id、无正文、已结束、错误非空 → error', () => {
  assert.equal(
    resolveDocDetailPhase({
      docId: 'doc-a',
      hasData: false,
      settled: true,
      error: 'HTTP 500',
    }),
    'error'
  );
});

test('已有正文、错误为空 → ready', () => {
  assert.equal(
    resolveDocDetailPhase({
      docId: 'doc-a',
      hasData: true,
      settled: true,
      error: '',
    }),
    'ready'
  );
});

test('已有正文、错误非空 → ready', () => {
  assert.equal(
    resolveDocDetailPhase({
      docId: 'doc-a',
      hasData: true,
      settled: true,
      error: '刷新失败',
    }),
    'ready'
  );
});

test('没有 id → idle', () => {
  assert.equal(
    resolveDocDetailPhase({
      docId: null,
      hasData: false,
      settled: true,
      error: 'HTTP 500',
    }),
    'idle'
  );
});
