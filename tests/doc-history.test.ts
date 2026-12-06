import assert from 'node:assert/strict';
import test from 'node:test';
import {
  popDocHistory,
  pushDocHistory,
  resetDocHistory,
} from '../src/lib/kb/doc-history';

test('pushDocHistory does not record the first document', () => {
  assert.deepEqual(pushDocHistory([], null, 'a'), []);
});

test('pushDocHistory ignores a repeated selection', () => {
  assert.deepEqual(pushDocHistory(['x'], 'a', 'a'), ['x']);
});

test('pushDocHistory records the outgoing document', () => {
  assert.deepEqual(pushDocHistory([], 'a', 'b'), ['a']);
  assert.deepEqual(pushDocHistory(['a'], 'b', 'c'), ['a', 'b']);
});

test('popDocHistory walks back through visited documents', () => {
  const first = popDocHistory(['a', 'b']);
  assert.deepEqual(first, { stack: ['a'], previous: 'b' });

  const second = popDocHistory(first.stack);
  assert.deepEqual(second, { stack: [], previous: 'a' });

  const empty = popDocHistory(second.stack);
  assert.deepEqual(empty, { stack: [], previous: null });
});

test('resetDocHistory returns an empty stack', () => {
  assert.deepEqual(resetDocHistory(), []);
});