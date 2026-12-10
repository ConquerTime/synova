/**
 * 记忆宫殿声明契约（ADR-0007）。
 *
 * 这里是 App 与 CLI 共用的唯一校验实现：ESM、零外部依赖、纯函数。
 * 任何新的读取方都必须调用本模块，不得复制一份 schema。
 */

export const PALACE_VERSION = 1;

export const PALACE_LAYOUTS = Object.freeze([
  'stack',
  'wings',
  'hub',
  'pipeline',
]);

export const PALACE_SCENES = Object.freeze([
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
]);

export const PALACE_TONES = Object.freeze([
  'cyan',
  'violet',
  'amber',
  'emerald',
  'rose',
  'blue',
]);

export const PALACE_FENCE_LANGUAGES = Object.freeze(['palace', 'palace-json']);

export const WEAK_SPOT_KEY_SEPARATOR = ':';

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasSeparator(value) {
  return typeof value === 'string' && value.includes(WEAK_SPOT_KEY_SEPARATOR);
}

// 可选字段：显式 null 视同缺省（undefined）。渲染层普遍以 `||`/`??`/真值判断
// 把 null 当缺省回退，故这里同样容忍 null，保留对 AI 生成器的容错；成功时原样透传。
function checkOptionalString(value, where, errors) {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    errors.push(`${where} 必须是字符串`);
  }
}

function checkOptionalTone(value, where, errors) {
  if (value !== undefined && value !== null && !PALACE_TONES.includes(value)) {
    errors.push(`${where} 未知：${String(value)}`);
  }
}

/**
 * `docRef` 的路径形状：只接受非空的相对 Markdown 路径（可带 `#锚点`）。
 * 目标文件是否存在不在这里判断——缺失的相对路径是合法的草稿数据，
 * 由索引层按断链处理。
 */
function docRefShapeError(value) {
  const raw = value.trim();
  const hashIndex = raw.indexOf('#');
  const pathPart = (hashIndex === -1 ? raw : raw.slice(0, hashIndex)).trim();
  if (!pathPart) {
    return '必须指向 Markdown 文件，不能只有锚点';
  }
  if (
    pathPart.startsWith('/') ||
    pathPart.startsWith('\\') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(pathPart)
  ) {
    return '必须是相对路径，不能是绝对路径或 URL';
  }
  if (!/\.md$/i.test(pathPart)) {
    return '必须指向 .md Markdown 文件';
  }
  return null;
}

/** `palace:<palaceId>:<roomId>` 的唯一构造器。 */
export function palaceRoomWeakSpotKey(palaceId, roomId) {
  return `palace:${palaceId}:${roomId}`;
}

