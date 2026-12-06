import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getIndexManager } from '@/lib/kb/index-manager';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import { buildLocalOpenUri } from '@/lib/kb/ui-meta';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const execFileAsync = promisify(execFile);

const OpenFileSchema = z.object({
  relPath: z.string().min(1),
  reveal: z.boolean().optional(),
  mode: z.enum(['file', 'cursor', 'orca', 'vscode']).optional().default('file'),
});

const APP_BUNDLE_NAME: Record<'cursor' | 'orca' | 'vscode', string> = {
  cursor: 'Cursor',
  orca: 'Orca',
  vscode: 'Visual Studio Code',
};

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  const parsed = OpenFileSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: '缺少有效 relPath 或 mode 参数' }, { status: 400 });
  }

  const manager = getIndexManager();
  const safePath = resolveSafeKbFile(manager.kbRoot, parsed.data.relPath);
  if (!safePath) {
    return NextResponse.json(
      { error: '拒绝访问：路径不存在或越出知识库根目录' },
      { status: 403 }
    );
  }

  const { mode, reveal } = parsed.data;
  const uri = buildLocalOpenUri(mode, safePath);

  try {
    let args: string[];
    if (reveal) {
      args = ['-R', safePath];
    } else if (mode === 'file') {
      args = [safePath];
    } else {
      args = ['-a', APP_BUNDLE_NAME[mode], safePath];
    }
    await execFileAsync('open', args);
    return NextResponse.json({ ok: true, mode, uri });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `本地打开失败: ${msg}`, mode, uri },
      { status: 500 }
    );
  }
}
