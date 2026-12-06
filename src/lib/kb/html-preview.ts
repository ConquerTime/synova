import fs from 'node:fs';
import { NextResponse } from 'next/server';
import { getIndexManager, type KbIndexManager } from './index-manager';
import { resolveSafeKbFile } from './path-guard';
import { MAX_HTML_BYTES } from './parser';

export interface HtmlPreviewHandlerDeps {
  getIndexManager?: () => KbIndexManager;
}

const HTML_EXT_RE = /\.html?$/i;
const UNSAFE_SEGMENT_RE = /%(2e|2f|5c)/i;

const HTML_PREVIEW_CSP = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'unsafe-inline' https:",
  "style-src 'unsafe-inline' https:",
  'img-src https: data:',
  'font-src https: data:',
  'media-src https: data:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "object-src 'none'",
].join('; ');

const PREVIEW_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': HTML_PREVIEW_CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
} as const;

function errorResponse(message: string, status: number): NextResponse {
  return NextResponse.json(
    { error: message },
    { status, headers: { 'Cache-Control': 'no-store' } }
  );
}

function decodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function isSafeSegment(seg: string): boolean {
  if (!seg || seg === '.' || seg === '..') return false;
  if (seg.includes('/') || seg.includes('\\') || seg.includes('\0')) return false;
  if (UNSAFE_SEGMENT_RE.test(seg)) return false;
  return true;
}

export function createHtmlPreviewGetHandler(deps?: HtmlPreviewHandlerDeps) {
  return async function GET(
    _req: Request,
    context: { params: Promise<{ path: string[] }> }
  ): Promise<Response> {
    const resolved = await context.params;
    const rawSegments = resolved?.path;

    if (!Array.isArray(rawSegments) || rawSegments.length === 0) {
      return errorResponse('缺少 HTML 文件路径', 400);
    }

    const segments: string[] = [];
    for (const raw of rawSegments) {
      if (typeof raw !== 'string') return errorResponse('非法的 HTML 文件路径', 403);
      const decoded = decodeSegment(raw);
      if (decoded === null || !isSafeSegment(decoded)) {
        return errorResponse('拒绝访问：非法的 HTML 文件路径', 403);
      }
      segments.push(decoded);
    }

    const relPath = segments.join('/');
    if (!relPath.startsWith('sources/') || !HTML_EXT_RE.test(relPath)) {
      return errorResponse('未找到 HTML 原始资料', 404);
    }

    const manager = (deps?.getIndexManager ?? getIndexManager)();
    const safePath = resolveSafeKbFile(manager.kbRoot, relPath);
    if (!safePath) {
      return errorResponse('未找到 HTML 原始资料', 404);
    }

    let size: number;
    try {
      size = fs.statSync(safePath).size;
    } catch {
      return errorResponse('未找到 HTML 原始资料', 404);
    }
    if (size > MAX_HTML_BYTES) {
      return errorResponse('HTML 文件超过 5MB 上限，已拒绝预览', 413);
    }

    const docContext = manager.getDocContext(relPath);
    if (
      !docContext ||
      docContext.doc.kind !== 'html' ||
      docContext.doc.layer !== 'sources'
    ) {
      return errorResponse('未找到 HTML 原始资料', 404);
    }

    try {
      const file = fs.readFileSync(safePath);
      return new NextResponse(new Uint8Array(file), {
        status: 200,
        headers: PREVIEW_HEADERS,
      });
    } catch {
      return errorResponse('读取 HTML 原始资料失败', 500);
    }
  };
}