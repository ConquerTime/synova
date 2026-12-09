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

/**
 * 「通过 ⇒ 可渲染」契约：渲染层消费的可选字段一旦形状错误，
 * 必须在共享校验器这里被拒绝（诊断卡），而不是漏给阅读页崩溃。
 * 每例附期望 token，断言诊断确实指向被改字段（避免规则串线仍通过）。
 */
test('render-facing optional fields are rejected when malformed', () => {
  const cases: Array<[string, FixtureLayout, (palace: Record<string, unknown>) => void, string]> = [
    ['cheatStrip without items', 'stack', (p) => (p.cheatStrip = {}), 'cheatStrip.items'],
    ['cheatStrip as array', 'stack', (p) => (p.cheatStrip = []), 'cheatStrip'],
    ['cheatStrip items not an array', 'stack', (p) => (p.cheatStrip = { title: '速查', items: 'nope' }), 'cheatStrip.items'],
    ['cheatStrip null item', 'stack', (p) => (p.cheatStrip = { title: '速查', items: [null] }), 'cheatStrip.items[0]'],
    ['cheatStrip item missing title', 'stack', (p) => (p.cheatStrip = { title: '速查', items: [{ body: '乙' }] }), 'cheatStrip.items[0].title'],
    ['cheatStrip item object body', 'stack', (p) => (p.cheatStrip = { title: '速查', items: [{ title: '甲', body: {} }] }), 'cheatStrip.items[0].body'],
    ['cheatStrip item unknown tone', 'stack', (p) => (p.cheatStrip = { title: '速查', items: [{ title: '甲', body: '乙', tone: 'neon' }] }), 'cheatStrip.items[0].tone'],
    ['cheatStrip item numeric tag', 'stack', (p) => (p.cheatStrip = { title: '速查', items: [{ title: '甲', body: '乙', tag: 42 }] }), 'cheatStrip.items[0].tag'],
    ['cheatStrip numeric title', 'stack', (p) => (p.cheatStrip = { title: 42, items: [] }), 'cheatStrip.title'],
    ['pipes as object', 'stack', (p) => (p.pipes = {}), 'pipes'],
    ['pipes null element', 'stack', (p) => (p.pipes = [null]), 'pipes[0]'],
    ['pipe missing afterFloor', 'stack', (p) => (p.pipes = [{}]), 'pipes[0].afterFloor'],
    ['pipe string afterFloor', 'stack', (p) => (p.pipes = [{ afterFloor: '0' }]), 'pipes[0].afterFloor'],
    ['pipe fractional afterFloor', 'stack', (p) => (p.pipes = [{ afterFloor: 1.5 }]), 'pipes[0].afterFloor'],
    ['pipe negative afterFloor', 'stack', (p) => (p.pipes = [{ afterFloor: -1 }]), 'pipes[0].afterFloor'],
    ['pipe NaN afterFloor', 'stack', (p) => (p.pipes = [{ afterFloor: Number.NaN }]), 'pipes[0].afterFloor'],
    ['pipe object label', 'stack', (p) => (p.pipes = [{ afterFloor: 0, label: {} }]), 'pipes[0].label'],
    ['pipe unknown tone', 'stack', (p) => (p.pipes = [{ afterFloor: 0, tone: 'neon' }]), 'pipes[0].tone'],
    ['floor string height', 'stack', (p) => ((p.floors as Array<Record<string, unknown>>)[0].height = '100'), 'floors[0].height'],
    ['floor object height', 'stack', (p) => ((p.floors as Array<Record<string, unknown>>)[0].height = {}), 'floors[0].height'],
    ['floor negative height', 'stack', (p) => ((p.floors as Array<Record<string, unknown>>)[0].height = -5), 'floors[0].height'],
    ['floor NaN height', 'stack', (p) => ((p.floors as Array<Record<string, unknown>>)[0].height = Number.NaN), 'floors[0].height'],
    ['floor unknown tone', 'stack', (p) => ((p.floors as Array<Record<string, unknown>>)[0].tone = 'neon'), 'floors[0].tone'],
    ['floor object badge', 'stack', (p) => ((p.floors as Array<Record<string, unknown>>)[0].badge = {}), 'floors[0].badge'],
    ['floor numeric title', 'stack', (p) => ((p.floors as Array<Record<string, unknown>>)[0].title = 42), 'floors[0].title'],
    ['floor object subtitle', 'stack', (p) => ((p.floors as Array<Record<string, unknown>>)[0].subtitle = {}), 'floors[0].subtitle'],
    ['room object callout', 'stack', (p) => ((p.rooms as Array<Record<string, unknown>>)[0].callout = {}), 'rooms[0].callout'],
    ['room numeric badge', 'stack', (p) => ((p.rooms as Array<Record<string, unknown>>)[0].badge = 42), 'rooms[0].badge'],
    ['room array code', 'stack', (p) => ((p.rooms as Array<Record<string, unknown>>)[0].code = []), 'rooms[0].code'],
    ['room object icon', 'stack', (p) => ((p.rooms as Array<Record<string, unknown>>)[0].icon = {}), 'rooms[0].icon'],
    ['room numeric shortCue', 'stack', (p) => ((p.rooms as Array<Record<string, unknown>>)[0].shortCue = 7), 'rooms[0].shortCue'],
    ['room object zone', 'stack', (p) => ((p.rooms as Array<Record<string, unknown>>)[0].zone = {}), 'rooms[0].zone'],
    ['room object svgTitle', 'stack', (p) => ((p.rooms as Array<Record<string, unknown>>)[0].svgTitle = {}), 'rooms[0].svgTitle'],
    ['room object calloutLabel', 'stack', (p) => ((p.rooms as Array<Record<string, unknown>>)[0].calloutLabel = {}), 'rooms[0].calloutLabel'],
    ['unknown roofTone', 'stack', (p) => (p.roofTone = 'neon'), 'roofTone'],
    ['object defaultRoomId', 'stack', (p) => (p.defaultRoomId = {}), 'defaultRoomId'],
    ['integer defaultRoomId rejected (string-only)', 'stack', (p) => (p.defaultRoomId = 0), 'defaultRoomId'],
    ['object subtitle', 'stack', (p) => (p.subtitle = {}), 'subtitle'],
    ['object icon header', 'stack', (p) => (p.icon = {}), 'icon'],
    ['object storyBadge', 'stack', (p) => (p.storyBadge = {}), 'storyBadge'],
    ['object roofLabel', 'stack', (p) => (p.roofLabel = {}), 'roofLabel'],
    ['object spatialMnemonic', 'stack', (p) => (p.spatialMnemonic = {}), 'spatialMnemonic'],
    ['object journeyLabel', 'stack', (p) => (p.journeyLabel = {}), 'journeyLabel'],
    ['numeric journeyHint', 'stack', (p) => (p.journeyHint = 7), 'journeyHint'],
    ['string link dashed', 'stack', (p) => ((p.links as Array<Record<string, unknown>>)[0].dashed = 'yes'), 'links[0].dashed'],
    ['unknown wings topTone', 'wings', (p) => ((p.wings as Record<string, unknown>).topTone = 'neon'), 'wings.topTone'],
    ['object wings topLabel', 'wings', (p) => ((p.wings as Record<string, unknown>).topLabel = {}), 'wings.topLabel'],
    ['object wings bottomLabel', 'wings', (p) => ((p.wings as Record<string, unknown>).bottomLabel = {}), 'wings.bottomLabel'],
    ['object wing shortLabel', 'wings', (p) => (((p.wings as Record<string, unknown>).left as Record<string, unknown>).shortLabel = {}), 'wings.left.shortLabel'],
    ['numeric wings bridgeLabel', 'wings', (p) => ((p.wings as Record<string, unknown>).bridgeLabel = 7), 'wings.bridgeLabel'],
    ['unknown wings bottomTone', 'wings', (p) => ((p.wings as Record<string, unknown>).bottomTone = 'neon'), 'wings.bottomTone'],
    ['unknown hub centerTone', 'hub', (p) => ((p.hub as Record<string, unknown>).centerTone = 'neon'), 'hub.centerTone'],
    ['object hub centerLabel', 'hub', (p) => ((p.hub as Record<string, unknown>).centerLabel = {}), 'hub.centerLabel'],
    ['object hub westHallLabel', 'hub', (p) => ((p.hub as Record<string, unknown>).westHallLabel = {}), 'hub.westHallLabel'],
    ['object hub eastHallLabel', 'hub', (p) => ((p.hub as Record<string, unknown>).eastHallLabel = {}), 'hub.eastHallLabel'],
  ];

  for (const [label, layout, mutate, token] of cases) {
    const palace = basePalace(layout) as Record<string, unknown>;
    mutate(palace);
    const result = validatePalace(palace);
    assert.equal(result.ok, false, `${label} 应被拒绝`);
    assert.ok(result.errors.length > 0, `${label} 应给出诊断`);
    assert.equal(result.palace, null, `${label} 不应透传坏形状`);
    assert.ok(
      result.errors.join(' ').includes(token),
      `${label} 诊断应指向 ${token}，实际：${result.errors.join('；')}`
    );
  }
});

