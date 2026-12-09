'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  AlertTriangle,
  FileWarning,
  Link2Off,
  Network,
  X,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { findActiveRevisionByDedupe } from '@/lib/kb/revision-queue/drawer';
import { docHref, STATUS_META } from '@/lib/kb/ui-meta';
import type { KbCorpusResponse } from '@/lib/kb/types';

/**
 * 健康台账抽屉：首页原先平铺的断链、待消化资料、孤立节点、过期文档与
 * 「一键加入修订队列」能力完整保留在这里，以页眉胶囊按需展开。
 */
export function HealthLedgerDrawer({
  open,
  onClose,
  corpus,
}: {
  open: boolean;
  onClose: () => void;
  corpus: KbCorpusResponse;
}) {
  const { revisionQueue, createRevisionItem, openQueueDrawer } = useKb();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');

  if (!open) return null;

  const docsMap = new Map(corpus.docs.map((doc) => [doc.id, doc]));
  const activeRevisionItems = revisionQueue?.items ?? [];
  const total =
    corpus.health.brokenLinks.length +
    corpus.health.undigestedSources.length +
    corpus.health.orphanDocs.length +
    corpus.health.staleDocs.length;

  const enqueueHealthItem = async (input: {
    relPath: string;
    dedupeKey: string;
    note: string;
  }) => {
    setBusyKey(input.dedupeKey);
    setError('');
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
      setError(err instanceof Error ? err.message : '加入备注队列失败');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="关闭健康台账"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/25"
      />
      <aside className="relative flex h-full w-full max-w-md flex-col border-l border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-[var(--line-hairline)] px-4 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">知识健康台账</h2>
            <p className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
              断链 {corpus.health.brokenLinks.length} · 待消化 {corpus.health.undigestedSources.length} ·
              孤立 {corpus.health.orphanDocs.length} · 过期 {corpus.health.staleDocs.length} · 合计 {total}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Link
              href="/explore?view=matrix"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-[11px] text-blue-700 hover:bg-[var(--bg-tint)]"
            >
              <Network className="h-3.5 w-3.5" />
              覆盖矩阵
            </Link>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭健康台账"
              className="rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 text-xs">
          <section>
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
                {corpus.health.undigestedSources.map((doc) => (
                  <li key={doc.id}>
                    <Link
                      href={docHref(doc.id)}
                      className="flex items-center justify-between rounded px-2 py-1 hover:bg-[var(--bg-tint)]"
                    >
                      <span className="truncate text-[var(--ink-primary)]">{doc.title}</span>
                      <span
                        className={`ml-2 shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${STATUS_META[doc.status].className}`}
                      >
                        {STATUS_META[doc.status].label}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border-t border-[var(--line-hairline)] pt-3.5">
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
                {corpus.health.wikiMissingSelf.map((doc) => (
                  <li key={doc.id}>
                    <Link
                      href={docHref(doc.id)}
                      className="flex items-center gap-1.5 rounded px-2 py-1 text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                    >
                      <FileWarning className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span className="truncate">{doc.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border-t border-[var(--line-hairline)] pt-3.5">
            <div className="mb-1.5 flex items-center justify-between font-medium text-[var(--ink-secondary)]">
              <span>过期文档</span>
              <span className="tabular-nums font-semibold text-rose-700">
                {corpus.health.staleDocs.length}
              </span>
            </div>
            {corpus.health.staleDocs.length === 0 ? (
              <p className="text-emerald-700">暂无需要复核的过期文档</p>
            ) : (
              <ul className="space-y-1">
                {corpus.health.staleDocs.map((doc) => (
                  <li key={doc.id}>
                    <Link
                      href={docHref(doc.id)}
                      className="flex items-center gap-1.5 rounded px-2 py-1 text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      <span className="truncate">{doc.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border-t border-[var(--line-hairline)] pt-3.5">
            <div className="mb-1.5 flex items-center justify-between font-medium text-[var(--ink-secondary)]">
              <span>断链与孤立节点巡检</span>
              <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                {corpus.health.brokenLinks.length + corpus.health.orphanDocs.length}
              </span>
            </div>
            {corpus.health.brokenLinks.length === 0 && corpus.health.orphanDocs.length === 0 ? (
              <p className="text-emerald-700">0 条断链 · 0 个孤立节点，当前知识网络连通完整</p>
            ) : (
              <ul className="space-y-1">
                {corpus.health.brokenLinks.map((broken, idx) => {
                  const fromDoc = docsMap.get(broken.fromId);
                  const relPath = fromDoc?.relPath;
                  const dedupeKey = `broken:${broken.fromId}:${broken.rawTarget}`;
                  const activeItem = relPath
                    ? findActiveRevisionByDedupe(activeRevisionItems, relPath, dedupeKey)
                    : null;
                  return (
                    <li key={`${broken.fromId}-${idx}`} className="flex items-center gap-1">
                      <Link
                        href={docHref(broken.fromId)}
                        className="flex min-w-0 flex-1 items-start gap-1.5 rounded px-2 py-1 text-red-700 hover:bg-red-50"
                      >
                        <Link2Off className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {broken.fromTitle} → <code className="font-mono">{broken.rawTarget}</code>
                        </span>
                      </Link>
                      {!relPath ? null : activeItem ? (
                        <button
                          type="button"
                          onClick={() => openQueueDrawer({ relPath })}
                          className="shrink-0 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-800 hover:bg-emerald-100"
                        >
                          已在队列中（点击查看）
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === dedupeKey}
                          onClick={() =>
                            void enqueueHealthItem({
                              relPath,
                              dedupeKey,
                              note: `修复断链：${broken.fromTitle} → ${broken.rawTarget}`,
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
                {corpus.health.orphanDocs.map((doc) => {
                  const dedupeKey = `orphan:${doc.id}`;
                  const activeItem = findActiveRevisionByDedupe(
                    activeRevisionItems,
                    doc.relPath,
                    dedupeKey
                  );
                  return (
                    <li key={doc.id} className="flex items-center gap-1">
                      <Link
                        href={docHref(doc.id)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-2 py-1 text-amber-700 hover:bg-amber-50"
                      >
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">孤立：{doc.title}</span>
                      </Link>
                      {activeItem ? (
                        <button
                          type="button"
                          onClick={() => openQueueDrawer({ relPath: doc.relPath })}
                          className="shrink-0 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-800 hover:bg-emerald-100"
                        >
                          已在队列中（点击查看）
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === dedupeKey}
                          onClick={() =>
                            void enqueueHealthItem({
                              relPath: doc.relPath,
                              dedupeKey,
                              note: `补全孤立节点「${doc.title}」的入链与出处`,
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
            {error ? <p className="mt-1 text-[11px] text-red-600">{error}</p> : null}
          </section>
        </div>
      </aside>
    </div>
  );
}