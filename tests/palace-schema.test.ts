import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PALACE_LAYOUTS,
  PALACE_SCENES,
  PALACE_TONES,
  PALACE_VERSION,
  palaceRoomFingerprint,
  palaceRoomWeakSpotKey,
  parsePalaceFence,
  validatePalace,
} from '../cli/src/lib/palace/schema.js';
import { basePalace, palaceJson, type FixtureLayout } from './helpers/palace-fixtures';

function valid(layout: FixtureLayout) {
  const result = validatePalace(basePalace(layout));
  assert.equal(result.ok, true, result.errors?.join('；'));
  return result;
}

test('schema exposes the documented layout, scene, and version vocabulary', () => {
  assert.deepEqual([...PALACE_LAYOUTS], ['stack', 'wings', 'hub', 'pipeline']);
  assert.deepEqual(
    [...PALACE_SCENES],
    [
      'scale',
      'elevator',
      'buckets',
      'compressor',
      'disk',
      'factory',
      'vault',
      'gate',
      'bookshelf',
      'glassroom',
      'conveyor',
      'radar',
      'magnifier',
      'lab',
      'ledger',
      'shield',
    ]
  );
  assert.equal(PALACE_SCENES.length, 16);
  assert.equal(new Set(PALACE_SCENES).size, 16);
  assert.deepEqual(
    [...PALACE_TONES],
    ['cyan', 'violet', 'amber', 'emerald', 'rose', 'blue']
  );
  assert.equal(PALACE_VERSION, 1);
});

test('a palace of each built-in layout passes validation', () => {
  for (const layout of PALACE_LAYOUTS as FixtureLayout[]) {
    const result = valid(layout);
    assert.equal(result.palace.layout, layout);
    assert.equal(result.palace.rooms.length, 6);
  }
});

test('all sixteen built-in scenes are accepted', () => {
  const palace = basePalace('stack') as Record<string, unknown>;
  palace.rooms = PALACE_SCENES.map((scene: string, index: number) => ({
    id: `room-${index}`,
    locusName: `房间 ${index}`,
    scene,
    techTitle: `概念 ${index}`,
    story: '通用占位故事。',
    points: ['**要点**：通用占位。'],
    quizPrompt: '口述这个房间？',
  }));
  const roomIds = PALACE_SCENES.map((_: string, index: number) => `room-${index}`);
  palace.floors = [];
  for (let index = 0; index < roomIds.length; index += 3) {
    (palace.floors as Array<Record<string, unknown>>).push({
      rooms: roomIds.slice(index, index + 3),
    });
  }
  palace.links = [];
  const result = validatePalace(palace);
  assert.equal(result.ok, true, result.errors?.join('；'));
});

test('broken JSON is reported as a diagnostic instead of throwing', () => {
  const result = parsePalaceFence('{ this is not json');
  assert.equal(result.ok, false);
  assert.ok(result.errors.length > 0);
  assert.equal(result.palace, null);
});

test('contract rejections are asserted one by one', () => {
  const cases: Array<[string, (palace: Record<string, unknown>) => void]> = [
    ['unknown layout', (palace) => (palace.layout = 'tower')],
    [
      'unknown scene',
      (palace) => ((palace.rooms as Array<Record<string, unknown>>)[0].scene = 'spaceship'),
    ],
    [
      'duplicate room id',
      (palace) => {
        const rooms = palace.rooms as Array<Record<string, unknown>>;
        rooms.push({ ...rooms[0] });
      },
    ],
    [
      'link to a missing room',
      (palace) =>
        ((palace.links as Array<Record<string, unknown>>)[0].to = 'ghost-room'),
    ],
    [
      'room id containing the weak-spot separator',
      (palace) => ((palace.rooms as Array<Record<string, unknown>>)[0].id = 'over:view'),
    ],
    ['palace id containing the weak-spot separator', (palace) => (palace.id = 'demo:palace')],
    ['missing placement for the declared layout', (palace) => delete palace.floors],
    [
      'placement references an unknown room',
      (palace) =>
        ((palace.floors as Array<Record<string, unknown>>)[0].rooms = ['ghost-room']),
    ],
    ['missing title', (palace) => delete palace.title],
    ['empty room list', (palace) => (palace.rooms = [])],
  ];

  for (const [label, mutate] of cases) {
    const palace = basePalace('stack') as Record<string, unknown>;
    mutate(palace);
    const result = validatePalace(palace);
    assert.equal(result.ok, false, `${label} 应被拒绝`);
    assert.ok(result.errors.length > 0, `${label} 应给出诊断`);
  }
});

test('missing version is normalized to 1 instead of rejected', () => {
  const palace = basePalace('wings') as Record<string, unknown>;
  delete palace.version;
  const result = validatePalace(palace);
  assert.equal(result.ok, true, result.errors?.join('；'));
  assert.equal(result.palace?.version, 1);
});

test('weak-spot key and fingerprint are deterministic and unambiguous', () => {
  assert.equal(
    palaceRoomWeakSpotKey('demo-palace', 'overview'),
    'palace:demo-palace:overview'
  );
  const fingerprint = palaceRoomFingerprint(['**要点一**：甲', '**要点二**：乙']);
  assert.match(fingerprint, /^[0-9a-f]{8}$/);
  assert.equal(
    fingerprint,
    palaceRoomFingerprint(['**要点一**：甲', '**要点二**：乙'])
  );
  assert.notEqual(fingerprint, palaceRoomFingerprint(['**要点一**：甲']));
});

test('validatePalace accepts a JSON string through parsePalaceFence', () => {
  const result = parsePalaceFence(palaceJson('wings'));
  assert.equal(result.ok, true, result.errors?.join('；'));
  assert.equal(result.palace.id, 'demo-wings-palace');
});