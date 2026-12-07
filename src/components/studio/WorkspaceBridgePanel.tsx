'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  UploadCloud,
} from 'lucide-react';
import { openStudioWorkspace, syncStudioHandoff } from '@/lib/studio/client-api';
import { buildStoryboardHandoff } from '@/lib/studio/storyboard-handoff';
import {
  STUDIO_DRIFT_META,
  type DriftState,
  type PublishGateReport,
  type StoryboardHandoff,
  type StudioPacketSummary,
  type WorkspaceOpenApp,
  type WorkspaceStatus,
  type WorkspaceTarget,
} from '@/lib/studio/types';

export interface WorkspaceBridgePanelProps {
  packet: StudioPacketSummary;
  onWorkspaceSynced?: () => void | Promise<void>;
}

const TARGET_LABEL: Record<WorkspaceTarget, string> = {
  root: '作品根目录',
  video: 'video 动画工程',
  demo: 'demo 代码仓',
};

const OPEN_APPS: ReadonlyArray<{ id: WorkspaceOpenApp; label: string }> = [
  { id: 'finder', label: '文件管理器' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'vscode', label: 'VS Code' },
  { id: 'orca', label: 'Orca' },
];

export function WorkspaceBridgePanel({
  packet,
  onWorkspaceSynced,
}: WorkspaceBridgePanelProps) {
  const [liveStatus, setLiveStatus] = useState<WorkspaceStatus | null>(null);
  const [previewStoryboard, setPreviewStoryboard] = useState<StoryboardHandoff | null>(null);
  const [blockedInfo, setBlockedInfo] = useState<{
    error: string;
    gate?: PublishGateReport;
  } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [openingApp, setOpeningApp] = useState<WorkspaceOpenApp | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<WorkspaceTarget>(
    packet.workspace.tracks.includes('video') ? 'video' : 'root'
  );
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    setLiveStatus(null);
    setPreviewStoryboard(null);
    setBlockedInfo(null);
    setNotice('');
    setErrorMsg('');
    setCopied(false);
    setShowPreview(false);
    setSelectedTarget(packet.workspace.tracks.includes('video') ? 'video' : 'root');
  }, [packet.slug, packet.workspace.tracks]);

  const status = liveStatus ?? packet.workspaceStatus;
  const driftState: DriftState = status?.driftState ?? 'unmounted';
  const driftMeta = STUDIO_DRIFT_META[driftState];

  const gate1BlockCount =
    blockedInfo?.gate?.summary.gate1BlockCount ?? packet.gate?.summary.gate1BlockCount ?? 0;
  const hasGate1Block = gate1BlockCount > 0;

  const fallbackStoryboard = useMemo(() => {
    return previewStoryboard ?? buildStoryboardHandoff(packet);
  }, [packet, previewStoryboard]);

  const serializedStoryboard = useMemo(() => {
    return JSON.stringify(fallbackStoryboard, null, 2);
  }, [fallbackStoryboard]);

  const handleCopyStoryboard = async () => {
    setErrorMsg('');
    try {
      await navigator.clipboard.writeText(serializedStoryboard);
      setCopied(true);
      setNotice('已复制最新 storyboard.json 至剪贴板');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setShowPreview(true);
      setNotice('无法自动访问剪贴板，已展开下方 JSON 供手动复制');
    }
  };

  const handleInitAndSync = async () => {
    setSyncing(true);
    setNotice('');
    setErrorMsg('');
    setBlockedInfo(null);
    try {
      const res = await syncStudioHandoff(packet.slug, 'init_and_sync');
      if (res.blocked) {
        setBlockedInfo({
          error: res.error || 'Gate 1 存在阻断性敏感词或绝对路径，已拦截同步',
          gate: res.gate,
        });
        return;
      }
      if (res.unmounted) {
        if (res.workspaceStatus) setLiveStatus(res.workspaceStatus);
        if (res.storyboard) setPreviewStoryboard(res.storyboard);
        setNotice(
          res.error ||
            '本机未挂载外部工作区，已生成最新 storyboard.json 预览供一键复制。'
        );
        return;
      }
      if (res.workspaceStatus) setLiveStatus(res.workspaceStatus);
      if (res.storyboard) setPreviewStoryboard(res.storyboard);
      setNotice('已按 tracks 初始化外部目录并同步 .studio-handoff/storyboard.json');
      await onWorkspaceSynced?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '同步 storyboard.json 失败');
    } finally {
      setSyncing(false);
    }
  };

  const handleRefreshStatus = async () => {
    setRefreshing(true);
    setNotice('');
    setErrorMsg('');
    try {
      const res = await syncStudioHandoff(packet.slug, 'refresh');
      if (res.workspaceStatus) setLiveStatus(res.workspaceStatus);
      if (res.storyboard) setPreviewStoryboard(res.storyboard);
      setNotice('已完成按需探测外部工作区状态');
      await onWorkspaceSynced?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '探测外部工作区状态失败');
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenWorkspace = async (app: WorkspaceOpenApp) => {
    setOpeningApp(app);
    setNotice('');
    setErrorMsg('');
    try {
      const res = await openStudioWorkspace({
        slug: packet.slug,
        target: selectedTarget,
        app,
      });
      setNotice(`已通过 ${app} 打开外部目录：${res.resolvedLogicalPath}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `唤起 ${app} 失败`);
    } finally {
      setOpeningApp(null);
    }
  };

  const selectedTrackInfo = status?.tracks?.[selectedTarget];
  const canOpenSelectedTarget = Boolean(
    status?.mounted &&
      status?.sandboxSafe &&
      selectedTrackInfo?.exists &&
      !selectedTrackInfo?.sandboxError
  );

  return (
    <section className="space-y-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <HardDrive className="h-4 w-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              外部工作区桥接（.studio-handoff）
            </h3>
            <span
              className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${driftMeta.badgeClass}`}
            >
              {driftMeta.label}
            </span>
            <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
              subpath: {packet.workspace.subpath}
            </span>
            <span className="rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
              tracks: {packet.workspace.tracks.join(', ') || 'none'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--ink-secondary)]">
            {driftMeta.desc}
            {status?.scriptSourceHash && (
              <span className="ml-2 font-mono text-[10px]">
                脚本哈希: {status.scriptSourceHash.slice(0, 8)}
                {status.exportedSourceHash
                  ? ` · 外部已导出: ${status.exportedSourceHash.slice(0, 8)}`
                  : ''}
                {status.consumedSourceHash
                  ? ` · 成片已消费: ${status.consumedSourceHash.slice(0, 8)}`
                  : ''}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefreshStatus()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-white disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? '探测中' : '刷新状态'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyStoryboard()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-white"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
            )}
            <span>{copied ? '已复制 JSON' : '复制 storyboard.json'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleInitAndSync()}
            disabled={syncing || !packet.workspacePathValid}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <UploadCloud className="h-3.5 w-3.5" />
            <span>{syncing ? '同步中…' : '初始化 / 同步 storyboard.json'}</span>
          </button>
        </div>
      </div>

      {/* Sandbox Error Banner */}
      {(!packet.workspacePathValid || (status && !status.sandboxSafe)) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <div className="font-bold">外部沙箱安全校验拦截</div>
            <p className="mt-0.5 text-rose-800">
              {status?.sandboxError ||
                '00-brief.md 中的 workspace.subpath 包含非法路径或软链接越权，已拒绝一切仓外路径操作。'}
            </p>
          </div>
        </div>
      )}

      {/* Gate 1 Red-Light Block Banner */}
      {(hasGate1Block || blockedInfo) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div className="min-w-0 flex-1">
            <div className="font-bold">
              Gate 1 红灯阻断：禁止导出包含敏感词或本机路径的 storyboard.json（共 {gate1BlockCount} 项）
            </div>
            <p className="mt-0.5 text-rose-800">
              {blockedInfo?.error ||
                '请先前往「脱敏与口径安检门」处理所有红灯阻断项后，再执行外部工作区交接导出。'}
            </p>
          </div>
        </div>
      )}

      {/* Script Drift Yellow Alert */}
      {driftState === 'script-drifted' && (
        <div
          role="alert"
          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <div className="font-bold">
                脚本漂移告警：上游脚本已变更，外部动画工程数据落后
              </div>
              <p className="mt-0.5 font-mono text-[11px] text-amber-900">
                当前脚本哈希 {status?.scriptSourceHash.slice(0, 8)} ≠ 外部 storyboard.json{' '}
                {status?.exportedSourceHash?.slice(0, 8) ?? '未知'} · 请点击「初始化 / 同步
                storyboard.json」更新下游契约。
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Render Stale Notice */}
      {driftState === 'render-stale' && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <span className="font-semibold">外部动画渲染陈旧：</span>
            <code>render-manifest.json</code> 消费哈希（
            <code>{status?.consumedSourceHash?.slice(0, 8)}</code>）落后于当前{' '}
            <code>storyboard.json</code>（
            <code>{status?.exportedSourceHash?.slice(0, 8)}</code>）。
          </div>
        </div>
      )}

      {/* Unmounted Graceful Degradation Card */}
      {driftState === 'unmounted' && (
        <div className="space-y-2.5 rounded-lg border border-dashed border-slate-300 bg-[var(--bg-canvas)] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[var(--ink-primary)]">
              本机未挂载外部工作区（优雅降级模式）
            </div>
            <button
              type="button"
              onClick={() => void handleCopyStoryboard()}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:opacity-90"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? '已复制' : '一键复制 storyboard.json'}</span>
            </button>
          </div>
          <p className="leading-relaxed text-[var(--ink-secondary)]">
            {status?.configGuidance ||
              '未检测到可用的 .kb/studio-config.local.json。所有仓内功能（选题雷达、安检门、双轨分镜、提词排练、复制 storyboard.json）均 100% 正常工作。'}
          </p>
          {status?.configError && (
            <p className="font-mono text-[11px] text-amber-800">配置提示：{status.configError}</p>
          )}
          <div className="rounded-md bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-100">
            cp .kb/studio-config.example.json .kb/studio-config.local.json
          </div>
        </div>
      )}

      {/* Open External IDE / file manager controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink-secondary)]">
            <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>目标轨道</span>
          </span>
          {(['root', 'video', 'demo'] as const).map((t) => {
            const info = status?.tracks?.[t];
            const active = selectedTarget === t;
            const exists = Boolean(info?.exists);
            return (
              <button
                key={t}
                type="button"
                onClick={() => setSelectedTarget(t)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--line-hairline)] bg-white text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <span>{TARGET_LABEL[t]}</span>
                {info?.overridden && (
                  <span className="rounded bg-violet-100 px-1 py-0.2 font-mono text-[9px] text-violet-800">
                    override
                  </span>
                )}
                {status?.mounted && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      exists ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                    title={exists ? '目录已就绪' : '目录尚未创建'}
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[var(--ink-secondary)]">本地唤起：</span>
          {OPEN_APPS.map((app) => (
            <button
              key={app.id}
              type="button"
              disabled={!canOpenSelectedTarget || openingApp !== null}
              onClick={() => void handleOpenWorkspace(app.id)}
              title={
                canOpenSelectedTarget
                  ? `使用 ${app.label} 打开 ${selectedTrackInfo?.logicalPath ?? selectedTarget}`
                  : '请先挂载外部工作区并点击「初始化 / 同步 storyboard.json」'
              }
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)]/40 hover:text-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ExternalLink className="h-3 w-3" />
              <span>{openingApp === app.id ? '唤起中…' : app.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Feedback Banner & Collapsible storyboard.json Preview */}
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
        >
          {showPreview ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <span>查看待导出 storyboard.json 结构预览（{fallbackStoryboard.scenes.length} 幕）</span>
        </button>

        {showPreview && (
          <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-[#0f172a] p-3 font-mono text-[11px] leading-relaxed text-slate-100">
            <code>{serializedStoryboard}</code>
          </pre>
        )}
      </div>
    </section>
  );
}