function decoratedPalace(layout: FixtureLayout): Record<string, unknown> {
  const palace = basePalace(layout);
  Object.assign(palace, {
    icon: '🏛️',
    subtitle: '通用占位副标题',
    storyBadge: '通用占位事件',
    roofLabel: '屋顶',
    roofTone: 'amber',
    spatialMnemonic: '通用占位记忆钩子',
    journeyLabel: '动线',
    journeyHint: '通用占位提示',
    defaultRoomId: 'overview',
    cheatStrip: {
      title: '速查',
      items: [
        { title: '甲', tag: '对比', tone: 'cyan', body: '**要点**：通用占位。' },
        { title: '乙', body: '通用占位。' },
      ],
    },
  });
  Object.assign((palace.rooms as Array<Record<string, unknown>>)[0], {
    icon: '📍',
    zone: '门厅',
    svgTitle: '总览',
    shortCue: '先看这里',
    badge: '重点',
    code: 'SELECT 1;',
    calloutLabel: '红线',
    callout: '通用占位追问。',
  });
  (palace.links as Array<Record<string, unknown>>)[0].dashed = true;
  if (layout === 'stack') {
    Object.assign((palace.floors as Array<Record<string, unknown>>)[0], {
      title: '会用',
      subtitle: '记下来',
      tone: 'amber',
      height: 120,
    });
    palace.pipes = [{ afterFloor: 0, tone: 'rose', label: '跨层因果管道' }];
  }
  if (layout === 'wings') {
    const wings = palace.wings as Record<string, unknown>;
    Object.assign(wings, {
      topLabel: '顶层门厅',
      topTone: 'amber',
      bridgeLabel: '中轴',
      bottomLabel: '底层中控',
      bottomTone: 'emerald',
    });
    Object.assign(wings.left as Record<string, unknown>, { shortLabel: '左翼' });
    Object.assign(wings.right as Record<string, unknown>, { shortLabel: '右翼' });
  }
  if (layout === 'hub') {
    Object.assign(palace.hub as Record<string, unknown>, {
      centerLabel: '中庭',
      centerTone: 'rose',
      westHallLabel: '西回廊',
      eastHallLabel: '东回廊',
    });
  }
  return palace;
}

