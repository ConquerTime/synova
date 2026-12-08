'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  FileCheck2,
  FileCode2,
  FolderOpen,
  FolderSearch,
  Maximize2,
  MoreHorizontal,
  RefreshCw,
  X,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { FormatCheckModal } from '@/components/FormatCheckModal';
import { AiRecallPanel } from '@/components/AiRecallPanel';
import { ContextDrawer } from '@/components/ContextDrawer';
import { DocMetaPanel } from './DocMetaPanel';
import { DocReaderBody } from './DocReaderBody';
import { DocReviewBar } from './DocReviewBar';
import { DocStudyModeBar } from './DocStudyModeBar';
import { HtmlDocPreview } from './HtmlDocPreview';
import { useDocDetail } from './useDocDetail';
import { useReadingProgress } from './useReadingProgress';
import { resolveDocDetailPhase } from '@/lib/kb/doc-detail-phase';
import { buildStudyHref, normalizeStudyMode } from '@/lib/kb/study-mode';
import { reconcileWeakSpots } from '@/lib/kb/weak-spots';
import {
  buildLocalOpenUri,
  docHref,
  LAYER_META,
  MASTERY_META,
  OPEN_MODE_META,
  STATUS_META,
} from '@/lib/kb/ui-meta';
import type {
  DocStatus,
  DocTab,
  FsrsRatingKey,
  KbDocSummary,
  MasteryLevel,
  StudyMode,
  WeakSpotMarkInput,
} from '@/lib/kb/types';

const TABS: ReadonlyArray<{ id: DocTab; label: string }> = [
  { id: 'read', label: '阅读' },
  { id: 'meta', label: '概要' },
  { id: 'context', label: '脉络' },
  { id: 'ai', label: 'AI 抽测' },
];

const ICON_BUTTON =
  'inline-flex items-center justify-center rounded-md border border-[var(--line-hairline)] bg-white p-1.5 text-[var(--ink-secondary)] transition hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)] disabled:cursor-not-allowed disabled:opacity-40';

function DocPanelSkeleton() {
  return (
    <div className="space-y-4 p-4">
      <div className="h-5 w-1/2 animate-pulse rounded bg-slate-100" />
      <div className="h-8 w-2/3 animate-pulse rounded-lg bg-slate-100" />
      <div className="space-y-2 pt-2">
        <div className="h-3.5 w-full animate-pulse rounded bg-slate-100" />
        <div className="h-3.5 w-11/12 animate-pulse rounded bg-slate-100" />
        <div className="h-3.5 w-4/5 animate-pulse rounded bg-slate-100" />
        <div className="h-3.5 w-full animate-pulse rounded bg-slate-100" />
      </div>
      <div className="h-40 animate-pulse rounded-xl bg-slate-50" />
      <div className="space-y-2">
        <div className="h-3.5 w-5/6 animate-pulse rounded bg-slate-100" />
        <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-100" />
      </div>
    </div>
  );
}

function DocPanelError({
  docId,
  message,
  onRetry,
  onClose,
}: {
  docId: string;
  message: string;
  onRetry: () => void;
  onClose: () => void;
}) {
  return (
    <div className="p-4">
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <div className="font-semibold">无法打开文档：{docId}</div>
        <p className="mt-1 text-xs">{message}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-800 hover:bg-red-100"
          >
            <RefreshCw className="h-3 w-3" />
            <span>重试</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-800 hover:bg-red-100"
          >
            返回概览
          </button>
          <Link
            href={docHref(docId)}
            className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-800 hover:bg-red-100"
          >
            去 /doc 打开
          </Link>
        </div>
      </div>
    </div>
  );
}

export interface DocWorkbenchPanelProps {
  docId: string;
  summary?: KbDocSummary;
  initialMastery?: MasteryLevel;
  isFilteredOut: boolean;
  tab: DocTab;
  onTabChange: (tab: DocTab) => void;
  studyMode: StudyMode;
  onStudyModeChange: (mode: StudyMode) => void;
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  onNavigateDoc: (docId: string) => void;
}

