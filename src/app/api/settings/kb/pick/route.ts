import { NextResponse } from 'next/server';
import { pickDirectory, type PickerErrorCode } from '@/lib/kb/directory-picker';
import { isSameOriginRequest } from '@/lib/kb/same-origin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const STATUS: Record<PickerErrorCode, number> = {
  picker_unavailable: 501,
  picker_failed: 500,
  picker_timeout: 504,
  picker_busy: 423,
};

function errorResponse(code: PickerErrorCode) {
  const message: Record<PickerErrorCode, string> = {
    picker_unavailable: '当前系统没有可用的目录选择器',
    picker_failed: '目录选择器执行失败',
    picker_timeout: '目录选择超时，请重试',
    picker_busy: '目录选择器正在使用，请稍后重试',
  };
  return NextResponse.json({ error: code, message: message[code] }, {
    status: STATUS[code],
  });
}

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'forbidden', message: '仅允许同源请求' },
      { status: 403 }
    );
  }

  const result = await pickDirectory();
  if ('error' in result) return errorResponse(result.error);
  if ('cancelled' in result) {
    return NextResponse.json({ cancelled: true });
  }
  return NextResponse.json({ path: result.path });
}
