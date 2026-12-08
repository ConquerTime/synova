import assert from 'node:assert/strict';
import test from 'node:test';
import { parseChangedPaths, scopeForPaths } from '../scripts/ci-scope.mjs';

const cases: Array<{ name: string; paths: string[]; expected: 'web' | 'all' }> = [
  {
    name: '纯网页改动只跑 web（ubuntu）',
    paths: ['src/app/page.tsx', 'tests/home-view.test.ts', 'docs/guide.md', 'README.md'],
    expected: 'web',
  },
  {
    name: 'cli/ 改动跑全矩阵',
    paths: ['src/app/page.tsx', 'cli/src/init.js'],
    expected: 'all',
  },
  {
    name: '工作流改动跑全矩阵',
    paths: ['.github/workflows/ci.yml'],
    expected: 'all',
  },
  {
    name: '网页与 CLI 混合跑全矩阵',
    paths: ['src/app/page.tsx', 'cli/tests/synova.test.mjs'],
    expected: 'all',
  },
  {
    name: '前缀需带斜杠，cli-notes/ 不算 CLI',
    paths: ['cli-notes/readme.md', 'src/app/page.tsx'],
    expected: 'web',
  },
  {
    name: '空改动保持 web',
    paths: [],
    expected: 'web',
  },
];

for (const { name, paths, expected } of cases) {
  test(`ci-scope: ${name}`, () => {
    assert.equal(scopeForPaths(paths), expected);
  });
}

test('ci-scope: 解析 git diff 输出时忽略空行并兼容 CRLF', () => {
  assert.deepEqual(parseChangedPaths('src/a.ts\r\n\r\ncli/b.js\n'), ['src/a.ts', 'cli/b.js']);
  assert.deepEqual(parseChangedPaths(''), []);
});