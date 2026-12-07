import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getIndexManager } from '@/lib/kb/index-manager';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import { buildLocalOpenCommand, describeOpenFailure } from '@/lib/kb/platform-open';
import { buildLocalOpenUri } from '@/lib/kb/ui-meta';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const execFileAsync = promisify(execFile);

const OpenFileSchema = z.object({
  relPath: z.string().min(1),
  reveal: z.boolean().optional(),
  mode: z.enum(['file', 'cursor', 'orca', 'vscode']).optional().default('file'),
});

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
  const command = buildLocalOpenCommand(process.platform, mode, safePath, { reveal });

  try {
    await execFileAsync(command.command, command.args);
    return NextResponse.json({ ok: true, mode, uri });
  } catch (err) {
    return NextResponse.json(
      {
        error: `本地打开失败: ${describeOpenFailure(command, err)}`,
        mode,
        uri,
        platform: process.platform,
      },
      { status: 500 }
    );
  }
}
