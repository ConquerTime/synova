import type {
  DocStatus,
  EdgeKind,
  KbLayer,
  LocalOpenMode,
  MasteryLevel,
} from './types';

export const OPEN_MODE_META: Record<
  LocalOpenMode,
  {
    label: string;
    shortLabel: string;
    description: string;
    schemePrefix: string;
  }
> = {
  file: {
    label: '默认 (file://)',
    shortLabel: '默认应用',
    description: '调用系统默认 Markdown 应用打开（普通 file:// 协议）',
    schemePrefix: 'file://',
  },
  cursor: {
    label: 'Cursor',
    shortLabel: 'Cursor',
    description: '使用 Cursor 编辑器打开（cursor://file 协议）',
    schemePrefix: 'cursor://file',
  },
  orca: {
    label: 'Orca',
    shortLabel: 'Orca',
    description: '使用 Orca 编辑器打开（orca://file 协议）',
    schemePrefix: 'orca://file',
  },
  vscode: {
    label: 'VS Code',
    shortLabel: 'VS Code',
    description: '使用 VS Code 编辑器打开（vscode://file 协议）',
    schemePrefix: 'vscode://file',
  },
};

function decodeFileUri(input: string): string {
  if (!input.startsWith('file://')) return input;
  try {
    const url = new URL(input);
    const pathname = decodeURIComponent(url.pathname);
    return url.host ? `//${url.host}${pathname}` : pathname;
  } catch {
    return input.slice('file://'.length);
  }
}

function encodePathSegments(uriPath: string): string {
  return uriPath
    .split('/')
    .map((segment) => encodeURIComponent(segment).replace(/%3A/gi, ':'))
    .join('/');
}

/**
 * Builds `file://` / editor URI strings without Node-only helpers so it can run
 * in both the server and the browser. Handles Windows drive letters, UNC prefix,
 * backslashes and percent-encoded paths.
 */
export function buildLocalOpenUri(mode: LocalOpenMode, absPathOrFileUri: string): string {
  const raw = decodeFileUri(absPathOrFileUri);
  const normalized = raw.replace(/\\/g, '/');
  const uriPath = normalized.startsWith('/') ? normalized : `/${normalized}`;
  const encoded = encodePathSegments(uriPath);
  if (mode === 'file') {
    return encoded.startsWith('//') ? `file:${encoded}` : `file://${encoded}`;
  }
  return `${OPEN_MODE_META[mode].schemePrefix}${encoded}`;
}

export function formatClientError(raw: unknown): string {
  const rawText =
    raw instanceof Error
      ? raw.message
      : typeof raw === 'string'
        ? raw
        : String(raw ?? '未知错误');

  const trimmed = rawText.trim();
  if (!trimmed) return '请求失败，请稍后重试。';

  if (/<!doctype\s+html|<html[\s>]/i.test(trimmed)) {
    const titleMatch = trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
    const titleHint = titleMatch?.[1]?.trim();
    return titleHint
      ? `服务端返回了异常网页（${titleHint}），而非接口 JSON/流响应。若刚刚配置了环境变量或更新代码，请重启 npm run dev。`
      : '服务端返回了 HTML 异常页面（常见于路由未就绪或 404），请检查或重启 npm run dev。';
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: string; message?: string };
      const msg = parsed.error || parsed.message;
      if (msg && typeof msg === 'string') return msg.slice(0, 360);
    } catch {
      // fall through
    }
  }

  return trimmed.length > 360 ? `${trimmed.slice(0, 360)}…` : trimmed;
}

export const LAYER_META: Record<
  KbLayer,
  {
    label: string;
    shortLabel: string;
    description: string;
    badgeClass: string;
    barColor: string;
    tintBg: string;
    fgColor: string;
  }
> = {
  sources: {
    label: '外部·原始资料',
    shortLabel: 'Sources',
    description: '文章剪藏、课程笔记、外部面经（只读归档）',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    barColor: '#d97706',
    tintBg: '#fef3c7',
    fgColor: '#b45309',
  },
  wiki: {
    label: '外部·整理知识',
    shortLabel: 'Wiki',
    description: '人 + AI 共建的常青概念网与主题地图',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
    barColor: '#2563eb',
    tintBg: '#dbeafe',
    fgColor: '#1d4ed8',
  },
  self: {
    label: '个人·经历资产',
    shortLabel: 'Self',
    description: '工作项目复盘、STAR 故事库与个人口径事实',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    barColor: '#059669',
    tintBg: '#d1fae5',
    fgColor: '#047857',
  },
  spaces: {
    label: '场景·工作台',
    shortLabel: 'Spaces',
    description: '学习计划与面试冲刺包（引用组装，不重复抄写）',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-200',
    barColor: '#7c3aed',
    tintBg: '#ede9fe',
    fgColor: '#6d28d9',
  },
};

export const STATUS_META: Record<
  DocStatus,
  { label: string; className: string }
> = {
  inbox: { label: '待阅读', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  digesting: { label: '消化中', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  evergreen: { label: '常青成文', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  stale: { label: '待更新', className: 'bg-rose-50 text-rose-700 border-rose-200' },
};

export const MASTERY_META: Record<
  MasteryLevel,
  { label: string; dotColor: string; badgeClass: string }
> = {
  untested: {
    label: '未自测',
    dotColor: '#94a3b8',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  gap: {
    label: '需重学',
    dotColor: '#dc2626',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
  partial: {
    label: '有印象',
    dotColor: '#d97706',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  strong: {
    label: '已稳固',
    dotColor: '#059669',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

export const EDGE_META: Record<
  EdgeKind,
  { label: string; color: string; dashed: boolean }
> = {
  source: { label: '溯源', color: '#d97706', dashed: false },
  prereq: { label: '前置依赖', color: '#2563eb', dashed: false },
  related: { label: '实战 / 关联', color: '#059669', dashed: false },
  mention: { label: '正文引用', color: '#64748b', dashed: true },
};

export function docHref(docId: string): string {
  const encoded = docId
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/doc/${encoded}`;
}

export function formatRelativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso.slice(0, 10);
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days} 天前`;
  return iso.slice(0, 10);
}

export const ALL_LAYERS: readonly KbLayer[] = ['sources', 'wiki', 'self', 'spaces'];

/**
 * Parses a single or comma-separated `layer` query parameter into unique layers.
 * Returns `[]` (meaning all layers) when empty, `"all"`, invalid, or all 4 selected.
 */
export function parseLayerParam(raw: string | null): KbLayer[] {
  if (!raw) return [];
  const selected: KbLayer[] = [];
  for (const part of raw.split(',')) {
    const token = part.trim() as KbLayer | 'all';
    if (!token || token === 'all') continue;
    if ((ALL_LAYERS as readonly string[]).includes(token) && !selected.includes(token)) {
      selected.push(token);
    }
  }
  return selected.length >= ALL_LAYERS.length ? [] : selected;
}

/**
 * Toggles a layer inside a multi-select filter (`[]` represents all layers).
 * Normalizes both empty and all-4-selected states back to `[]`.
 */
export function toggleLayerSelection(
  current: readonly KbLayer[],
  target: KbLayer
): KbLayer[] {
  if (current.includes(target)) {
    return current.filter((layer) => layer !== target);
  }
  const next = [...current, target];
  return ALL_LAYERS.every((layer) => next.includes(layer)) ? [] : next;
}
