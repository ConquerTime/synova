import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  applyMarkdownFormatFixes,
  checkMarkdownFormat,
} from '../src/lib/kb/format-checker';
import { KbIndexManager } from '../src/lib/kb/index-manager';

test('broken-bold fixes escaped delimiters, inner whitespace, and punctuation flanking boundaries', () => {
  const cases: Array<[string, string]> = [
    [
      '- \\*\\*问：\\*\\*tool\\_call\\_id **作用？**',
      '- **问：** tool\\_call\\_id **作用？**',
    ],
    [
      '删除、转账、对外发邮件等，需 \\*\\* 人在回路（HITL）\\*\\* 或二次令牌',
      '删除、转账、对外发邮件等，需 **人在回路（HITL）** 或二次令牌',
    ],
    [
      '**Q17（加一）：Calculator 为什么禁止** eval\\*\\*？\\*\\*',
      '**Q17（加一）：Calculator 为什么禁止** eval **？**',
    ],
    ['**A：**需要。', '**A：** 需要。'],
    ['**后训练（post-training）**通常指', '**后训练（post-training）** 通常指'],
    [
      '需要**会话级锁或「单活跃 run」**拒绝',
      '需要**会话级锁或「单活跃 run」** 拒绝',
    ],
    ['比如**「核心概念」**很关键', '比如 **「核心概念」** 很关键'],
    ['需要 ** 强调 ** 一下', '需要 **强调** 一下'],
    ['**问：**为什么**这样**做？', '**问：** 为什么**这样**做？'],
  ];

  for (const [input, expected] of cases) {
    const res = applyMarkdownFormatFixes(input, ['broken-bold']);
    assert.equal(res.fixedContent, expected, `failed on: ${input}`);
    assert.equal(res.hasIssues, true, `expected issue on: ${input}`);
    assert.equal(
      checkMarkdownFormat(res.fixedContent).hasIssues,
      false,
      `not idempotent on: ${input}`
    );
  }
});

test('broken-bold avoids false positives on valid bold, inline code, links, math, and fenced code', () => {
  const cleanDoc = [
    '**全量微调**更新',
    '- **问：**@tool',
    '***粗斜体***',
    '使用行内代码 `**kwargs` 和 `\\*\\*bold\\*\\*`',
    '参考链接 [文档](https://example.com/**path**)',
    '按域分组：database\\_\\*、hr\\_\\*',
    '计算表达式 2 ** 3 + 2 ** 4 = 24',
    '```python',
    'x = 2 ** 3',
    '# **A：**需要',
    '```',
  ].join('\n');

  const report = checkMarkdownFormat(cleanDoc, ['broken-bold']);
  assert.equal(report.hasIssues, false);
  assert.equal(report.totalIssues, 0);
});

test('code-block-escape cleans Feishu exports inside fenced blocks while preserving real escapes and clean blocks', () => {
  const input = [
    '```Plain Text',
    '\\# 工具 JSON Schema (parameters)',
    'WEATHER\\_PARAMS = {',
    '&#x20;   "type": "object",',
    '&#x20;   "required": \\["city"],',
    '&#x20;   "note": f"a\\nb",',
    '&#x20;   "url": "[doc]\\(https://example.com)",',
    '&#x20;   "tilde": "\\~",',
    '}',
    'run(**kwargs)',
    '# 示例: \\*\\*重点\\*\\* 与 \\`code\\`',
    '```',
    '',
    '```python',
    'import re',
    'pat = re.match(r"\\[(\\d+)\\]\\((.+)\\)", text)',
    'msg = "line1\\nline2\\t\\\\_ok"',
    '```',
    '',
    '```markdown',
    '\\# Keep escaped markdown heading inside markdown sample',
    '```',
  ].join('\n');

  const res = applyMarkdownFormatFixes(input, ['code-block-escape']);
  assert.equal(res.totalIssues, 1);
  assert.equal(res.issues[0]?.ruleId, 'code-block-escape');

  const expected = [
    '```Plain Text',
    '# 工具 JSON Schema (parameters)',
    'WEATHER_PARAMS = {',
    '    "type": "object",',
    '    "required": ["city"],',
    '    "note": f"a\\nb",',
    '    "url": "[doc](https://example.com)",',
    '    "tilde": "~",',
    '}',
    'run(**kwargs)',
    '# 示例: **重点** 与 `code`',
    '```',
    '',
    '```python',
    'import re',
    'pat = re.match(r"\\[(\\d+)\\]\\((.+)\\)", text)',
    'msg = "line1\\nline2\\t\\\\_ok"',
    '```',
    '',
    '```markdown',
    '\\# Keep escaped markdown heading inside markdown sample',
    '```',
  ].join('\n');

  assert.equal(res.fixedContent, expected);
  assert.equal(checkMarkdownFormat(res.fixedContent).hasIssues, false);
});

