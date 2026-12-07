'use client';

import { useSyncExternalStore } from 'react';
import {
  getRouteProgressStore,
  getServerRouteProgressSnapshot,
} from '@/lib/kb/route-progress-store';

/**
 * 路线断点进度的薄 React adapter：协议全部在 route-progress-store 内，
 * 这里只把 store 绑到 useSyncExternalStore。跨标签刷新随订阅自动生效。
 */
export function useRouteProgress() {
  const store = getRouteProgressStore();
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    getServerRouteProgressSnapshot
  );
  return {
    state,
    setLastDoc: store.setLastDoc,
    markCompleted: store.markCompleted,
  };
}