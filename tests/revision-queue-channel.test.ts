import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as queueCoreModule from '../cli/src/lib/revision-queue/core.js';
import { makeTempKb, removeTempKb } from './helpers/kb-fixtures';

const queueCore = queueCoreModule as any;

const BASE_INPUT = {
  relPath: 'wiki/demo/note.md',
  note: '示例备注',
};

test('validateRevisionInput 拒绝非法 channel，接受 interview-debrief', () => {
  assert.throws(
    () => queueCore.validateRevisionInput({ ...BASE_INPUT, channel: 'bogus' }),
    (err: any) => err?.code === 'invalid-channel'
  );
  const accepted = queueCore.validateRevisionInput({
    ...BASE_INPUT,
    channel: 'interview-debrief',
  });
  assert.equal(accepted.channel, 'interview-debrief');
  assert.equal(queueCore.CHANNEL_LABELS['interview-debrief'], '面试复盘');
});

test('历史队列中的未知 channel 仍可读取，不因新增枚举而报错', () => {
  const kbRoot = makeTempKb('sb-queue-legacy-channel-', {
    'wiki/demo/note.md': '# 示例\n',
  });
  try {
    fs.mkdirSync(path.join(kbRoot, '.kb'), { recursive: true });
    fs.writeFileSync(
      path.join(kbRoot, '.kb/revision-queue.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        items: [
          {
            id: 'rq_legacy',
            channel: 'legacy-channel',
            relPath: 'wiki/demo/note.md',
            status: 'open',
            note: '旧条目',
            anchor: { kind: 'document' },
            history: [],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            closedAt: null,
          },
        ],
      })
    );
    const loaded = queueCore.loadQueueFile(kbRoot);
    assert.equal(loaded.queue.items.length, 1);
    assert.equal(loaded.queue.items[0].channel, 'legacy-channel');
  } finally {
    removeTempKb(kbRoot);
  }
});