/**
 * 知识库图片资产策略：客户端的渲染预判与服务端只读路由共用同一份词汇表。
 *
 * 客户端把 Markdown 相对地址归一化成库内 posix 路径后，用这里判定它能不能
 * 作为图片提供；`/api/kb-asset` 用同一函数强制拒绝越层、越界与非图片目标。
 * 两个适配各自只保留 I/O，层白名单、扩展名白名单与 MIME 只在这里定义一次。
 */

const ASSET_LAYERS: ReadonlySet<string> = new Set(['sources', 'wiki', 'self', 'spaces']);

/**
 * 扩展名 → MIME。新增一个条目即放宽对外公开的资产白名单，
 * 因此只应加入可信的静态图片类型。
 */
const ASSET_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

function extensionOf(relPath: string): string {
  const dot = relPath.lastIndexOf('.');
  const slash = relPath.lastIndexOf('/');
  return dot > slash ? relPath.slice(dot).toLowerCase() : '';
}

/**
 * 归一化后的 KB 相对路径是不是可对外提供的图片资产：
 * 必须是四层（sources / wiki / self / spaces）内的图片相对路径；
 * 绝对路径、反斜杠、NUL、空段以及 `.` / `..` 段一律拒绝。
 *
 * 返回对应 MIME 表示允许，返回 null 表示拒绝——调用方不需要分别记住
 * 「路径是否安全」和「扩展名是否受支持」两条规则。
 */
export function resolveAssetContentType(relPath: string): string | null {
  if (!relPath || relPath.includes('\0') || relPath.includes('\\')) return null;
  if (relPath.startsWith('/') || /^[a-zA-Z]:\//.test(relPath)) return null;
  const segments = relPath.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    return null;
  }
  if (!ASSET_LAYERS.has(segments[0])) return null;
  const ext = extensionOf(relPath);
  return Object.hasOwn(ASSET_CONTENT_TYPES, ext) ? ASSET_CONTENT_TYPES[ext] : null;
}
