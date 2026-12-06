'use client';

import { useState } from 'react';
import { AlertCircle, CheckCircle2, FolderCog, Loader2, Plus } from 'lucide-react';
import { useKb } from './KbProvider';
import { BrowsePathButton } from './BrowsePathButton';
import type { KbRootSource } from '@/lib/kb/kb-settings-types';

const SOURCE_LABEL: Record<KbRootSource, string> = {
  env: '环境变量 KB_ROOT',
  config: '用户配置',
  default: '默认路径',
};

export function KbRootSettingsSection() {
  const { kbSettings, kbSettingsError, setKbRoot, refreshKbSettings } = useKb();
  const [mode, setMode] = useState<'idle' | 'use' | 'create'>('idle');
  const [path, setPath] = useState('');
  const [name, setName] = useState('synova-kb');
  const [gitInit, setGitInit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const locked = kbSettings?.source === 'env';

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await setKbRoot(
        mode === 'create'
          ? { path: path.trim(), mode: 'create', name: name.trim(), gitInit }
          : { path: path.trim(), mode: 'use' }
      );
      window.location.assign('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换知识库失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
          <FolderCog className="h-3.5 w-3.5 text-blue-600" />
          <span>知识库目录</span>
        </div>
        <button
          type="button"
          onClick={() => void refreshKbSettings()}
          className="text-[11px] text-[var(--ink-secondary)] underline-offset-2 hover:underline"
        >
          重新检测
        </button>
      </div>

      {!kbSettings ? (
        <p className="text-xs text-[var(--ink-secondary)]">
          正在读取知识库配置…
        </p>
      ) : (
        <div className="space-y-2 text-xs">
          <div className="flex items-start gap-2">
            {kbSettings.valid ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            )}
            <div className="min-w-0 flex-1">
              <div className="break-all font-mono text-[11px] text-[var(--ink-primary)]">
                {kbSettings.kbRoot}
              </div>
              <div className="mt-1 text-[11px] text-[var(--ink-secondary)]">
                来源：{SOURCE_LABEL[kbSettings.source]} ·{' '}
                {kbSettings.valid ? '有效知识库' : '缺少四层目录'}
              </div>
              {locked && (
                <div className="mt-1 text-[11px] text-amber-700">
                  KB_ROOT 环境变量优先，界面只读；修改环境变量后重启 App。
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(['sources', 'wiki', 'self', 'spaces'] as const).map((layer) => (
              <span
                key={layer}
                className={`rounded px-1.5 py-0.5 font-mono ${
                  kbSettings.layers[layer]
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                {layer}
              </span>
            ))}
          </div>

          {!locked && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'use' ? 'idle' : 'use');
                  setPath(kbSettings.kbRoot);
                  setError('');
                }}
                className="rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1 text-[11px] text-[var(--ink-primary)]"
              >
                更换目录
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'create' ? 'idle' : 'create');
                  setPath(mode === 'create' ? '' : '~/Documents');
                  setError('');
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1 text-[11px] text-[var(--ink-primary)]"
              >
                <Plus className="h-3 w-3" />
                新建知识库
              </button>
            </div>
          )}

          {mode !== 'idle' && !locked && (
            <div className="space-y-2 rounded-md border border-[var(--line-hairline)] bg-white p-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--ink-secondary)]">
                  {mode === 'create' ? '父目录' : '知识库绝对路径'}
                </span>
                <div className="flex gap-2">
                  <input
                    value={path}
                    onChange={(event) => setPath(event.target.value)}
                    placeholder={mode === 'create' ? '~/Documents' : '/path/to/kb'}
                    className="min-w-0 flex-1 rounded border border-[var(--line-hairline)] px-2 py-1.5 font-mono text-[11px] text-[var(--ink-primary)] outline-none focus:border-blue-500"
                  />
                  <BrowsePathButton
                    onPicked={(picked) => {
                      setPath(picked);
                      setError('');
                    }}
                    onError={setError}
                  />
                </div>
              </label>
              {mode === 'create' && (
                <>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--ink-secondary)]">名称</span>
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      className="w-full rounded border border-[var(--line-hairline)] px-2 py-1.5 font-mono text-[11px] text-[var(--ink-primary)] outline-none focus:border-blue-500"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-[11px] text-[var(--ink-secondary)]">
                    <input
                      type="checkbox"
                      checked={gitInit}
                      onChange={(event) => setGitInit(event.target.checked)}
                    />
                    同时初始化 Git 仓库（可选）
                  </label>
                </>
              )}
              {(error || kbSettingsError) && (
                <p className="flex items-center gap-1 text-[11px] text-red-700">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  {error || kbSettingsError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMode('idle')}
                  className="rounded-md px-2.5 py-1 text-[11px] text-[var(--ink-secondary)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void submit()}
                  disabled={busy || !path.trim()}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--ink-primary)] px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-40"
                >
                  {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                  {mode === 'create' ? '创建并启用' : '切换'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