test('a fully decorated palace of every layout passes validation', () => {
  for (const layout of PALACE_LAYOUTS as FixtureLayout[]) {
    const result = validatePalace(decoratedPalace(layout));
    assert.equal(result.ok, true, `${layout}：${result.errors?.join('；')}`);
  }
});

test('harmless optional shapes stay accepted and pass through', () => {
  const cases: Array<[string, (palace: Record<string, unknown>) => void]> = [
    ['empty cheatStrip items', (p) => (p.cheatStrip = { title: '速查', items: [] })],
    ['cheatStrip without title falls back', (p) => (p.cheatStrip = { items: [{ title: '甲', body: '乙' }] })],
    ['cheatStrip null title falls back', (p) => (p.cheatStrip = { title: null, items: [] })],
    ['empty pipes', (p) => (p.pipes = [])],
    ['zero floor height falls back to default', (p) => ((p.floors as Array<Record<string, unknown>>)[0].height = 0)],
    ['empty decorative strings', (p) => {
      const room = (p.rooms as Array<Record<string, unknown>>)[0];
      room.badge = '';
      room.icon = '';
    }],
    ['defaultRoomId falls back when unknown', (p) => (p.defaultRoomId = 'ghost-room')],
    ['out-of-range afterFloor is inert', (p) => (p.pipes = [{ afterFloor: 99 }])],
    ['unknown extra fields pass through', (p) => (p.note = 'draft')],
  ];
  for (const [label, mutate] of cases) {
    const palace = basePalace('stack') as Record<string, unknown>;
    mutate(palace);
    const result = validatePalace(palace);
    assert.equal(result.ok, true, `${label}：${result.errors?.join('；')}`);
  }
  const palace = basePalace('stack') as Record<string, unknown>;
  palace.note = 'draft';
  const result = validatePalace(palace);
  assert.equal((result.palace as Record<string, unknown>).note, 'draft');
});

