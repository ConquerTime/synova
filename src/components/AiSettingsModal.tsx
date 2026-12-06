'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, FolderOpen, RefreshCw, X } from 'lucide-react';
import { useKb } from './KbProvider';
import { buildLocalOpenUri, OPEN_MODE_META } from '@/lib/kb/ui-meta';
import { KbRootSettingsSection } from './KbRootSettingsSection';
import type { AiProviderKind, LocalOpenMode } from '@/lib/kb/types';

export function AiSettingsModal() {
  const {
    settingsOpen,
    setSettingsOpen,
    aiStatus,
    aiStatusError,
    refreshAiStatus,
    aiOverride,
    setAiOverride,
    openMode,
    setOpenMode,
  } = useKb();

  const [provider, setProvider] = useState<AiProviderKind>(
    aiOverride.provider ?? aiStatus?.activeProvider ?? 'openai-compatible'
  );
  const [baseURL, setBaseURL] = useState(aiOverride.baseURL ?? '');
  const [model, setModel] = useState(aiOverride.model ?? '');
  const [apiKey, setApiKey] = useState(aiOverride.apiKey ?? '');
  const [draftOpenMode, setDraftOpenMode] = useState<LocalOpenMode>(openMode);
  const [checkingEnv, setCheckingEnv] = useState(false);

  useEffect(() => {
    if (!settingsOpen) return;
    setProvider(aiOverride.provider ?? aiStatus?.activeProvider ?? 'openai-compatible');
    setBaseURL(aiOverride.baseURL ?? '');
    setModel(aiOverride.model ?? '');
    setApiKey(aiOverride.apiKey ?? '');
    setDraftOpenMode(openMode);
  }, [settingsOpen, aiOverride, aiStatus, openMode]);

  if (!settingsOpen) return null;

  const envConfigured = aiStatus?.providers[provider]?.configured ?? false;
  const envDefaults = aiStatus?.providers[provider];

  const handleRefreshEnv = async () => {
    setCheckingEnv(true);
    try {
      await refreshAiStatus();
    } finally {
      setCheckingEnv(false);
    }
  };

  const handleSave = () => {
    setOpenMode(draftOpenMode);
    setAiOverride({
      provider,
      baseURL: baseURL.trim() || undefined,
      model: model.trim() || undefined,
      apiKey: apiKey.trim() || undefined,
    });
    setSettingsOpen(false);
  };

  const handleClear = () => {
    setOpenMode(aiStatus?.defaultOpenMode ?? 'file');
    setAiOverride({});
    setBaseURL('');
    setModel('');
    setApiKey('');
    setSettingsOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--line-hairline)] px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              应用与模型设置
            </h2>
            <p className="text-xs text-[var(--ink-secondary)]">
              配置本地文档打开方式（Cursor / Orca / VS Code / file://）与 AI 抽测模型
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5 text-sm">
          <KbRootSettingsSection />

          {/* Section 1: Local File Open Mode */}
          <div className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
              <FolderOpen className="h-3.5 w-3.5 text-blue-600" />
              <span>本地文件打开方式</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['file', 'cursor', 'orca', 'vscode'] as const).map((modeKey) => {
                const meta = OPEN_MODE_META[modeKey];
                const active = draftOpenMode === modeKey;
                return (
                  <button
                    key={modeKey}
                    type="button"
                    onClick={() => setDraftOpenMode(modeKey)}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
                    }`}
                  >
                    <div className="font-medium">{meta.label}</div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--ink-secondary)]">
                      {meta.schemePrefix}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 truncate font-mono text-[11px] text-[var(--ink-secondary)]">
              示例 URI：{buildLocalOpenUri(draftOpenMode, '/path/to/kb/wiki/...')}
            </p>
          </div>

          {/* Section 2: AI Provider */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--ink-primary)]">
                AI 抽测 Provider 协议通道
              </label>
              <button
                type="button"
                disabled={checkingEnv}
                onClick={() => void handleRefreshEnv()}
                className="inline-flex items-center gap-1 rounded border border-[var(--line-hairline)] bg-white px-2 py-0.5 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
              >
                <RefreshCw className={`h-3 w-3 ${checkingEnv ? 'animate-spin' : ''}`} />
                <span>重新检测 .env.local</span>
              </button>
            </div>

            {aiStatusError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800 break-words">
                {aiStatusError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'openai-compatible', label: 'OpenAI 兼容中转' },
                  { id: 'anthropic', label: 'Anthropic (Claude)' },
                ] as const
              ).map((item) => {
                const active = provider === item.id;
                const configured = aiStatus?.providers[item.id]?.configured;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setProvider(item.id)}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-medium transition ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-[var(--line-hairline)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {configured ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[var(--ink-secondary)]">
              {envConfigured
                ? `已从 .env.local 检测到有效密钥（默认模型：${envDefaults?.model}）`
                : '服务端 .env.local 暂未检测到有效密钥，可在下方临时覆盖填写（仅保存在当前浏览器 localStorage）。'}
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
              Base URL（留空使用 .env.local 默认值）
            </label>
            <input
              type="text"
              value={baseURL}
              onChange={(e) => setBaseURL(e.target.value)}
              placeholder={envDefaults?.baseURL || 'https://api.openai.com/v1'}
              className="w-full rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 font-mono text-xs text-[var(--ink-primary)] focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
              模型 ID（留空使用 .env.local 默认值）
            </label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={envDefaults?.model || 'gpt-4o-mini'}
              className="w-full rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 font-mono text-xs text-[var(--ink-primary)] focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
              API Key（可选覆盖；已配置在 app/.env.local 则留空即可）
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={envConfigured ? '已由 .env.local 提供，留空即可' : 'sk-...'}
              className="w-full rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 font-mono text-xs text-[var(--ink-primary)] focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--line-hairline)] px-5 py-3">
          <button
            type="button"
            onClick={handleClear}
            className="text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          >
            恢复默认配置
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="rounded-lg border border-[var(--line-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
            >
              保存设置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
