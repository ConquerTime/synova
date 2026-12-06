import crypto from 'node:crypto';
import fs from 'node:fs';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  applyMarkdownFormatFixes,
  checkMarkdownFormat,
} from '@/lib/kb/format-checker';
import { getIndexManager, type KbIndexManager } from '@/lib/kb/index-manager';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FormatFixBodySchema = z.object({
  docId: z.string().min(1),
  ruleIds: z
    .array(z.enum(['broken-bold', 'code-block-escape']))
    .min(1)
    .optional(),
  expectedHash: z.string().min(1).optional(),
});

function normalizeDocId(rawId: string): string {
  let docId = rawId.trim();
  try {
    docId = decodeURIComponent(docId);
  } catch {
    // keep rawId if malformed URI sequence
  }
  return docId.replace(/\.md$/i, '');
}

function hashContent(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 16);
}

function resolveDocumentFile(
  manager: KbIndexManager,
  rawId: string
):
  | {
      ok: true;
      docId: string;
      relPath: string;
      title: string;
      safePath: string;
    }
  | { ok: false; response: NextResponse } {
  const docId = normalizeDocId(rawId);
  const ctx = manager.getDocContext(docId);
  if (!ctx) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `未找到文档: ${docId}` },
        { status: 404 }
      ),
    };
  }

  const safePath = resolveSafeKbFile(manager.kbRoot, ctx.doc.relPath);
  if (!safePath || !safePath.toLowerCase().endsWith('.md')) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: '拒绝访问：路径不存在或越出知识库根目录' },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    docId: ctx.doc.id,
    relPath: ctx.doc.relPath,
    title: ctx.doc.title,
    safePath,
  };
}

export async function GET(req: NextRequest) {
  const rawId = req.nextUrl.searchParams.get('id')?.trim();
  if (!rawId) {
    return NextResponse.json({ error: '缺少参数 id' }, { status: 400 });
  }

  const manager = getIndexManager();
  const resolved = resolveDocumentFile(manager, rawId);
  if (!resolved.ok) return resolved.response;

  let rawContent: string;
  try {
    rawContent = fs.readFileSync(/*turbopackIgnore: true*/ resolved.safePath, 'utf8');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `读取文档失败: ${msg}` },
      { status: 500 }
    );
  }

  const report = checkMarkdownFormat(rawContent);
  return NextResponse.json({
    docId: resolved.docId,
    relPath: resolved.relPath,
    title: resolved.title,
    contentHash: hashContent(rawContent),
    ...report,
  });
}

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = FormatFixBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: '参数校验失败', issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const manager = getIndexManager();
  const resolved = resolveDocumentFile(manager, parsed.data.docId);
  if (!resolved.ok) return resolved.response;

  let rawContent: string;
  try {
    rawContent = fs.readFileSync(/*turbopackIgnore: true*/ resolved.safePath, 'utf8');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `读取文档失败: ${msg}` },
      { status: 500 }
    );
  }

  if (
    parsed.data.expectedHash &&
    parsed.data.expectedHash !== hashContent(rawContent)
  ) {
    return NextResponse.json(
      { error: '文档内容在检查后已发生变化，请重新执行格式检查' },
      { status: 409 }
    );
  }

  const result = applyMarkdownFormatFixes(rawContent, parsed.data.ruleIds);
  if (!result.hasChanges) {
    return NextResponse.json({
      ok: true,
      changed: false,
      fixedIssues: 0,
      fixedLines: 0,
      appliedRuleIds: result.appliedRuleIds,
    });
  }

  const tmpPath = `${resolved.safePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(/*turbopackIgnore: true*/ tmpPath, result.fixedContent, 'utf8');
    fs.renameSync(/*turbopackIgnore: true*/ tmpPath, resolved.safePath);
  } catch (err) {
    try {
      if (fs.existsSync(/*turbopackIgnore: true*/ tmpPath)) {
        fs.unlinkSync(/*turbopackIgnore: true*/ tmpPath);
      }
    } catch {
      // ignore cleanup error
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `写入修正内容失败: ${msg}` },
      { status: 500 }
    );
  }

  manager.rebuild();

  return NextResponse.json({
    ok: true,
    changed: true,
    fixedIssues: result.totalIssues,
    fixedLines: result.totalAffectedLines,
    appliedRuleIds: result.appliedRuleIds,
  });
}