test('preserves frontmatter verbatim, CRLF endings, trailing newline state, and selective ruleIds', () => {
  const doc = [
    '---',
    'title: "保留  格式: 测试"',
    'tags: [a, b]',
    '---',
    '**A：**需要',
    '',
    '```Plain Text',
    '&#x20;   x\\_y = 1',
    '```',
  ].join('\r\n');

  const onlyBold = applyMarkdownFormatFixes(doc, ['broken-bold']);
  assert.ok(onlyBold.fixedContent.includes('title: "保留  格式: 测试"'));
  assert.ok(onlyBold.fixedContent.includes('\r\n**A：** 需要\r\n'));
  assert.ok(onlyBold.fixedContent.includes('&#x20;   x\\_y = 1'));
  assert.equal(onlyBold.fixedContent.endsWith('\n'), false);

  const onlyCode = applyMarkdownFormatFixes(doc, ['code-block-escape']);
  assert.ok(onlyCode.fixedContent.includes('\r\n**A：**需要\r\n'));
  assert.ok(onlyCode.fixedContent.includes('    x_y = 1'));
  assert.equal(onlyCode.fixedContent.endsWith('\n'), false);
});

test('clean fixture document reports no format issues', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-format-clean-'));
  try {
    const docPath = path.join(tmpRoot, 'wiki', 'ai-agent', 'clean.md');
    fs.mkdirSync(path.dirname(docPath), { recursive: true });
    const raw = `---
title: 干净文档
domain: ai-agent
status: evergreen
---
# 干净文档

## 一、定义

这是干净的正文。

- 列表项一
- 列表项二
`;
    fs.writeFileSync(docPath, raw, 'utf8');

    const report = checkMarkdownFormat(raw);
    assert.equal(report.hasIssues, false);
    assert.equal(report.totalIssues, 0);
    assert.deepEqual(report.issues, []);

    const fixed = applyMarkdownFormatFixes(raw);
    assert.equal(fixed.hasChanges, false);
    assert.equal(fixed.fixedContent, raw);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('isolated temp KB persistence round-trip updates disk file and KbIndexManager index cleanly', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-format-fix-'));
  try {
    const filePath = path.join(tmpRoot, 'wiki', 'ai-agent', 'sample.md');
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const raw = [
      '---',
      'title: 格式测试文档',
      'domain: ai-agent',
      'status: evergreen',
      '---',
      '# 格式测试文档',
      '',
      '- \\*\\*问：\\*\\*tool\\_call\\_id **作用？**',
      '',
      '```Plain Text',
      '\\# 示例',
      '&#x20;   val = a\\_b',
      '```',
      '',
    ].join('\n');
    fs.writeFileSync(filePath, raw, 'utf8');

    const manager = new KbIndexManager(tmpRoot, { watchEnabled: false });
    const beforeCtx = manager.getDocContext('wiki/ai-agent/sample');
    assert.ok(beforeCtx);
    assert.equal(checkMarkdownFormat(raw).totalIssues, 2);

    const fixResult = applyMarkdownFormatFixes(raw);
    const tmpWrite = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpWrite, fixResult.fixedContent, 'utf8');
    fs.renameSync(tmpWrite, filePath);

    manager.rebuild();
    const afterCtx = manager.getDocContext('wiki/ai-agent/sample');
    assert.ok(afterCtx);
    assert.ok(afterCtx.doc.bodyMarkdown.includes('- **问：** tool\\_call\\_id **作用？**'));
    assert.ok(afterCtx.doc.bodyMarkdown.includes('# 示例\n    val = a_b'));

    const persisted = fs.readFileSync(filePath, 'utf8');
    assert.equal(checkMarkdownFormat(persisted).hasIssues, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
