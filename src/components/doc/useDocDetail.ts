'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useKb } from '@/components/KbProvider';
import type { DocContextResponse } from '@/lib/kb/types';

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

export interface UseDocDetailResult {
  data: DocContextResponse | null;
  loading: boolean;
  refreshing: boolean;
  error: string;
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

  const [state, setState] = useState<{
    docId: string;
    data: DocContextResponse;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const data = state && state.docId === docId ? state.data : null;

  const fetchDetail = useCallback(
    async (targetDocId: string, options?: { silent?: boolean }) => {
      const seq = seqRef.current + 1;
      seqRef.current = seq;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (options?.silent) setRefreshing(true);
      else setLoading(true);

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
        setState({ docId: targetDocId, data: payload });
        setError('');
      } catch (err) {
        if (controller.signal.aborted || seq !== seqRef.current) return;
        setError(err instanceof Error ? err.message : '加载文档失败');
      } finally {
        if (seq === seqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!docId) {
      abortRef.current?.abort();
      seqRef.current += 1;
      setState(null);
      setLoading(false);
      setRefreshing(false);
      setError('');
      return;
    }

    // Cancel a request for the previous document before deciding whether
    // this render can be served from the cache.
    abortRef.current?.abort();
    seqRef.current += 1;

    if (summary) {
      const cached = detailCache.get(cacheKey(docId, summary.mtimeIso));
      if (cached) {
        setState({ docId, data: cached });
        setLoading(false);
        setRefreshing(false);
        setError('');
        return;
      }
    } else if (!corpus) {
      // Corpus is still loading: paint any cached version instantly; the
      // corpus-driven effect below will confirm the mtime afterwards.
      const cached = findCachedForDoc(docId);
      if (cached) {
        setState({ docId, data: cached });
        setLoading(false);
        setRefreshing(false);
        setError('');
        return;
      }
    }

    if (
      summary &&
      state?.docId === docId &&
      state.data.doc.mtimeIso === summary.mtimeIso
    ) {
      setLoading(false);
      return;
    }

    setError('');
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
    loading: loading && !data,
    refreshing,
    error,
    refresh,
  };
}