/**
 * 正文链接的相对地址解析：把 Markdown 里的相对链接解析成知识库文档 id。
 * 原文阅读的链接渲染与图片放大弹窗的链接分类共用这一份规则。
 */
export function resolveClientRelativeDocId(
  fromRelPath: string,
  rawHref: string
): string | null {
  let clean = rawHref.trim();
  if (!clean) return null;
  if (/^(https?:|mailto:|tel:|data:|file:)/i.test(clean) || clean.startsWith('#')) {
    return null;
  }
  const hashIdx = clean.indexOf('#');
  if (hashIdx !== -1) clean = clean.slice(0, hashIdx);
  if (!clean) return null;
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // keep raw
  }

  const fromParts = fromRelPath.split('/');
  fromParts.pop(); // remove filename

  const segs = clean.startsWith('/') ? clean.slice(1).split('/') : [...fromParts, ...clean.split('/')];
  const stack: string[] = [];
  for (const s of segs) {
    if (!s || s === '.') continue;
    if (s === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(s);
    }
  }
  const normalized = stack.join('/');
  return normalized.replace(/\.md$/i, '');
}