import { resolveAssetContentType } from './asset-policy';

/**
 * 把 Markdown 图片的相对地址解析成知识库内的 posix 路径。
 * 外链、data URI、非图片扩展名返回 null，调用方保持原 src。
 * 图片扩展名、四层白名单与越界判定统一由 `asset-policy` 裁决。
 */
export function resolveMarkdownImageRelPath(
  fromRelPath: string,
  rawSrc: string | null | undefined
): string | null {
  if (!rawSrc) return null;
  const clean = rawSrc.trim();
  if (!clean || /^(https?:|data:|blob:|file:)/i.test(clean) || clean.startsWith('#')) {
    return null;
  }

  const noQuery = clean.split(/[?#]/, 1)[0];
  let decoded = noQuery;
  try {
    decoded = decodeURIComponent(noQuery);
  } catch {
    // keep raw
  }

  const fromParts = fromRelPath.split('/');
  fromParts.pop();
  const segs = decoded.startsWith('/')
    ? decoded.slice(1).split('/')
    : [...fromParts, ...decoded.split('/')];
  const stack: string[] = [];
  for (const seg of segs) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(seg);
    }
  }

  const rel = stack.join('/');
  return resolveAssetContentType(rel) ? rel : null;
}

export function markdownImageSrc(
  fromRelPath: string,
  rawSrc: string | null | undefined
): string | undefined {
  if (!rawSrc) return undefined;
  const rel = resolveMarkdownImageRelPath(fromRelPath, rawSrc);
  if (!rel) return rawSrc;
  return `/api/kb-asset?path=${encodeURIComponent(rel)}`;
}
