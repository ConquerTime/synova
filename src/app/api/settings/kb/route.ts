import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import {
  createKbFromTemplate,
  getKbSettingsPayload,
  toKbSettingsError,
  validateKbRoot,
} from '@/lib/kb/kb-root-resolver';
import { isKbSwitchBusy, switchKbRoot } from '@/lib/kb/runtime-switch';
import type { KbSettingsErrorCode, KbSettingsRequest } from '@/lib/kb/kb-settings-types';
import { expandTilde } from '@/lib/kb/user-config';
import { isSameOriginRequest } from '@/lib/kb/same-origin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const STATUS: Record<KbSettingsErrorCode, number> = {
  not_found: 404,
  not_dir: 400,
  no_permission: 403,
  not_kb: 400,
  busy: 423,
  env_locked: 409,
};

function errorResponse(code: KbSettingsErrorCode, message: string) {
  return NextResponse.json(toKbSettingsError(code, message), {
    status: STATUS[code],
  });
}

export async function GET() {
  return NextResponse.json(getKbSettingsPayload());
}

function resolveCreateTarget(input: string, name: string | undefined): {
  target?: string;
  error?: { code: KbSettingsErrorCode; message: string };
} {
  const parentRaw = input.trim();
  if (!parentRaw || !path.isAbsolute(expandTilde(parentRaw))) {
    return { error: { code: 'not_found', message: '请使用绝对路径' } };
  }
  const parent = path.resolve(expandTilde(parentRaw));
  const kbName = (name ?? 'synova-kb').trim();
  if (!kbName || kbName === '.' || kbName === '..' || /[/\\]/.test(kbName)) {
    return { error: { code: 'not_found', message: '知识库名称不合法' } };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(parent);
  } catch {
    return { error: { code: 'not_found', message: '父目录不存在' } };
  }
  if (!stat.isDirectory()) {
    return { error: { code: 'not_dir', message: '父路径不是目录' } };
  }
  return { target: path.join(parent, kbName) };
}

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'forbidden', message: '仅允许同源请求' },
      { status: 403 }
    );
  }

  let body: Partial<KbSettingsRequest>;
  try {
    body = (await req.json()) as Partial<KbSettingsRequest>;
  } catch {
    return errorResponse('not_found', '请求体不是合法 JSON');
  }

  if (process.env.KB_ROOT?.trim()) {
    return errorResponse('env_locked', 'KB_ROOT 环境变量优先，界面无法修改');
  }
  if (isKbSwitchBusy()) {
    return errorResponse('busy', '有写入或切换正在进行，请稍后重试');
  }

  const inputPath = typeof body.path === 'string' ? body.path.trim() : '';
  const mode = body.mode === 'create' ? 'create' : 'use';

  if (mode === 'use') {
    const validation = validateKbRoot(inputPath);
    if (!validation.ok) {
      return errorResponse(validation.code, validation.message);
    }
    const switched = await switchKbRoot(validation.kbRoot);
    if (!switched.ok) {
      return errorResponse(switched.error!.error, switched.error!.message);
    }
    return NextResponse.json({ settings: getKbSettingsPayload() });
  }

  const resolved = resolveCreateTarget(inputPath, body.name);
  if (resolved.error) {
    return errorResponse(resolved.error.code, resolved.error.message);
  }
  const target = resolved.target!;
  if (fs.existsSync(target)) {
    return errorResponse('not_kb', '目标目录已存在，请选择其他名称');
  }

  const created = createKbFromTemplate(target, { gitInit: body.gitInit === true });
  if (created) {
    return errorResponse(created.error, created.message);
  }

  const switched = await switchKbRoot(target);
  if (!switched.ok) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch {
      // best effort cleanup of a newly created directory
    }
    return errorResponse(switched.error!.error, switched.error!.message);
  }
  return NextResponse.json({ settings: getKbSettingsPayload() });
}
