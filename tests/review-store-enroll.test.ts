import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ReviewStore } from '../src/lib/kb/review-store';
import { learningModel } from '../src/lib/kb/learning-state';
import type { ReviewStateFile } from '../src/lib/kb/types';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

function writeReviewState(kbRoot: string, state: ReviewStateFile): void {
  const dir = path.join(kbRoot, '.kb');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'review-state.json'), JSON.stringify(state, null, 2), 'utf8');
}

function makeKb(): string {
  return makeTempKb('sb-review-enroll-', {
    'wiki/demo/a.md': '# A\n',
    'wiki/demo/b.md': '# B\n',
  });
}

const EMPTY_STATE: ReviewStateFile = { version: 1, updatedAt: new Date(0).toISOString(), docs: {} };

test('旧 review-state（无 enrolledAt）兼容：reviewCount>0 推导 learned 且到期照常入队', () => {
  const kbRoot = makeKb();
  try {
    const legacy = {
      version: 1,
      updatedAt: new Date(0).toISOString(),
      docs: {
        'wiki/demo/a': {
          docId: 'wiki/demo/a',
          mastery: 'strong',
          dueDate: '2026-01-01',
          dueAt: '2026-01-01T00:00:00.000Z',
          reviewCount: 2,
          streak: 2,
          fsrsCard: {
            due: '2026-01-01T00:00:00.000Z',
            stability: 1,
            difficulty: 5,
            scheduled_days: 1,
            reps: 2,
            lapses: 0,
            learning_steps: 0,
            state: 2,
          },
          logs: [],
        },
      },
    } as ReviewStateFile;
    writeReviewState(kbRoot, legacy);
    const store = new ReviewStore(kbRoot);
    const state = store.loadState();
    assert.equal(state.docs['wiki/demo/a'].enrolledAt, undefined);
    assert.equal(
      learningModel.deriveDocLearningStatus('wiki/demo/a', { docs: {} } as never, state),
      'learned'
    );
    const due = store.getDueDocIds(['wiki/demo/a'], state, new Date('2026-01-03T00:00:00.000Z'));
    assert.deepEqual(due, ['wiki/demo/a']);
  } finally {
    removeTempKb(kbRoot);
  }
});

test('标记学完 enrollForReview：当日不到期，次日进入 dueIds，幂等', () => {
  const kbRoot = makeKb();
  try {
    writeReviewState(kbRoot, EMPTY_STATE);
    const store = new ReviewStore(kbRoot);
    const now = new Date('2026-01-01T09:00:00.000Z');
    const first = store.enrollForReview('wiki/demo/a', { firstDueDays: 1 }, now);
    assert.equal(first.enrolled, true);
    assert.equal(first.record.enrolledAt, now.toISOString());
    assert.equal(first.record.dueDate, '2026-01-02');

    const sameDay = store.getDueDocIds(['wiki/demo/a'], first.state, now);
    assert.deepEqual(sameDay, []);

    const nextDay = store.getDueDocIds(
      ['wiki/demo/a'],
      store.loadState(),
      new Date('2026-01-02T09:00:00.000Z')
    );
    assert.deepEqual(nextDay, ['wiki/demo/a']);

    const again = store.enrollForReview('wiki/demo/a', { firstDueDays: 1 }, now);
    assert.equal(again.enrolled, false);
  } finally {
    removeTempKb(kbRoot);
  }
});

test('已有 reviewCount > 0 的文档 enrollForReview 保持幂等，不覆盖原排期', () => {
  const kbRoot = makeKb();
  try {
    writeReviewState(kbRoot, EMPTY_STATE);
    const store = new ReviewStore(kbRoot);
    const rated = store.rateDocument('wiki/demo/a', 'good', undefined, new Date('2026-01-01T00:00:00.000Z'));
    const enrolled = store.enrollForReview('wiki/demo/a');
    assert.equal(enrolled.enrolled, false);
    assert.equal(enrolled.record.reviewCount, rated.record.reviewCount);
    assert.equal(enrolled.record.enrolledAt, undefined);
  } finally {
    removeTempKb(kbRoot);
  }
});

test('reviewDisabledDocIds 跳过显式关闭复习的文档', () => {
  const kbRoot = makeKb();
  try {
    writeReviewState(kbRoot, EMPTY_STATE);
    const store = new ReviewStore(kbRoot);
    const now = new Date('2026-01-01T00:00:00.000Z');
    store.enrollForReview('wiki/demo/a', { firstDueDays: 1 }, now);
    const state = store.loadState();
    const due = store.getDueDocIds(['wiki/demo/a'], state, new Date('2026-01-03T00:00:00.000Z'), {
      reviewDisabledDocIds: new Set(['wiki/demo/a']),
    });
    assert.deepEqual(due, []);
  } finally {
    removeTempKb(kbRoot);
  }
});

test('未学且无 enrolledAt 的占位记录不进入 dueIds', () => {
  const kbRoot = makeKb();
  try {
    writeReviewState(kbRoot, EMPTY_STATE);
    const store = new ReviewStore(kbRoot);
    store.setStatusOverride('wiki/demo/a', 'digesting');
    const state = store.loadState();
    const due = store.getDueDocIds(['wiki/demo/a'], state, new Date('2030-01-01T00:00:00.000Z'));
    assert.deepEqual(due, []);
  } finally {
    removeTempKb(kbRoot);
  }
});