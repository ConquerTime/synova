'use client';

import { useState } from 'react';
import { FolderOpen, Loader2 } from 'lucide-react';

export function BrowsePathButton({
  onPicked,
  onError,
  disabled = false,
}: {
  onPicked: (path: string) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);

  const browse = async () => {
    setBusy(true);
    onError('');
    try {
      const res = await fetch('/api/settings/kb/pick', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        path?: string;
        cancelled?: boolean;
        message?: string;
      };
      if (!res.ok) {
        onError(data.message || '目录选择器不可用');
        return;
      }
      if (data.cancelled) return;
      if (data.path) onPicked(data.path);
    } catch {
      onError('目录选择器请求失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void browse()}
      disabled={disabled || busy}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)] disabled:opacity-40"
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <FolderOpen className="h-3.5 w-3.5" />
      )}
      浏览…
    </button>
  );
}
