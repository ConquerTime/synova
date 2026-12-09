import fs from 'node:fs';
import path from 'node:path';

import { parsePalaceFence } from './schema.js';

/**
 * 知识库宫殿围栏扫描。
 *
 * `synova palace validate` 与 `synova study brief` 共用本函数，保证「哪些文件的
 * 宫殿合法」只有一份判断。校验本身仍只调用 `schema.js` 的共享实现；这里只负责
 * 围栏提取、文件范围与 `docRef` 目标是否存在。
 */

export const PALACE_SCAN_LAYERS = Object.freeze(['sources', 'wiki', 'self', 'spaces']);

const FENCE_LINE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)?\s*$/;

function isPalaceLanguage(language) {
  const normalized = String(language || '').toLowerCase();
  return normalized === 'palace' || normalized === 'palace-json';
}

/** 提取 ```palace / ```palace-json 围栏；外层更长的代码示例不会误收内部围栏。 */
export function extractPalaceFences(markdown) {
  const lines = String(markdown ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const fences = [];
  let open = null;
  let buffer = [];

  const flush = (unclosed) => {
    fences.push({
      index: fences.length,
      raw: buffer.join('\n').trim(),
      language: open?.language || 'palace',
      unclosed,
    });
  };

  for (const line of lines) {
    const match = line.match(FENCE_LINE);
    if (!open) {
      if (!match) continue;
      const marker = match[1];
      const language = (match[2] ?? '').toLowerCase();
      open = {
        char: marker[0],
        length: marker.length,
        language,
        isPalace: isPalaceLanguage(language),
      };
      buffer = [];
      continue;
    }

    const closes =
      match !== null &&
      match[1][0] === open.char &&
      match[1].length >= open.length &&
      (match[2] ?? '').trim() === '';
    if (closes) {
      if (open.isPalace) flush(false);
      open = null;
      buffer = [];
      continue;
    }

    if (open.isPalace) buffer.push(line);
  }

  if (open?.isPalace) flush(true);
  return fences;
}

function docRefPathPart(docRef) {
  const hashIndex = docRef.indexOf('#');
  return (hashIndex === -1 ? docRef : docRef.slice(0, hashIndex)).trim().replace(/\\/g, '/');
}

function docRefTargetExists(absFile, docRef) {
  const target = docRefPathPart(docRef);
  if (!target) return false;
  const resolved = path.resolve(path.dirname(absFile), ...target.split('/'));
  try {
    return fs.statSync(resolved).isFile();
  } catch {
    return false;
  }
}

/**
 * 校验一篇 Markdown 的宫殿围栏。
 * 返回该文件合法的宫殿 id 列表，以及带「文件 / 第几块 / 原因」的失败项。
 */
export function scanPalaceMarkdown(markdown, relPath, absPath) {
  const palaceIds = [];
  const failures = [];

  for (const fence of extractPalaceFences(markdown)) {
    const block = fence.index + 1;
    if (fence.unclosed) {
      failures.push({ file: relPath, block, errors: ['宫殿围栏未闭合'] });
      continue;
    }
    const parsed = parsePalaceFence(fence.raw);
    if (!parsed.ok) {
      failures.push({ file: relPath, block, errors: parsed.errors });
      continue;
    }
    const palace = parsed.palace;
    if (!palaceIds.includes(palace.id)) palaceIds.push(palace.id);
    for (const room of palace.rooms) {
      if (!room.docRef) continue;
      if (!docRefTargetExists(absPath, room.docRef)) {
        failures.push({
          file: relPath,
          block,
          errors: [`房间 "${room.id}" 的 docRef 目标不存在：${room.docRef}`],
        });
      }
    }
  }

  return { palaceIds, failures };
}

function walkMarkdownFiles(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdownFiles(full, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

function reportPath(kbRoot, absPath, cwd) {
  const kbRelative = path.relative(kbRoot, absPath);
  if (kbRelative && !kbRelative.startsWith('..') && !path.isAbsolute(kbRelative)) {
    return kbRelative.split(path.sep).join('/');
  }
  const cwdRelative = path.relative(cwd, absPath) || absPath;
  return cwdRelative.split(path.sep).join('/');
}

function resolveScopeFiles(kbRoot, target, cwd) {
  if (!target) {
    const files = [];
    for (const layer of PALACE_SCAN_LAYERS) {
      files.push(...walkMarkdownFiles(path.join(kbRoot, layer)));
    }
    return files;
  }
  const abs = path.resolve(cwd, target);
  let stat;
  try {
    stat = fs.statSync(abs);
  } catch {
    throw new Error(`路径不存在：${target}`);
  }
  if (stat.isDirectory()) return walkMarkdownFiles(abs);
  if (!stat.isFile()) throw new Error(`不支持的路径：${target}`);
  if (!abs.toLowerCase().endsWith('.md')) {
    throw new Error(`只能校验 Markdown 文件（.md）：${target}`);
  }
  return [abs];
}

/**
 * 扫描知识库或指定文件/目录。目标路径不存在或不是 Markdown 时抛出普通 Error，
 * 由命令层转成 `CliError`。函数只读，不写任何文件。
 */
export function scanPalaces({ kbRoot, target, cwd = process.cwd() } = {}) {
  const root = path.resolve(kbRoot);
  const files = [...new Set(resolveScopeFiles(root, target, cwd))].sort();
  const results = [];
  const failures = [];
  let palaceCount = 0;

  for (const absPath of files) {
    const relPath = reportPath(root, absPath, cwd);
    let markdown;
    try {
      markdown = fs.readFileSync(absPath, 'utf8');
    } catch {
      failures.push({ file: relPath, block: 0, errors: ['无法读取文件'] });
      continue;
    }
    const scanned = scanPalaceMarkdown(markdown, relPath, absPath);
    palaceCount += scanned.palaceIds.length;
    failures.push(...scanned.failures);
    results.push({ file: relPath, palaceIds: scanned.palaceIds });
  }

  return {
    ok: failures.length === 0,
    scanned: files.length,
    palaceCount,
    files: results,
    failures,
  };
}