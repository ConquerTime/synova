import assert from 'node:assert/strict';
import test from 'node:test';
import {
  initialCaptureIntent,
  initialCaptureMode,
  sanitizeIntentForMode,
} from '../src/lib/kb/revision-queue/capture-intents';

test('带 ?plan= 的捕获默认进入伴学模式，AI 快照保留修订模式', () => {
  assert.equal(initialCaptureMode('spaces/study-plans/demo', false), 'study');
  assert.equal(initialCaptureMode('spaces/study-plans/demo', true), 'revision');
  assert.equal(initialCaptureMode(null, false), 'revision');
});

test('sources 文档在伴学模式下不预置 distill-wiki；修订模式才预置', () => {
  assert.equal(initialCaptureIntent('study', 'sources'), null);
  assert.equal(initialCaptureIntent('revision', 'sources'), 'distill-wiki');
  assert.equal(initialCaptureIntent('study', 'wiki'), null);
  assert.equal(initialCaptureIntent('revision', 'wiki'), null);
});

test('模式切换会丢弃属于另一模式的意图', () => {
  assert.equal(sanitizeIntentForMode('distill-wiki', 'study'), null);
  assert.equal(sanitizeIntentForMode('explain', 'revision'), null);
  assert.equal(sanitizeIntentForMode('explain', 'study'), 'explain');
  assert.equal(sanitizeIntentForMode('deepen', 'revision'), 'deepen');
  assert.equal(sanitizeIntentForMode(null, 'study'), null);
});