export function DocWorkbenchPanel({
  docId,
  summary,
  initialMastery,
  isFilteredOut,
  tab,
  onTabChange,
  studyMode,
  onStudyModeChange,
  canGoBack,
  onBack,
  onClose,
  onNavigateDoc,
}: DocWorkbenchPanelProps) {
  const {
    corpus,
    rateDoc,
    setDocStatus,
    markWeakSpot,
    resolveWeakSpot,
    cleanupWeakSpots,
    openLocalFile,
    openMode,
    refreshCorpus,
  } = useKb();
  const { data, refreshing, error, settled, refresh } = useDocDetail(docId);
  const phase = resolveDocDetailPhase({
    docId,
    hasData: Boolean(data),
    settled,
    error,
  });

  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingNotice, setRatingNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [formatCheckOpen, setFormatCheckOpen] = useState(false);
  const [modeNotice, setModeNotice] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState<'path' | 'uri' | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const existingDocIds = useMemo(
    () => new Set((corpus?.docs ?? []).map((doc) => doc.id)),
    [corpus]
  );

  const docMeta = data?.doc ?? summary ?? null;
  const isHtml = docMeta?.kind === 'html';
  const title = docMeta?.title ?? docId;
  const layerMeta = docMeta ? LAYER_META[docMeta.layer] : null;
  const statusMeta = docMeta ? STATUS_META[docMeta.status] : null;
  const mastery = data?.reviewRecord?.mastery ?? initialMastery ?? 'untested';
  const masteryMeta = MASTERY_META[mastery];
  const dueDate = data?.reviewRecord?.dueDate;
  const tabs = isHtml ? TABS.filter((item) => item.id !== 'ai') : TABS;
  const fullscreenHref = isHtml
    ? docHref(docId)
    : buildStudyHref(docId, studyMode);

  useEffect(() => {
    setFormatCheckOpen(false);
    setMenuOpen(false);
  }, [docId]);

  useEffect(() => {
    if (!modeNotice) return;
    const timer = window.setTimeout(() => setModeNotice(''), 3200);
    return () => window.clearTimeout(timer);
  }, [modeNotice]);

  useEffect(() => {
    if (!actionError) return;
    const timer = window.setTimeout(() => setActionError(''), 4000);
    return () => window.clearTimeout(timer);
  }, [actionError]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [menuOpen]);

  useReadingProgress({
    docId,
    enabled: !isHtml && tab === 'read' && studyMode === 'read' && data?.doc.id === docId,
    contentRootRef: contentRef,
    scrollContainerRef: scrollRef,
  });

  // 切到非原文视图时回到顶部；切回原文由 useReadingProgress 恢复上次位置。
  useEffect(() => {
    if (tab === 'read' && studyMode === 'read') return;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [tab, studyMode]);

  // Mode fallback: the chosen mode survives document switches only when the
  // target document actually has the matching content.
  useEffect(() => {
    if (isHtml) {
      if (studyMode !== 'read') {
        onStudyModeChange('read');
        setModeNotice('HTML 原始资料仅支持原文预览');
      }
      if (tab === 'ai') {
        onTabChange('read');
      }
      return;
    }
    if (!data) return;
    const normalized = normalizeStudyMode(data.doc, studyMode);
    if (normalized === studyMode) return;
    onStudyModeChange(normalized);
    setModeNotice('当前文档没有该模式的内容，已切回原文');
  }, [data, isHtml, studyMode, tab, onStudyModeChange, onTabChange]);

  const handleTabChange = (next: DocTab) => {
    if (next === tab) return;
    onTabChange(next);
  };

  const handleModeChange = (next: StudyMode) => {
    if (next === studyMode) return;
    onStudyModeChange(next);
  };

  const handleCopy = async (kind: 'path' | 'uri') => {
    if (!docMeta) return;
    const text =
      kind === 'path'
        ? docMeta.relPath
        : buildLocalOpenUri(openMode, docMeta.fileUri);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setActionError('复制失败，请检查浏览器剪贴板权限');
    }
  };

  const handleRate = async (rating: FsrsRatingKey) => {
    if (!data) return;
    setRatingBusy(true);
    setRatingNotice('');
    try {
      await rateDoc(data.doc.id, rating);
      await refresh();
      setRatingNotice('已记录本次自测并更新 FSRS 排期');
      window.setTimeout(() => setRatingNotice(''), 3000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '记录复习失败');
    } finally {
      setRatingBusy(false);
    }
  };

  const handleStatusChange = async (status: DocStatus) => {
    if (!data) return;
    try {
      await setDocStatus(data.doc.id, status);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '更新消化阶段失败');
    }
  };

  const handleRetry = useCallback(() => {
    void refresh();
  }, [refresh]);

  const handleMarkWeakSpot = async (input: WeakSpotMarkInput) => {
    if (!data) return;
    try {
      await markWeakSpot(data.doc.id, input);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '标记卡壳失败');
    }
  };

  const handleResolveWeakSpot = async (key: string) => {
    if (!data) return;
    try {
      await resolveWeakSpot(data.doc.id, key, 'manual');
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '消红失败');
    }
  };

  const handleCleanupWeakSpots = async (keys: string[]) => {
    if (!data) return;
    try {
      await cleanupWeakSpots(data.doc.id, keys);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '清理卡壳项失败');
    }
  };

  const activeWeakSpotCount = data
    ? reconcileWeakSpots(
        data.doc.headingGroups,
        data.doc.mermaidBlocks,
        data.reviewRecord?.weakSpots
      ).matched.length
    : 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-surface)]">
      <header className="shrink-0 border-b border-[var(--line-hairline)] bg-[var(--bg-surface)]">
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
          {canGoBack && (
            <button
              type="button"
              onClick={onBack}
              title="返回上一篇文档"
              aria-label="返回上一篇文档"
              className={ICON_BUTTON}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}

          <h2
            className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight text-[var(--ink-primary)]"
            title={title}
          >
            {title}
          </h2>

          <div className="flex shrink-0 items-center gap-1">
            <Link
              href={fullscreenHref}
              title="在 /doc 全屏阅读"
              aria-label="在 /doc 全屏阅读"
              className={ICON_BUTTON}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => {
                if (docMeta) {
                  void openLocalFile(docMeta.relPath, { mode: openMode });
                }
              }}
              disabled={!docMeta}
              title={docMeta ? `用 ${OPEN_MODE_META[openMode].shortLabel} 打开` : '本地打开'}
              aria-label="本地打开"
              className={ICON_BUTTON}
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
            {!isHtml && (
              <button
                type="button"
                onClick={() => setFormatCheckOpen(true)}
                disabled={!data}
                title="格式检查"
                aria-label="格式检查"
                className={ICON_BUTTON}
              >
                <FileCheck2 className="h-3.5 w-3.5" />
              </button>
            )}

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                disabled={!docMeta}
                title="更多操作"
                aria-label="更多操作"
                aria-expanded={menuOpen}
                className={ICON_BUTTON}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              {menuOpen && docMeta && (
                <div className="absolute right-0 top-full z-30 mt-1 w-44 overflow-hidden rounded-lg border border-[var(--line-hairline)] bg-white py-1 text-xs shadow-lg">
                  <button
                    type="button"
                    onClick={() => void handleCopy('path')}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                  >
                    {copied === 'path' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copied === 'path' ? '已复制相对路径' : '复制相对路径'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy('uri')}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                  >
                    {copied === 'uri' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copied === 'uri' ? '已复制 URI' : '复制文件 URI'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void openLocalFile(docMeta.relPath, { reveal: true });
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                  >
                    <FolderSearch className="h-3.5 w-3.5" />
                    <span>在文件管理器中显示</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              title="关闭阅读面板"
              aria-label="关闭阅读面板"
              className={ICON_BUTTON}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--line-hairline)] px-4 py-2">
          <div
            className="inline-flex shrink-0 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1 text-xs font-medium"
            role="tablist"
            aria-label="文档面板"
          >
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTabChange(item.id)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    active
                      ? 'bg-white text-[var(--ink-primary)] shadow-2xs'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 text-[11px]">
            {layerMeta && (
              <span
                className={`whitespace-nowrap rounded border px-1.5 py-0.5 font-medium ${layerMeta.badgeClass}`}
              >
                {layerMeta.shortLabel}
              </span>
            )}
            {docMeta && (
              <span className="whitespace-nowrap rounded border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[var(--ink-secondary)]">
                {docMeta.domain}
              </span>
            )}
            {!isHtml && statusMeta && (
              <span
                className={`whitespace-nowrap rounded border px-1.5 py-0.5 font-medium ${statusMeta.className}`}
              >
                {statusMeta.label}
              </span>
            )}
            {isHtml ? (
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700">
                <FileCode2 className="h-3 w-3" />
                <span>HTML 原始资料</span>
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 font-medium ${masteryMeta.badgeClass}`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: masteryMeta.dotColor }}
                />
                <span>{masteryMeta.label}</span>
                {dueDate && (
                  <span className="font-mono opacity-80">· 到期 {dueDate}</span>
                )}
              </span>
            )}
          </div>
        </div>
      </header>

      {isFilteredOut && docMeta && (
        <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>当前文档不在顶部筛选范围内，正通过关联跳转预览。</span>
        </div>
      )}

      {(modeNotice || actionError) && (
        <div className="shrink-0 space-y-1 border-b border-[var(--line-hairline)] px-4 py-2">
          {modeNotice && (
            <div className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs text-blue-800">
              {modeNotice}
            </div>
          )}
          {actionError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
              {actionError}
            </div>
          )}
        </div>
      )}

      {error && data && (
        <div className="shrink-0 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
          刷新失败：{error}
        </div>
      )}

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {phase === 'idle' || phase === 'loading' ? (
          <DocPanelSkeleton />
        ) : phase === 'error' ? (
          <DocPanelError
            docId={docId}
            message={error || '未知错误'}
            onRetry={handleRetry}
            onClose={onClose}
          />
        ) : data ? (
          <>
            {tab === 'read' &&
              (isHtml ? (
                <div className="h-full min-h-0">
                  <HtmlDocPreview doc={data.doc} chromeless />
                </div>
              ) : (
                <>
                  <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--line-hairline)] bg-[var(--bg-surface)]/95 px-4 py-2 backdrop-blur @container">
                    <DocStudyModeBar
                      doc={data.doc}
                      mode={studyMode}
                      onChange={handleModeChange}
                    />
                    {refreshing && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-[var(--ink-secondary)]">
                        <RefreshCw className="h-3 w-3 animate-spin" />
                        <span>同步中…</span>
                      </span>
                    )}
                    <div className="ml-auto min-w-0">
                      <DocReviewBar
                        doc={data.doc}
                        busy={ratingBusy}
                        notice={ratingNotice}
                        onRate={(rating) => void handleRate(rating)}
                        onStatusChange={(status) => void handleStatusChange(status)}
                        hasActiveWeakSpots={activeWeakSpotCount > 0}
                        compact
                      />
                    </div>
                  </div>
                  <div ref={contentRef} className="mx-auto w-full max-w-[860px] px-4 py-4">
                    <DocReaderBody
                      doc={data.doc}
                      mode={studyMode}
                      existingDocIds={existingDocIds}
                      onNavigateDoc={onNavigateDoc}
                      weakSpots={data.reviewRecord?.weakSpots}
                      onMarkWeakSpot={(input) => void handleMarkWeakSpot(input)}
                      onResolveWeakSpot={(key) => void handleResolveWeakSpot(key)}
                      onCleanupWeakSpots={(keys) => void handleCleanupWeakSpots(keys)}
                    />
                  </div>
                </>
              ))}

            {tab === 'meta' && (
              <div className="mx-auto w-full max-w-[860px] px-4 py-4">
                <DocMetaPanel doc={data.doc} />
              </div>
            )}

            {tab === 'context' && (
              <div className="px-4 py-4">
                <ContextDrawer
                  currentDocId={data.doc.id}
                  docKind={data.doc.kind}
                  neighbors={data.neighbors}
                  brokenLinks={data.brokenLinks}
                  reviewRecord={data.reviewRecord}
                  onNavigateDoc={onNavigateDoc}
                />
              </div>
            )}

            {tab === 'ai' && !isHtml && (
              <div className="px-4 py-4">
                <AiRecallPanel
                key={data.doc.id}
                doc={data.doc}
                onWeakSpotResolved={() => {
                  void refresh();
                }}
              />
              </div>
            )}
          </>
        ) : null}
      </div>

      {!isHtml && (
        <FormatCheckModal
          open={formatCheckOpen}
          docId={data?.doc.id ?? docId}
          docTitle={data?.doc.title ?? title}
          onClose={() => setFormatCheckOpen(false)}
          onFixed={async ({ fixedIssues, fixedLines }) => {
            await refresh();
            void refreshCorpus(
              `已自动修正 ${fixedIssues} 处格式问题（${fixedLines} 行）`
            );
          }}
        />
      )}
    </div>
  );
}