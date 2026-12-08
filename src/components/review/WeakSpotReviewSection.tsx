'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Flag,
  Loader2,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { AiRecallPanel } from '@/components/AiRecallPanel';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { MermaidDiagram } from '@/components/MermaidDiagram';
import {
  buildWeakSpotBatches,
  weakSpotIdentityKey,
  type WeakSpotCandidate,
} from '@/lib/kb/weak-spot-slices';
import { docHref, LAYER_META } from '@/lib/kb/ui-meta';
import { findPalaceRoomByWeakSpotKey } from '@/lib/kb/palace';
import type { KbDocDetail } from '@/lib/kb/types';

export function WeakSpotReviewSection() {
  const { corpus, resolveWeakSpot } = useKb();

  const [round, setRound] = useState<WeakSpotCandidate[] | null>(null);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Record<string, 'done' | 'skipped'>>({});
  const [skippedKeys, setSkippedKeys] = useState<Set<string>>(() => new Set());
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<KbDocDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState('');

  const batches = useMemo(() => {
    if (!corpus) return [];
    return buildWeakSpotBatches(
      corpus.weakSpots,
      corpus.docs,
      corpus.reviewState.docs,
      { excludeKeys: skippedKeys }
    );
  }, [corpus, skippedKeys]);

  useEffect(() => {
    if (round === null) {
      setRound(batches[0] ?? []);
      setIndex(0);
      setResults({});
      return;
    }
    // 初始为空后若其他页面新标红了弱点，自动装载第一批。
    if (round.length === 0 && batches.length > 0 && index >= round.length) {
      setRound(batches[0] ?? []);
      setIndex(0);
      setResults({});
    }
  }, [batches, round, index]);

  const current = round?.[index] ?? null;
  const roundDone = round !== null && index >= round.length;
  const roundSize = Math.max(1, round?.length ?? 0);
  const doneCount = Object.values(results).filter((value) => value === 'done').length;
  const skippedCount = Object.values(results).filter(
    (value) => value === 'skipped'
  ).length;

  useEffect(() => {
    if (!current) {
      setDetail(null);
      setDetailError('');
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError('');
    fetch(`/api/doc?id=${encodeURIComponent(current.docId)}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((payload: { doc: KbDocDetail }) => {
        if (cancelled) return;
        setDetail(payload.doc);
        setDetailLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setDetail(null);
        setDetailError(err instanceof Error ? err.message : '加载文档失败');
        setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [current?.docId]);

  const completeCurrent = useCallback(
    (result: 'done' | 'skipped') => {
      if (!current) return;
      const identity = weakSpotIdentityKey(current.docId, current.key);
      setResults((prev) => ({ ...prev, [identity]: result }));
      if (result === 'skipped') {
        setSkippedKeys((prev) => {
          const next = new Set(prev);
          next.add(identity);
          return next;
        });
      }
      setIndex((prev) => prev + 1);
      setRevealedKey(null);
      setDrawerOpen(false);
      setActionError('');
    },
    [current]
  );

  const handleResolve = async () => {
    if (!current || actionPending) return;
    setActionPending(true);
    try {
      await resolveWeakSpot(current.docId, current.key, 'manual');
      completeCurrent('done');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '消红失败');
    } finally {
      setActionPending(false);
    }
  };

  const handleNextBatch = () => {
    setRound(batches[0] ?? []);
    setIndex(0);
    setResults({});
    setRevealedKey(null);
    setDrawerOpen(false);
    setActionError('');
  };

  if (!corpus) return null;

  if (round === null) {
    return (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-8 text-center text-xs text-[var(--ink-secondary)]">
        <Loader2 className="mx-auto h-5 w-5 animate-spin" />
        <p className="mt-2">正在整理今日弱点补漏切片…</p>
      </div>
    );
  }

  if (round.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-8 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
        <h2 className="mt-3 text-base font-semibold text-[var(--ink-primary)]">
          当前没有未消红的卡壳弱点
        </h2>
        <p className="mt-1 text-xs text-[var(--ink-secondary)]">
          去大纲盲讲或 Mermaid 盲讲里标红讲不通的小节，它们会自动进入这里。
        </p>
      </div>
    );
  }

  if (roundDone) {
    return (
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <span>本组弱点补漏完成</span>
        </div>
        <p className="mt-1 text-xs text-[var(--ink-secondary)]">
          已完成 {doneCount} / {roundSize}，跳过 {skippedCount} 项
          {batches.length > 0
            ? `；还有 ${batches.flat().length} 个弱点可继续补漏。`
            : '；剩余未消红弱点已清空。'}
        </p>
        {batches.length > 0 ? (
          <button
            type="button"
            onClick={handleNextBatch}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>再来一组</span>
          </button>
        ) : (
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
          >
            <span>返回今日行动台</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    );
  }

  if (!current) {
    return null;
  }

  const detailForCurrent =
    detail && detail.id === current.docId ? detail : null;
  const currentIdentity = weakSpotIdentityKey(current.docId, current.key);
  const group =
    detailForCurrent?.headingGroups.find(
      (item) => item.key === current.currentKey || item.key === current.key
    ) ?? null;
  const block =
    detailForCurrent?.mermaidBlocks.find(
      (item) =>
        item.weakSpotKey === current.currentKey ||
        item.weakSpotKey === current.key
    ) ?? null;
  const matchingSection = block
    ? (detailForCurrent?.sections.find(
        (section) =>
          section.heading === block.heading ||
          section.bodyMarkdown.includes(block.code)
      ) ?? null)
    : null;
  const palaceHit = detailForCurrent
    ? findPalaceRoomByWeakSpotKey(
        detailForCurrent.palaceBlocks,
        current.currentKey
      ) ??
      findPalaceRoomByWeakSpotKey(detailForCurrent.palaceBlocks, current.key)
    : null;
  const isRevealed = revealedKey === currentIdentity;
  const progress = Math.round((doneCount / roundSize) * 100);
  const showDetailLoading = detailLoading || (!detailForCurrent && !detailError);

  return (
    <>
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Flag className="h-4 w-4 text-red-600" />
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                今日 5 分钟弱点补漏
              </h2>
              <span className="tabular-nums rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                第 {index + 1} / {round.length} 项
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
              每组 5 项、无倒计时；同文档弱点相邻排列，逐项盲讲或原地 AI 追问后消红。
            </p>
          </div>
          <div className="w-full max-w-[180px]">
            <div className="mb-1 text-right text-[11px] font-medium text-[var(--ink-secondary)]">
              已完成 {doneCount} / {roundSize}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${Math.min(100, progress)}%` }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                LAYER_META[current.docLayer].badgeClass
              }`}
            >
              {LAYER_META[current.docLayer].shortLabel}
            </span>
            <Link
              href={docHref(current.docId)}
              className="font-medium text-[var(--ink-primary)] hover:text-blue-700"
            >
              {current.docTitle}
            </Link>
            <span className="text-slate-300">/</span>
            <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700">
              {current.kind === 'mermaid'
                ? 'Mermaid 图块'
                : current.kind === 'palace-room'
                  ? '宫殿房间'
                  : 'H2 小节'}
            </span>
            <span className="font-medium text-[var(--ink-primary)]">
              {current.title}
            </span>
            {current.stuckCount > 1 && (
              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                复发 {current.stuckCount} 次
              </span>
            )}
          </div>

          {showDetailLoading ? (
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-6 text-xs text-[var(--ink-secondary)]">
              <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />
              正在加载卡壳内容…
            </div>
          ) : detailError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
              加载失败：{detailError}
            </div>
          ) : block ? (
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="mb-2 text-xs font-semibold text-[var(--ink-secondary)]">
                先口述这张图的节点职责、数据流向与异常处理：
              </div>
              <MermaidDiagram code={block.code} />
              {matchingSection && (
                <details className="mt-3 text-xs">
                  <summary className="cursor-pointer font-medium text-blue-700">
                    展开所属章节文字对照
                  </summary>
                  <div className="mt-2 border-t border-[var(--line-hairline)] pt-3">
                    <MarkdownRenderer
                      markdown={matchingSection.bodyMarkdown}
                      currentRelPath={detailForCurrent?.relPath ?? ''}
                      existingDocIds={new Set(corpus.docs.map((doc) => doc.id))}
                    />
                  </div>
                </details>
              )}
            </div>
          ) : palaceHit ? (
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="text-base font-semibold text-[var(--ink-primary)]">
                {palaceHit.room.locusName}
              </div>
              <div className="mt-1 text-xs font-medium text-indigo-800">
                {palaceHit.room.techTitle}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {palaceHit.room.story}
              </p>
              {palaceHit.room.quizPrompt && (
                <p className="mt-2 rounded-lg border border-dashed border-indigo-200 bg-indigo-50/50 px-2.5 py-1.5 text-[11px] text-indigo-900">
                  口述提示：{palaceHit.room.quizPrompt}
                </p>
              )}
              <button
                type="button"
                onClick={() => setRevealedKey(isRevealed ? null : currentIdentity)}
                className="mt-3 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
              >
                {isRevealed ? '收起要点' : '展开核对房间要点'}
              </button>
              {isRevealed && palaceHit.room.points.length > 0 && (
                <div className="mt-3 border-t border-[var(--line-hairline)] pt-3">
                  <MarkdownRenderer
                    markdown={palaceHit.room.points
                      .map((point) => `- ${point}`)
                      .join('\n')}
                    currentRelPath={detailForCurrent?.relPath ?? ''}
                    existingDocIds={new Set(corpus.docs.map((doc) => doc.id))}
                  />
                </div>
              )}
            </div>
          ) : group ? (
            <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="text-base font-semibold text-[var(--ink-primary)]">
                {group.heading}
              </div>
              {group.children.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {group.children.map((child) => (
                    <span
                      key={child.anchorId}
                      className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                    >
                      {child.heading}
                    </span>
                  ))}
                </div>
              )}
              {group.anchors.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {group.anchors.slice(0, 10).map((anchor) => (
                    <span
                      key={anchor}
                      className="rounded bg-[var(--bg-tint)] px-2 py-0.5 text-xs font-medium text-slate-700"
                    >
                      {anchor}
                    </span>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => setRevealedKey(isRevealed ? null : currentIdentity)}
                className="mt-3 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
              >
                {isRevealed ? '收起原文' : '展开核对本节原文'}
              </button>
              {isRevealed && (
                <div className="mt-3 border-t border-[var(--line-hairline)] pt-3">
                  <MarkdownRenderer
                    markdown={group.combinedBodyMarkdown}
                    currentRelPath={detailForCurrent?.relPath ?? ''}
                    existingDocIds={new Set(corpus.docs.map((doc) => doc.id))}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              当前文档结构可能已变化，找不到对应小节或图块。可以到文档页的大纲盲讲里一键清理漂移卡壳项。
            </div>
          )}

          {actionError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
              {actionError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={actionPending}
              onClick={() => void handleResolve()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {actionPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>已掌握 · 消红</span>
            </button>
            <button
              type="button"
              disabled={actionPending}
              onClick={() => completeCurrent('skipped')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-hairline)] bg-white px-3 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] disabled:opacity-60"
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>跳过</span>
            </button>
            <button
              type="button"
              disabled={!detailForCurrent || showDetailLoading}
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>原地 AI 追问</span>
            </button>
            <Link
              href={docHref(current.docId)}
              className="ml-auto text-xs font-medium text-blue-700 hover:underline"
            >
              打开完整文档
            </Link>
          </div>
        </div>
      </div>

      {drawerOpen && detailForCurrent && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="关闭 AI 追问抽屉"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]"
          />
          <aside className="relative flex h-full w-full max-w-md flex-col border-l border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--line-hairline)] px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--ink-primary)]">
                  AI 弱点追问
                </div>
                <div className="truncate text-[11px] text-[var(--ink-secondary)]">
                  {current.docTitle} · {current.title}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-md border border-[var(--line-hairline)] bg-white p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <AiRecallPanel
                doc={detailForCurrent}
                focusWeakSpotKeys={[current.currentKey]}
                onWeakSpotResolved={(storedKey) => {
                  // 只推进当前卡片；AI 若判定同文档其它弱点，不应跳过眼前这一项。
                  if (storedKey === current.key) completeCurrent('done');
                }}
              />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}