/**
 * 可选字段显式 null 视同缺省：渲染层以 `||`/`??`/真值判断回退，
 * 校验器同样容忍 null 并原样透传（保留对 AI 生成器的容错）。
 */
test('explicit null on optional fields is treated as absent and passes through', () => {
  // 结构性的可选集合/对象整体为 null。
  for (const field of ['pipes', 'cheatStrip', 'links'] as const) {
    const palace = basePalace('stack') as Record<string, unknown>;
    palace[field] = null;
    const result = validatePalace(palace);
    assert.equal(result.ok, true, `${field}:null 应被容忍：${result.errors?.join('；')}`);
    assert.equal((result.palace as Record<string, unknown>)[field], null, `${field}:null 应原样透传`);
  }

  // stack：头部 / 房间 / 楼层 / 管道 / 速查条 / 连线的可选装饰字段置 null。
  const stack = decoratedPalace('stack');
  for (const field of ['icon', 'subtitle', 'storyBadge', 'roofLabel', 'spatialMnemonic', 'journeyLabel', 'journeyHint', 'defaultRoomId', 'roofTone']) {
    stack[field] = null;
  }
  const room = (stack.rooms as Array<Record<string, unknown>>)[0];
  for (const field of ['icon', 'zone', 'svgTitle', 'shortCue', 'badge', 'code', 'calloutLabel', 'callout']) {
    room[field] = null;
  }
  const floor = (stack.floors as Array<Record<string, unknown>>)[0];
  for (const field of ['badge', 'title', 'subtitle', 'tone', 'height']) {
    floor[field] = null;
  }
  const pipe = (stack.pipes as Array<Record<string, unknown>>)[0];
  pipe.label = null;
  pipe.tone = null;
  const strip = stack.cheatStrip as Record<string, unknown>;
  strip.title = null;
  const item = (strip.items as Array<Record<string, unknown>>)[0];
  item.tag = null;
  item.tone = null;
  (stack.links as Array<Record<string, unknown>>)[0].dashed = null;
  const stackResult = validatePalace(stack);
  assert.equal(stackResult.ok, true, `stack null 装饰应被容忍：${stackResult.errors?.join('；')}`);
  assert.equal((stackResult.palace as Record<string, unknown>).subtitle, null, 'null 应原样透传');

  // wings / hub：标签与色调置 null。
  const wings = decoratedPalace('wings');
  const w = wings.wings as Record<string, unknown>;
  for (const field of ['topLabel', 'bridgeLabel', 'bottomLabel', 'topTone', 'bottomTone']) {
    w[field] = null;
  }
  (w.left as Record<string, unknown>).shortLabel = null;
  assert.equal(validatePalace(wings).ok, true, 'wings null 装饰应被容忍');

  const hub = decoratedPalace('hub');
  const h = hub.hub as Record<string, unknown>;
  for (const field of ['centerLabel', 'westHallLabel', 'eastHallLabel', 'centerTone']) {
    h[field] = null;
  }
  assert.equal(validatePalace(hub).ok, true, 'hub null 装饰应被容忍');
});

test('parsePalaceFence rejects crash-shaped decorations as diagnostics', () => {
  const strip = JSON.stringify({ ...basePalace('stack'), cheatStrip: {} });
  const stripResult = parsePalaceFence(strip);
  assert.equal(stripResult.ok, false);
  assert.equal(stripResult.palace, null);
  assert.ok(stripResult.errors.some((error) => error.includes('cheatStrip')));

  const pipes = JSON.stringify({ ...basePalace('stack'), pipes: {} });
  const pipesResult = parsePalaceFence(pipes);
  assert.equal(pipesResult.ok, false);
  assert.ok(pipesResult.errors.some((error) => error.includes('pipes')));
});