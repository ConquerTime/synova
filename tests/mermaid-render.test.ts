import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMarkdownComponents } from '../src/components/MarkdownRenderer';
import {
  createSerialQueue,
  deriveMermaidHostId,
  deriveMermaidRenderId,
  removeMermaidTempHost,
  runWithMermaidTempHost,
} from '../src/lib/mermaid-render';

function createFakeParent(hostId: string) {
  let removed = false;
  const host = {
    remove() {
      removed = true;
    },
  };
  const parent = {
    querySelector(selector: string) {
      return selector === `#${hostId}` ? host : null;
    },
  };
  return { parent, isRemoved: () => removed };
}

test('derives a deterministic render id and matching temp host id from the instance id', () => {
  const renderId = deriveMermaidRenderId(':r3:');
  assert.equal(deriveMermaidRenderId(':r3:'), renderId);
  assert.equal(deriveMermaidHostId(renderId), `d${renderId}`);
  assert.match(renderId, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(deriveMermaidRenderId(':r4:'), renderId);
});

test('serial queue starts the next overlapping task only after the previous one settles', async () => {
  const queue = createSerialQueue();
  const events: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const first = queue.enqueue(async () => {
    events.push('first:start');
    await firstGate;
    events.push('first:end');
  });
  const second = queue.enqueue(async () => {
    events.push('second:start');
  });

  await Promise.resolve();
  assert.deepEqual(events, ['first:start']);

  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(events, ['first:start', 'first:end', 'second:start']);
});

test('serial queue keeps running after a failed overlapping task', async () => {
  const queue = createSerialQueue();
  const events: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const first = queue.enqueue(async () => {
    events.push('first:start');
    await firstGate;
    events.push('first:fail');
    throw new Error('boom');
  });
  const second = queue.enqueue(async () => {
    events.push('second:start');
  });

  await Promise.resolve();
  assert.deepEqual(events, ['first:start']);

  releaseFirst();
  await assert.rejects(first, /boom/);
  await second;
  assert.deepEqual(events, ['first:start', 'first:fail', 'second:start']);
});

test('removes the temp host when the render throws', async () => {
  const renderId = deriveMermaidRenderId('diagram-instance');
  const hostId = deriveMermaidHostId(renderId);
  const { parent, isRemoved } = createFakeParent(hostId);

  await assert.rejects(
    runWithMermaidTempHost(parent, hostId, async () => {
      throw new Error('draw failed');
    }),
    /draw failed/
  );
  assert.equal(isRemoved(), true);
});

test('removes the temp host when the caller cancels mid-render', async () => {
  const renderId = deriveMermaidRenderId('cancelled-instance');
  const hostId = deriveMermaidHostId(renderId);
  const { parent, isRemoved } = createFakeParent(hostId);

  let cancelled = false;
  const result = await runWithMermaidTempHost(
    parent,
    hostId,
    async () => {
      cancelled = true;
      return 'svg';
    },
    () => cancelled
  );

  assert.equal(result, undefined);
  assert.equal(isRemoved(), true);
});

test('removeMermaidTempHost tolerates a missing parent or host', () => {
  assert.doesNotThrow(() => removeMermaidTempHost(null, 'dmmd_x'));
  assert.doesNotThrow(() => removeMermaidTempHost({ querySelector: () => null }, 'dmmd_x'));
});

test('mermaid fence component keeps the same function identity across component builds', () => {
  const options = {
    currentRelPath: 'notes/example.md',
    existingDocIds: new Set<string>(),
  };
  const first = buildMarkdownComponents(options);
  const second = buildMarkdownComponents(options);

  assert.equal(typeof first.code, 'function');
  assert.equal(first.code, second.code);
});