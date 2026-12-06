import assert from 'node:assert/strict';
import test from 'node:test';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { rehypePlugins, remarkPlugins } from '../src/lib/markdown-plugins';

function renderMarkdown(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkPlugins)
    .use(remarkRehype)
    .use(rehypePlugins)
    .use(rehypeStringify)
    .processSync(markdown)
    .toString();
}

test('renders inline and block math as KaTeX with MathML semantics', () => {
  const inline = renderMarkdown('质能方程 $E=mc^2$ 与正文混排。');
  assert.match(inline, /class="katex"/);
  assert.match(inline, /<math[^>]*>/);
  assert.match(
    inline,
    /<annotation encoding="application\/x-tex">E=mc\^2<\/annotation>/
  );
  assert.doesNotMatch(inline, /\$E=mc\^2\$/);

  const block = renderMarkdown(
    '$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$'
  );
  assert.match(block, /class="katex-display"/);
  assert.match(block, /<math[^>]*display="block"/);
});

test('promotes a paragraph containing only a single-line $$...$$ to display math', () => {
  const html = renderMarkdown('$$E=mc^2$$');
  assert.match(html, /class="katex-display"/);
  assert.match(html, /<math[^>]*display="block"/);

  const padded = renderMarkdown('  $$E=mc^2$$  ');
  assert.match(padded, /class="katex-display"/);

  const sentence = renderMarkdown('前文 $$E=mc^2$$ 后文');
  assert.doesNotMatch(sentence, /class="katex-display"/);
  assert.match(sentence, /class="katex"/);

  const fenced = renderMarkdown('```\n$$E=mc^2$$\n```');
  assert.doesNotMatch(fenced, /katex-display/);
  assert.match(fenced, /\$\$E=mc\^2\$\$/);
});

test('injects deterministic heading ids before KaTeX and dedupes duplicates', () => {
  const html = renderMarkdown(
    '## 一、背景\n\n### **总结**\n\n## 总结\n\n## 公式 $E=mc^2$'
  );
  assert.match(html, /<h2 id="一背景">/);
  assert.match(html, /<h3 id="总结">/);
  assert.match(html, /<h2 id="总结-1">/);
  assert.match(html, /<h2 id="公式-emc2">/);
});

test('degrades invalid LaTeX to a red error span without throwing', () => {
  const html = renderMarkdown('坏公式 $\\frac{1}{$ 结束。');
  assert.match(html, /class="katex-error"/);
  assert.match(html, /color:#cc0000/);
  assert.match(html, /坏公式/);
});

test('highlights known languages with hljs token markup', () => {
  const html = renderMarkdown('```python\ndef f(x):\n    return x + 1\n```');
  assert.match(html, /class="hljs language-python"/);
  assert.match(html, /class="hljs-keyword">def</);
  assert.match(html, /class="hljs-title function_"/);
  assert.match(html, /class="hljs-number">1</);
});

test('registers Dockerfile in addition to lowlight common languages', () => {
  const html = renderMarkdown(
    '```dockerfile\nFROM python:3.12-slim\nRUN pip install fastapi\n```'
  );
  assert.match(html, /class="hljs language-dockerfile"/);
  assert.match(html, /class="hljs-keyword">FROM</);
});

test('keeps Plain Text and unknown languages as plain text without hljs classes', () => {
  const plainText = renderMarkdown(
    '```Plain Text\nSELECT * FROM t WHERE id = $1;\n```'
  );
  assert.match(plainText, /class="language-Plain no-highlight"/);
  assert.match(plainText, /SELECT \* FROM t WHERE id = \$1;/);
  assert.doesNotMatch(plainText, /class="[^"]*\bhljs\b/);
  assert.doesNotMatch(plainText, /hljs-/);

  const unknown = renderMarkdown(
    '```definitely-not-a-language\nraw command output\n```'
  );
  assert.match(
    unknown,
    /class="language-definitely-not-a-language no-highlight"/
  );
  assert.match(unknown, /raw command output/);
  assert.doesNotMatch(unknown, /class="[^"]*\bhljs\b/);
  assert.doesNotMatch(unknown, /hljs-/);
});

test('does not highlight mermaid fences', () => {
  const html = renderMarkdown('```mermaid\ngraph TD;\n  A-->B;\n```');
  assert.match(html, /class="language-mermaid no-highlight"/);
  assert.match(html, /graph TD;/);
  assert.doesNotMatch(html, /class="[^"]*\bhljs\b/);
  assert.doesNotMatch(html, /hljs-/);
});

test('keeps dollar placeholders in code spans literal', () => {
  const html = renderMarkdown('占位符 `$1` 与金额 `$1,234.56`。');
  assert.match(html, /<code>\$1<\/code>/);
  assert.match(html, /<code>\$1,234\.56<\/code>/);
  assert.doesNotMatch(html, /class="katex"/);
});