/** 房间核心要点的确定性 8 位十六进制指纹（FNV-1a，纯 JS）。 */
export function palaceRoomFingerprint(points) {
  const text = (Array.isArray(points) ? points : [])
    .map((point) => String(point).trim())
    .filter(Boolean)
    .join('\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function isPalaceFenceLanguage(language) {
  return PALACE_FENCE_LANGUAGES.includes(String(language || '').toLowerCase());
}

function pushRoomId(ids, value, where, errors) {
  if (!isNonEmptyString(value)) {
    errors.push(`${where} 必须是房间 id`);
    return;
  }
  ids.push(value.trim());
}

function pushRoomIdArray(ids, value, where, errors, { optional = false } = {}) {
  if (value === undefined && optional) return;
  if (!Array.isArray(value)) {
    errors.push(`${where} 必须是房间 id 数组`);
    return;
  }
  value.forEach((roomId, index) => {
    pushRoomId(ids, roomId, `${where}[${index}]`, errors);
  });
}

function collectPlacementRoomIds(layout, input, roomIds, errors) {
  const ids = [];
  if (layout === 'stack') {
    const floors = input.floors;
    if (!Array.isArray(floors) || floors.length === 0) {
      errors.push('stack 布局需要非空 floors 楼层数组');
      return ids;
    }
    floors.forEach((floor, index) => {
      const where = `floors[${index}]`;
      if (!isPlainObject(floor)) {
        errors.push(`${where} 必须是对象`);
        return;
      }
      if (!Array.isArray(floor.rooms) || floor.rooms.length === 0) {
        errors.push(`${where}.rooms 必须是非空房间 id 数组`);
        return;
      }
      if (floor.rooms.length > 3) {
        errors.push(`${where} 最多放置 3 个房间`);
      }
      floor.rooms.forEach((roomId, roomIndex) => {
        pushRoomId(ids, roomId, `${where}.rooms[${roomIndex}]`, errors);
      });
    });
    return ids;
  }

  if (layout === 'pipeline') {
    const pipeline = input.pipeline;
    if (pipeline === undefined) return [...roomIds];
    if (!isPlainObject(pipeline)) {
      errors.push('pipeline 布局需要 pipeline 放置对象');
      return ids;
    }
    if (pipeline.order === undefined) return [...roomIds];
    pushRoomIdArray(ids, pipeline.order, 'pipeline.order', errors);
    return ids;
  }

  if (layout === 'wings') {
    const wings = input.wings;
    if (!isPlainObject(wings)) {
      errors.push('wings 布局需要 wings 放置对象');
      return ids;
    }
    pushRoomIdArray(ids, wings.top, 'wings.top', errors, { optional: true });
    pushRoomIdArray(ids, wings.bottom, 'wings.bottom', errors, {
      optional: true,
    });
    for (const side of ['left', 'right']) {
      const wing = wings[side];
      if (wing === undefined) continue;
      if (!isPlainObject(wing)) {
        errors.push(`wings.${side} 必须是放置对象`);
        continue;
      }
      if (!isNonEmptyString(wing.label)) {
        errors.push(`wings.${side}.label 不能为空`);
      }
      if (wing.tone !== undefined && !PALACE_TONES.includes(wing.tone)) {
        errors.push(`wings.${side}.tone 未知：${String(wing.tone)}`);
      }
      pushRoomIdArray(ids, wing.rooms, `wings.${side}.rooms`, errors);
    }
    if (ids.length === 0) {
      errors.push('wings 布局至少需要一个房间');
    }
    return ids;
  }

  // hub
  const hub = input.hub;
  if (!isPlainObject(hub)) {
    errors.push('hub 布局需要 hub 放置对象');
    return ids;
  }
  pushRoomId(ids, hub.center, 'hub.center', errors);
  pushRoomIdArray(ids, hub.satellites, 'hub.satellites', errors);
  if (ids.length === 0) {
    errors.push('hub 布局至少需要一个房间');
  }
  return ids;
}

/** 房间的可选装饰字符串：渲染层直接消费，必须是字符串。 */
const ROOM_OPTIONAL_STRINGS = Object.freeze([
  'icon',
  'zone',
  'svgTitle',
  'shortCue',
  'badge',
  'code',
  'calloutLabel',
  'callout',
]);

function validateRooms(input, errors) {
  const rooms = input.rooms;
  if (!Array.isArray(rooms) || rooms.length === 0) {
    errors.push('rooms 必须是非空数组');
    return [];
  }
  if (rooms.length < 2) {
    errors.push('rooms 至少需要 2 个房间');
  }

  const ids = new Set();
  rooms.forEach((room, index) => {
    const where = `rooms[${index}]`;
    if (!isPlainObject(room)) {
      errors.push(`${where} 必须是对象`);
      return;
    }
    if (!isNonEmptyString(room.id)) {
      errors.push(`${where}.id 不能为空`);
    } else {
      const id = room.id.trim();
      if (hasSeparator(id)) {
        errors.push(`${where}.id 不能包含分隔符 "${WEAK_SPOT_KEY_SEPARATOR}"`);
      }
      if (ids.has(id)) {
        errors.push(`房间 id 重复：${id}`);
      } else {
        ids.add(id);
      }
    }
    if (!isNonEmptyString(room.locusName)) {
      errors.push(`${where}.locusName 不能为空`);
    }
    if (room.scene !== undefined && !PALACE_SCENES.includes(room.scene)) {
      errors.push(`未知场景：${String(room.scene)}`);
    }
    if (room.tone !== undefined && !PALACE_TONES.includes(room.tone)) {
      errors.push(`${where}.tone 未知：${String(room.tone)}`);
    }
    if (!isNonEmptyString(room.techTitle)) {
      errors.push(`${where}.techTitle 不能为空`);
    }
    if (typeof room.story !== 'string') {
      errors.push(`${where}.story 必须是字符串`);
    }
    if (!Array.isArray(room.points)) {
      errors.push(`${where}.points 必须是字符串数组`);
    } else if (room.points.length === 0) {
      errors.push(`${where}.points 至少需要一条要点`);
    } else if (room.points.some((point) => typeof point !== 'string')) {
      errors.push(`${where}.points 只能包含字符串`);
    }
    if (room.chips !== undefined) {
      if (
        !Array.isArray(room.chips) ||
        room.chips.some((chip) => typeof chip !== 'string')
      ) {
        errors.push(`${where}.chips 必须是字符串数组`);
      }
    }
    if (typeof room.quizPrompt !== 'string') {
      errors.push(`${where}.quizPrompt 必须是字符串`);
    }
    if (room.highlight !== undefined && typeof room.highlight !== 'boolean') {
      errors.push(`${where}.highlight 必须是布尔值`);
    }
    if (room.docRef !== undefined) {
      if (!isNonEmptyString(room.docRef)) {
        errors.push(`${where}.docRef 必须是非空字符串`);
      } else {
        const shapeError = docRefShapeError(room.docRef);
        if (shapeError) errors.push(`${where}.docRef ${shapeError}`);
      }
    }
    for (const field of ROOM_OPTIONAL_STRINGS) {
      checkOptionalString(room[field], `${where}.${field}`, errors);
    }
  });

  return [...ids];
}

function validateLinks(input, roomIds, errors) {
  const links = input.links;
  if (links === undefined || links === null) return;
  if (!Array.isArray(links)) {
    errors.push('links 必须是数组');
    return;
  }
  const known = new Set(roomIds);
  links.forEach((link, index) => {
    const where = `links[${index}]`;
    if (!isPlainObject(link)) {
      errors.push(`${where} 必须是对象`);
      return;
    }
    if (!isNonEmptyString(link.from)) {
      errors.push(`${where}.from 不能为空`);
    } else if (!known.has(link.from)) {
      errors.push(`连线端点不存在：${link.from}`);
    }
    if (!isNonEmptyString(link.to)) {
      errors.push(`${where}.to 不能为空`);
    } else if (!known.has(link.to)) {
      errors.push(`连线端点不存在：${link.to}`);
    }
    if (link.label !== undefined && typeof link.label !== 'string') {
      errors.push(`${where}.label 必须是字符串`);
    }
    if (link.tone !== undefined && !PALACE_TONES.includes(link.tone)) {
      errors.push(`${where}.tone 未知：${String(link.tone)}`);
    }
    if (
      link.dashed !== undefined &&
      link.dashed !== null &&
      typeof link.dashed !== 'boolean'
    ) {
      errors.push(`${where}.dashed 必须是布尔值`);
    }
  });
}

/**
 * 宫殿头部的可选装饰：渲染层作为 React 子节点或文本消费。
 * `defaultRoomId` 只收字符串，与 `room.id` 的字符串约束一致：App 以
 * `room.id === palace.defaultRoomId` 严格相等比较，int 永不命中只会静默回退，
 * 故在接缝处直接拒绝 int（而非接受后 String() 归一），以保持「成功输入原样透传」
 * 契约无例外。SCHEMA.md 同步标注为 string-only；离线 template.html 的 String()
 * 仅作防御，对合法字符串输入是恒等变换。
 */
const HEADER_OPTIONAL_STRINGS = Object.freeze([
  'icon',
  'subtitle',
  'storyBadge',
  'roofLabel',
  'spatialMnemonic',
  'journeyLabel',
  'journeyHint',
  'defaultRoomId',
]);

function validateHeaderDecorations(input, errors) {
  for (const field of HEADER_OPTIONAL_STRINGS) {
    checkOptionalString(input[field], field, errors);
  }
  checkOptionalTone(input.roofTone, 'roofTone', errors);
}

/**
 * 放置描述符的装饰字段（楼层/双翼/庭院的标签、色调与层高）。
 * 结构合法性由 collectPlacementRoomIds 按声明布局负责；这里按声明类型补形状校验：
 * 其中 height 坏形状会污染几何坐标（字符串拼接 / NaN）、pipes 与 cheatStrip 坏形状
 * 会崩溃、部分标签作为 React 子节点会崩溃；其余（tone、多数标签）坏形状仅降级渲染
 * （回退默认色或 “[object Object]”）。统一在接缝处拒绝并给出诊断，避免口径分散。
 */
function validatePlacementDecorations(input, errors) {
  if (Array.isArray(input.floors)) {
    input.floors.forEach((floor, index) => {
      if (!isPlainObject(floor)) return;
      const where = `floors[${index}]`;
      checkOptionalString(floor.badge, `${where}.badge`, errors);
      checkOptionalString(floor.title, `${where}.title`, errors);
      checkOptionalString(floor.subtitle, `${where}.subtitle`, errors);
      checkOptionalTone(floor.tone, `${where}.tone`, errors);
      if (
        floor.height !== undefined &&
        floor.height !== null &&
        (typeof floor.height !== 'number' ||
          !Number.isFinite(floor.height) ||
          floor.height < 0)
      ) {
        errors.push(`${where}.height 必须是有限的非负数字`);
      }
    });
  }

  const wings = input.wings;
  if (isPlainObject(wings)) {
    checkOptionalString(wings.topLabel, 'wings.topLabel', errors);
    checkOptionalString(wings.bridgeLabel, 'wings.bridgeLabel', errors);
    checkOptionalString(wings.bottomLabel, 'wings.bottomLabel', errors);
    checkOptionalTone(wings.topTone, 'wings.topTone', errors);
    checkOptionalTone(wings.bottomTone, 'wings.bottomTone', errors);
    for (const side of ['left', 'right']) {
      const wing = wings[side];
      if (isPlainObject(wing)) {
        checkOptionalString(wing.shortLabel, `wings.${side}.shortLabel`, errors);
      }
    }
  }

  const hub = input.hub;
  if (isPlainObject(hub)) {
    checkOptionalString(hub.centerLabel, 'hub.centerLabel', errors);
    checkOptionalString(hub.westHallLabel, 'hub.westHallLabel', errors);
    checkOptionalString(hub.eastHallLabel, 'hub.eastHallLabel', errors);
    checkOptionalTone(hub.centerTone, 'hub.centerTone', errors);
  }
}

/** stack 跨层管道：几何层按 afterFloor 建查表，非数组或非对象元素会直接崩溃。 */
function validatePipes(input, errors) {
  const pipes = input.pipes;
  if (pipes === undefined || pipes === null) return;
  if (!Array.isArray(pipes)) {
    errors.push('pipes 必须是管道数组');
    return;
  }
  pipes.forEach((pipe, index) => {
    const where = `pipes[${index}]`;
    if (!isPlainObject(pipe)) {
      errors.push(`${where} 必须是对象`);
      return;
    }
    if (!Number.isInteger(pipe.afterFloor) || pipe.afterFloor < 0) {
      errors.push(`${where}.afterFloor 必须是非负整数楼层索引`);
    }
    checkOptionalString(pipe.label, `${where}.label`, errors);
    checkOptionalTone(pipe.tone, `${where}.tone`, errors);
  });
}

/**
 * 防混速查条：items 缺失或元素形状错误会在阅读页崩溃。
 * title 可选——渲染层以 `title || '🧭 高频防混速查'` 回退，故缺省/ null 均容忍。
 */
function validateCheatStrip(input, errors) {
  const strip = input.cheatStrip;
  if (strip === undefined || strip === null) return;
  if (!isPlainObject(strip)) {
    errors.push('cheatStrip 必须是对象');
    return;
  }
  checkOptionalString(strip.title, 'cheatStrip.title', errors);
  if (!Array.isArray(strip.items)) {
    errors.push('cheatStrip.items 必须是数组');
    return;
  }
  strip.items.forEach((item, index) => {
    const where = `cheatStrip.items[${index}]`;
    if (!isPlainObject(item)) {
      errors.push(`${where} 必须是对象`);
      return;
    }
    if (typeof item.title !== 'string') {
      errors.push(`${where}.title 必须是字符串`);
    }
    if (typeof item.body !== 'string') {
      errors.push(`${where}.body 必须是字符串`);
    }
    checkOptionalString(item.tag, `${where}.tag`, errors);
    checkOptionalTone(item.tone, `${where}.tone`, errors);
  });
}

/**
 * 校验并（成功时）返回原始宫殿对象。
 * 成功即保证对象符合 Palace 声明契约（含全部可选字段的形状），
 * App 渲染层与 CLI 可安全消费；坏形状在这里被拒绝而不是漏给渲染层。
 * 失败返回 `{ ok: false, palace: null, errors }`，调用方据此渲染诊断卡。
 */
export function validatePalace(input) {
  const errors = [];

  if (!isPlainObject(input)) {
    return { ok: false, palace: null, errors: ['宫殿必须是一个 JSON 对象'] };
  }

  if (input.version !== undefined && input.version !== PALACE_VERSION) {
    errors.push(`version 必须为 ${PALACE_VERSION}`);
  }
  if (!isNonEmptyString(input.id)) {
    errors.push('id 不能为空');
  } else if (hasSeparator(input.id)) {
    errors.push(`id 不能包含分隔符 "${WEAK_SPOT_KEY_SEPARATOR}"`);
  }
  if (!isNonEmptyString(input.title)) {
    errors.push('title 不能为空');
  }
  const layout = input.layout;
  if (!PALACE_LAYOUTS.includes(layout)) {
    errors.push(`未知布局：${String(layout)}`);
  }

  const roomIds = validateRooms(input, errors);

  if (PALACE_LAYOUTS.includes(layout)) {
    const placementIds = collectPlacementRoomIds(layout, input, roomIds, errors);
    const known = new Set(roomIds);
    const seen = new Set();
    for (const roomId of placementIds) {
      if (seen.has(roomId)) {
        errors.push(`放置字段重复引用房间：${roomId}`);
      }
      seen.add(roomId);
      if (!known.has(roomId)) {
        errors.push(`放置字段引用不存在的房间：${roomId}`);
      }
    }
    const unplaced = roomIds.filter((roomId) => !seen.has(roomId));
    if (unplaced.length > 0) {
      errors.push(`以下房间未被放置：${unplaced.join('、')}`);
    }
  }

  validateLinks(input, roomIds, errors);
  validateHeaderDecorations(input, errors);
  validatePlacementDecorations(input, errors);
  validatePipes(input, errors);
  validateCheatStrip(input, errors);

  if (errors.length > 0) {
    return { ok: false, palace: null, errors };
  }
  return {
    ok: true,
    palace:
      input.version === undefined
        ? { ...input, version: PALACE_VERSION }
        : input,
    errors: [],
  };
}

/** 解析一个围栏块的原始内容；JSON 错误与契约错误都变成可读诊断。 */
export function parsePalaceFence(raw) {
  const text = String(raw ?? '').trim();
  if (!text) {
    return { ok: false, palace: null, errors: ['宫殿块为空'] };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, palace: null, errors: ['JSON 语法错误，无法解析宫殿数据'] };
  }
  return validatePalace(data);
}