#!/usr/bin/env node
// 决定 CI 检查的系统范围：纯网页改动只跑 Ubuntu；碰到 CLI 或本工作流跑全矩阵。
// 用法：git diff --name-only <base>...HEAD | node scripts/ci-scope.mjs
//       node scripts/ci-scope.mjs --all   （workflow_dispatch 固定全矩阵）
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const FULL_MATRIX_PREFIXES = ['cli/', '.github/workflows/'];

/**
 * 路径列表 -> 'web' | 'all'。任一路径以 cli/ 或 .github/workflows/ 开头即全矩阵。
 * @param {string[]} paths
 * @returns {'web' | 'all'}
 */
export function scopeForPaths(paths) {
  return paths.some((p) => FULL_MATRIX_PREFIXES.some((prefix) => p.startsWith(prefix)))
    ? 'all'
    : 'web';
}

/**
 * 把 git diff 输出切成路径列表（兼容 CRLF、忽略空行）。
 * @param {string} text
 * @returns {string[]}
 */
export function parseChangedPaths(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const scope = process.argv.includes('--all')
    ? 'all'
    : scopeForPaths(parseChangedPaths(readFileSync(0, 'utf8')));
  console.log(scope);
}