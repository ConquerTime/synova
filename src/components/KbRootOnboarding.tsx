'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, FolderOpen, Loader2, Plus, X } from 'lucide-react';
import { useKb } from './KbProvider';
import { BrowsePathButton } from './BrowsePathButton';

const SKIP_KEY = 'second-brain-kb-onboarding-skipped';

export function KbRootOnboarding() {
  const { kbSettings, kbSettingsError, setKbRoot, refreshKbSettings } = useKb();
  const [dismissed, setDismissed] = useState(false);
  const [mode, setMode] = useState<'use' | 'create'>('use');
  const [path, setPath] = useState('');
  const [name, setName] = useState('synova-kb');
  const [gitInit, setGitInit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(SKIP_KEY) === '1');
    } catch {
      setDismissed(false);
    }
  }, []);

  useEffect(() => {
    if (kbSettings?.valid) setDismissed(true);
  }, [kbSettings?.valid]);

  if (!kbSettings || kbSettings.valid || dismissed) return null;

  const locked = kbSettings.source === 'env';

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await setKbRoot(
        mode === 'use'
          ? { path: path.trim(), mode: 'use' }
          : { path: path.trim(), mode: 'create', name: name.trim(), gitInit }
      );
      window.location.assign('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : '配置知识库失败');
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    try {
      window.sessionStorage.setItem(SKIP_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setDismissed(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-xl">
        <div className="flex items-start justify-between border-b border-[var(--line-hairline)] px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              选择知识库目录
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              还没有可用的知识库。选择一个已有的四层 KB，或用模板新建一个。
            </p>
          </div>
          <button
            type="button"
            onClick={skip}
            className="rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
            aria-label="跳过"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-sm">
          {locked && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              当前由环境变量 KB_ROOT 指定；请在启动 App 前修改环境变量并重启。
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode('use')}
              className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium ${
                mode === 'use'
                  ? 'border-blue-600 bg-blue-50 text-blue-900'
                  : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
              }`}
            >
              选择已有目录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('create');
                if (!path.trim()) setPath('~/Documents');
              }}
              className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium ${
                mode === 'create'
                  ? 'border-blue-600 bg-blue-50 text-blue-900'
                  : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
              }`}
            >
              用模板新建
            </button>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[var(--ink-primary)]">
              {mode === 'use' ? '知识库绝对路径' : '父目录'}
            </span>
            <div className="flex gap-2">
              <input
                value={path}
                disabled={locked}
                onChange={(event) => setPath(event.target.value)}
                placeholder={mode === 'use' ? '/path/to/kb' : '~/Documents'}
                className="min-w-0 flex-1 rounded-md border border-[var(--line-hairline)] bg-white px-3 py-2 font-mono text-xs text-[var(--ink-primary)] outline-none focus:border-blue-500"
              />
              <BrowsePathButton
                disabled={locked}
                onPicked={setPath}
                onError={setError}
              />
            </div>
          </label>

          {mode === 'create' && (
            <>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--ink-primary)]">名称</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="w-full rounded-md border border-[var(--line-hairline)] bg-white px-3 py-2 font-mono text-xs text-[var(--ink-primary)] outline-none focus:border-blue-500"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={gitInit}
                  onChange={(event) => setGitInit(event.target.checked)}
                />
                同时初始化 Git 仓库（可选）
              </label>
            </>
          )}

          {kbSettingsError && (
            <p className="flex items-center gap-1.5 text-xs text-red-700">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {kbSettingsError}
            </p>
          )}
          {error && (
            <p className="flex items-center gap-1.5 text-xs text-red-700">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={skip}
              className="text-xs text-[var(--ink-secondary)] underline-offset-2 hover:underline"
            >
              跳过，本次会话稍后配置
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void refreshKbSettings()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--line-hairline)] px-3 py-1.5 text-xs text-[var(--ink-secondary)]"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                重新检测
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={locked || busy || !path.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--ink-primary)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : mode === 'create' ? (
                  <Plus className="h-3.5 w-3.5" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5" />
                )}
                {mode === 'create' ? '创建并启用' : '使用此目录'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
