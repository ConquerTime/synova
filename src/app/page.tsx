'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  Clock,
  EyeOff,
  FileCode2,
  FileWarning,
  Flag,
  Link2Off,
  Network,
  Sparkles,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import {
  docHref,
  formatRelativeTime,
  LAYER_META,
  MASTERY_META,
  STATUS_META,
} from '@/lib/kb/ui-meta';
import { buildStudyHref } from '@/lib/kb/study-mode';
import { findActiveRevisionByDedupe } from '@/lib/kb/revision-queue/drawer';
import type { KbLayer } from '@/lib/kb/types';

export default function HomePage() {
  const { corpus, loading, error, revisionQueue, createRevisionItem, openQueueDrawer } = useKb();
  const [healthBusyKey, setHealthBusyKey] = useState<string | null>(null);
  const [healthError, setHealthError] = useState('');

  if (loading && !corpus) {
    return (
      <div className="p-8 text-sm text-[var(--ink-secondary)]">
        正在扫描并索引知识库…
      </div>
    );
  }

  if (error || !corpus) {
    return (
      <div className="p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          知识库加载失败：{error || '未知错误'}
        </div>
      </div>
    );
  }

  const docsMap = new Map(corpus.docs.map((d) => [d.id, d]));
  const activeRevisionItems = revisionQueue?.items ?? [];

  const enqueueHealthItem = async (input: {
    relPath: string;
    dedupeKey: string;
    note: string;
  }) => {
    setHealthBusyKey(input.dedupeKey);
    setHealthError('');
    try {
      await createRevisionItem({
        channel: 'health-ledger',
        relPath: input.relPath,
        anchor: { kind: 'document' },
        note: input.note,
        intent: 'fix-link',
        dedupeKey: input.dedupeKey,
      });
      openQueueDrawer({ relPath: input.relPath });
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : '加入修订队列失败');
    } finally {
      setHealthBusyKey(null);
    }
  };
  const recentDocs = corpus.recentIds
    .map((id) => docsMap.get(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d));
  const dueDocs = corpus.dueIds
    .map((id) => docsMap.get(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d));

  const untestedPreview = corpus.docs
    .filter((d) => d.kind === 'md')
    .filter((d) => {
      const rec = corpus.reviewState.docs[d.id];
      return !rec || rec.mastery === 'untested';
    })
    .filter((d) => d.layer === 'wiki' || d.layer === 'self')
    .slice(0, 4);

  const layerCounts: Record<KbLayer, number> = {
    sources: 0,
    wiki: 0,
    self: 0,
    spaces: 0,
  };
  for (const d of corpus.docs) layerCounts[d.layer]++;

  const weakSpotCount = corpus.weakSpots.activeCount;
  const weakSpotDocCount = corpus.weakSpots.docCount;

  return (
    <div className="mx-auto max-w-7xl px-6 py-6">
      {/* Header & Layer Strip */}
      <header className="mb-6 flex flex-col justify-between gap-4 border-b border-[var(--line-hairline)] pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--ink-primary)]">
            今日行动台
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            学完随时自测、按遗忘曲线推进复习、一眼看清知识网络里的盲区。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['sources', 'wiki', 'self', 'spaces'] as const).map((layer) => (
            <Link
              key={layer}
              href={`/explore?layer=${layer}`}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition hover:opacity-85 ${LAYER_META[layer].badgeClass}`}
            >
              <span>{LAYER_META[layer].shortLabel}</span>
              <span className="tabular-nums font-semibold">{layerCounts[layer]}</span>
            </Link>
          ))}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main Column */}
        <div className="space-y-6 lg:col-span-8">
          {weakSpotCount > 0 && (
            <section className="rounded-xl border border-red-200 bg-gradient-to-r from-red-50 via-amber-50 to-white p-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Flag className="h-4 w-4 text-red-600" />
                    <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                      今日 5 分钟弱点补漏
                    </h2>
                    <span className="tabular-nums rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                      {weakSpotCount} 个待补弱点
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                    涉及 {weakSpotDocCount} 篇文档的 H2 / Mermaid 卡壳点；按复发次数与到期优先级自动抽 5 项，逐项盲讲或原地 AI 追问后消红。
                  </p>
                </div>
                <Link
                  href="/review?tab=weak-spots"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-red-700"
                >
                  <span>开始今日补漏</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>
          )}

          {/* Ad-hoc Post-Learning Self-Check */}
          <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line-hairline)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  最近新增 / 更新 · 随时立即自测
                </h2>
              </div>
              <Link
                href="/explore"
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
              >
                <span>在知识网络中浏览</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="divide-y divide-[var(--line-hairline)]">
              {recentDocs.map((doc) => {
                const layerMeta = LAYER_META[doc.layer];
                const rec = corpus.reviewState.docs[doc.id];
                const mastery = rec?.mastery ?? 'untested';
                const masteryMeta = MASTERY_META[mastery];
                const isHtml = doc.kind === 'html';

                return (
                  <div
                    key={doc.id}
                    className="flex flex-col justify-between gap-3 px-5 py-3.5 transition hover:bg-slate-50/70 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${layerMeta.badgeClass}`}
                        >
                          {layerMeta.shortLabel}
                        </span>
                        {isHtml && (
                          <span className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                            HTML
                          </span>
                        )}
                        <Link
                          href={docHref(doc.id)}
                          className="truncate text-sm font-medium text-[var(--ink-primary)] hover:text-blue-700"
                        >
                          {doc.title}
                        </Link>
                        {isHtml ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-secondary)]">
                            <FileCode2 className="h-3 w-3 text-amber-600" />
                            只读原始资料
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-secondary)]">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: masteryMeta.dotColor }}
                            />
                            {masteryMeta.label}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--ink-secondary)]">
                        <span className="font-mono">{doc.domain}</span>
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatRelativeTime(doc.mtimeIso)}
                        </span>
                        {isHtml ? (
                          <span>{doc.wordCount} 字 · 沙箱预览</span>
                        ) : (
                          <span>{doc.sectionCount} 节</span>
                        )}
                        {!isHtml && doc.mermaidCount > 0 && <span>{doc.mermaidCount} 张架构图</span>}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Link
                        href={docHref(doc.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                      >
{isHtml ? (
                          <FileCode2 className="h-3.5 w-3.5 text-amber-600" />
                        ) : (
                          <BookOpen className="h-3.5 w-3.5 text-slate-500" />
                        )}
                        <span>{isHtml ? '预览' : '阅读'}</span>
                      </Link>
                      {!isHtml && (
                        <>
                          <Link
                            href={buildStudyHref(doc.id, 'outline')}
                            className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100"
                          >
                            <EyeOff className="h-3.5 w-3.5" />
                            <span>大纲盲讲</span>
                          </Link>
                          <Link
                            href={`${docHref(doc.id)}?panel=ai`}
                            className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-800 hover:bg-violet-100"
                          >
                            <Brain className="h-3.5 w-3.5" />
                            <span>AI 快测</span>
                          </Link>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* FSRS Due Queue */}
          <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line-hairline)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  今日到期复习队列（FSRS）
                </h2>
                <span className="tabular-nums rounded-full bg-[var(--bg-tint)] px-2 py-0.5 text-xs font-medium text-[var(--ink-secondary)]">
                  {dueDocs.length} 篇到期
                </span>
              </div>
              <Link
                href="/review"
                className="rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
              >
                进入复习中心
              </Link>
            </div>

            {dueDocs.length > 0 ? (
              <div className="divide-y divide-[var(--line-hairline)]">
                {dueDocs.map((doc) => {
                  const rec = corpus.reviewState.docs[doc.id];
                  const masteryMeta = MASTERY_META[rec?.mastery ?? 'untested'];
                  return (
                    <Link
                      key={doc.id}
                      href={docHref(doc.id)}
                      className="flex items-center justify-between gap-3 px-5 py-3 transition hover:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: masteryMeta.dotColor }}
                          />
                          <span className="truncate text-sm font-medium text-[var(--ink-primary)]">
                            {doc.title}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-[var(--ink-secondary)]">
                          {doc.relPath} · 到期 {rec?.dueDate}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 text-xs font-medium ${masteryMeta.badgeClass}`}
                      >
                        {masteryMeta.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="p-5">
                <p className="text-sm text-[var(--ink-secondary)]">
                  今天暂无已排期到期的复习任务。可以直接挑一篇尚未自测的 Wiki 或项目笔记做首次主动回忆：
                </p>
                {untestedPreview.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {untestedPreview.map((doc) => (
                      <Link
                        key={doc.id}
                        href={buildStudyHref(doc.id, 'outline')}
                        className="flex items-center justify-between rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs transition hover:border-blue-300 hover:bg-blue-50/40"
                      >
                        <span className="truncate font-medium text-[var(--ink-primary)]">
                          {doc.title}
                        </span>
                        <span className="ml-2 shrink-0 text-blue-700">开始自测</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Knowledge Health Ledger */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                知识健康台账
              </h2>
              <Link
                href="/explore?view=matrix"
                className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
              >
                <Network className="h-3.5 w-3.5" />
                <span>覆盖矩阵</span>
              </Link>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              {/* Undigested sources */}
              <div>
                <div className="mb-1.5 flex items-center justify-between font-medium text-[var(--ink-secondary)]">
                  <span>待完全消化的原始资料 (Sources)</span>
                  <span className="tabular-nums font-semibold text-amber-700">
                    {corpus.health.undigestedSources.length}
                  </span>
                </div>
                {corpus.health.undigestedSources.length === 0 ? (
                  <p className="text-slate-400">暂无积压资料</p>
                ) : (
                  <ul className="space-y-1">
                    {corpus.health.undigestedSources.map((d) => (
                      <li key={d.id}>
                        <Link
                          href={docHref(d.id)}
                          className="flex items-center justify-between rounded px-2 py-1 hover:bg-[var(--bg-tint)]"
                        >
                          <span className="truncate text-[var(--ink-primary)]">
                            {d.title}
                          </span>
                          <span
                            className={`ml-2 shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${STATUS_META[d.status].className}`}
                          >
                            {STATUS_META[d.status].label}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Wiki missing self link */}
              <div className="border-t border-[var(--line-hairline)] pt-3.5">
                <div className="mb-1.5 flex items-center justify-between font-medium text-[var(--ink-secondary)]">
                  <span>尚缺个人项目关联的 Wiki</span>
                  <span className="tabular-nums font-semibold text-blue-700">
                    {corpus.health.wikiMissingSelf.length}
                  </span>
                </div>
                {corpus.health.wikiMissingSelf.length === 0 ? (
                  <p className="text-emerald-700">所有专题都已关联个人项目实证</p>
                ) : (
                  <ul className="space-y-1">
                    {corpus.health.wikiMissingSelf.map((d) => (
                      <li key={d.id}>
                        <Link
                          href={docHref(d.id)}
                          className="flex items-center gap-1.5 rounded px-2 py-1 text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                        >
                          <FileWarning className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                          <span className="truncate">{d.title}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Orphan & Broken links */}
              <div className="border-t border-[var(--line-hairline)] pt-3.5">
                <div className="mb-1.5 flex items-center justify-between font-medium text-[var(--ink-secondary)]">
                  <span>断链与孤立节点巡检</span>
                  <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                    {corpus.health.brokenLinks.length + corpus.health.orphanDocs.length}
                  </span>
                </div>
                {corpus.health.brokenLinks.length === 0 &&
                corpus.health.orphanDocs.length === 0 ? (
                  <p className="text-emerald-700">
                    0 条断链 · 0 个孤立节点，当前知识网络连通完整
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {corpus.health.brokenLinks.map((b, idx) => {
                      const fromDoc = docsMap.get(b.fromId);
                      const relPath = fromDoc?.relPath;
                      const dedupeKey = `broken:${b.fromId}:${b.rawTarget}`;
                      const activeItem = relPath
                        ? findActiveRevisionByDedupe(activeRevisionItems, relPath, dedupeKey)
                        : null;
                      return (
                        <li key={`${b.fromId}-${idx}`} className="flex items-center gap-1">
                          <Link
                            href={docHref(b.fromId)}
                            className="flex min-w-0 flex-1 items-start gap-1.5 rounded px-2 py-1 text-red-700 hover:bg-red-50"
                          >
                            <Link2Off className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              {b.fromTitle} → <code className="font-mono">{b.rawTarget}</code>
                            </span>
                          </Link>
                          {!relPath ? null : activeItem ? (
                            <button
                              type="button"
                              onClick={() => openQueueDrawer({ relPath })}
                              className="shrink-0 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-800 hover:bg-emerald-100"
                              title="打开修订队列查看本篇已有修订项"
                            >
                              已在队列中（点击查看）
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={healthBusyKey === dedupeKey}
                              onClick={() =>
                                void enqueueHealthItem({
                                  relPath,
                                  dedupeKey,
                                  note: `修复断链：${b.fromTitle} → ${b.rawTarget}`,
                                })
                              }
                              className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                            >
                              入队
                            </button>
                          )}
                        </li>
                      );
                    })}
                    {corpus.health.orphanDocs.map((d) => {
                      const dedupeKey = `orphan:${d.id}`;
                      const activeItem = findActiveRevisionByDedupe(
                        activeRevisionItems,
                        d.relPath,
                        dedupeKey
                      );
                      return (
                        <li key={d.id} className="flex items-center gap-1">
                          <Link
                            href={docHref(d.id)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-2 py-1 text-amber-700 hover:bg-amber-50"
                          >
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">孤立：{d.title}</span>
                          </Link>
                          {activeItem ? (
                            <button
                              type="button"
                              onClick={() => openQueueDrawer({ relPath: d.relPath })}
                              className="shrink-0 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-800 hover:bg-emerald-100"
                            >
                              已在队列中（点击查看）
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={healthBusyKey === dedupeKey}
                              onClick={() =>
                                void enqueueHealthItem({
                                  relPath: d.relPath,
                                  dedupeKey,
                                  note: `补全孤立节点「${d.title}」的入链与出处`,
                                })
                              }
                              className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                            >
                              入队
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {healthError ? (
                  <p className="mt-1 text-[11px] text-red-600">{healthError}</p>
                ) : null}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
