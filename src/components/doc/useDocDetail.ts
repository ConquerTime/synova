'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useKb } from '@/components/KbProvider';
import type { DocContextResponse } from '@/lib/kb/types';
import { resolveDocDetailPhase } from '@/lib/kb/doc-detail-phase';

const detailCache = new Map<string, DocContextResponse>();

function cacheKey(docId: string, mtimeIso: string): string {
  return `${docId}@${mtimeIso}`;
}

function findCachedForDoc(docId: string): DocContextResponse | null {
  const prefix = `${docId}@`;
  for (const [key, data] of detailCache) {
    if (key.startsWith(prefix)) return data;
  }
  return null;
}

export function clearDocDetailCache(): void {
  detailCache.clear();
}

interface DocDetailState {
  /** 这份状态属于哪个 docId；null 表示还没有加载任何文档。 */
  docId: string | null;
  data: DocContextResponse | null;
  /** 当前 docId 的最新一次请求是否已经结束（成功或失败）。 */
  settled: boolean;
  error: string;
}

const EMPTY_STATE: DocDetailState = {
  docId: null,
  data: null,
  settled: false,
  error: '',
};

/**
 * 绘制前就能确定的状态：本次没有同步命中的会话缓存时返回 loading 状态，
 * 因此第一次绘制不会落到失败分支。
 */
function resolveSyncState(
  docId: string | null,
  summary: { mtimeIso: string } | null,
  corpusLoaded: boolean
): DocDetailState {
  if (!docId) return EMPTY_STATE;
  if (summary) {
    const cached = detailCache.get(cacheKey(docId, summary.mtimeIso));
    if (cached) return { docId, data: cached, settled: true, error: '' };
    return { docId, data: null, settled: false, error: '' };
  }
  if (!corpusLoaded) {
    const cached = findCachedForDoc(docId);
    if (cached) return { docId, data: cached, settled: true, error: '' };
  }
  return { docId, data: null, settled: false, error: '' };
}

export interface UseDocDetailResult {
  data: DocContextResponse | null;
  loading: boolean;
  refreshing: boolean;
  error: string;
  /** 当前 docId 的最新一次请求是否已经结束；阶段判断需要它。 */
  settled: boolean;
  refresh: () => Promise<void>;
}

/**
 * Loads `/api/doc` for a document and keeps a session cache keyed by the
 * document's own mtime. Unrelated corpus updates never refetch the open
 * document; a changed mtime does.
 */
export function useDocDetail(docId: string | null): UseDocDetailResult {
  const { corpus } = useKb();

  const summary = useMemo(() => {
    if (!docId || !corpus) return null;
    return corpus.docs.find((doc) => doc.id === docId) ?? null;
  }, [corpus, docId]);

  const [entry, setEntry] = useState<DocDetailState>(EMPTY_STATE);
  const [refreshing, setRefreshing] = useState(false);

  // docId 变化时在同一轮渲染里切到新文档的状态：有缓存直接 ready，
  // 没有缓存就是 loading。不能等 effect 才清 error / 重置 settled。
  const current =
    entry.docId === docId
      ? entry
      : resolveSyncState(docId, summary, Boolean(corpus));

  const data = current.docId === docId ? current.data : null;
  const phase = resolveDocDetailPhase({
    docId,
    hasData: data !== null,
    settled: current.settled,
    error: current.error,
  });

  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const fetchDetail = useCallback(
    async (targetDocId: string, options?: { silent?: boolean }) => {
      const seq = seqRef.current + 1;
      seqRef.current = seq;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (options?.silent) setRefreshing(true);
      setEntry((prev) =>
        prev.docId === targetDocId
          ? { ...prev, settled: false, error: '' }
          : { docId: targetDocId, data: null, settled: false, error: '' }
      );

      try {
        const res = await fetch(`/api/doc?id=${encodeURIComponent(targetDocId)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `HTTP ${res.status}`);
        }
        const payload = (await res.json()) as DocContextResponse;
        if (seq !== seqRef.current) return;
        detailCache.set(cacheKey(targetDocId, payload.doc.mtimeIso), payload);
        setEntry({ docId: targetDocId, data: payload, settled: true, error: '' });
      } catch (err) {
        // 被取消或被更新的请求既不算结束，也不写错误。
        if (controller.signal.aborted || seq !== seqRef.current) return;
        const message = err instanceof Error ? err.message : '加载文档失败';
        setEntry((prev) =>
          prev.docId === targetDocId
            ? { ...prev, settled: true, error: message }
            : { docId: targetDocId, data: null, settled: true, error: message }
        );
      } finally {
        if (seq === seqRef.current) setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!docId) {
      abortRef.current?.abort();
      seqRef.current += 1;
      setEntry(EMPTY_STATE);
      setRefreshing(false);
      return;
    }

    // Cancel a request for the previous document before deciding whether
    // this render can be served from the cache.
    abortRef.current?.abort();
    seqRef.current += 1;

    if (summary) {
      const cached = detailCache.get(cacheKey(docId, summary.mtimeIso));
      if (cached) {
        setEntry({ docId, data: cached, settled: true, error: '' });
        setRefreshing(false);
        return;
      }
    } else if (!corpus) {
      // Corpus is still loading: paint any cached version instantly; the
      // corpus-driven effect below will confirm the mtime afterwards.
      const cached = findCachedForDoc(docId);
      if (cached) {
        setEntry({ docId, data: cached, settled: true, error: '' });
        setRefreshing(false);
        return;
      }
    }

    if (
      summary &&
      entry.docId === docId &&
      entry.data?.doc.mtimeIso === summary.mtimeIso
    ) {
      return;
    }

    void fetchDetail(docId);
    // State is read through the render closure on purpose: the effect is keyed
    // by document identity and mtime, not by every fetched payload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, corpus === null, summary?.mtimeIso, fetchDetail]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!docId) return;
    await fetchDetail(docId, { silent: true });
  }, [docId, fetchDetail]);

  return {
    data,
    loading: phase === 'loading',
    refreshing,
    error: current.error,
    settled: current.settled,
    refresh,
  };
}
