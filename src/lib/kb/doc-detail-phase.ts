/**
 * 阅读页文档详情阶段：阅读页与侧栏工作台共用的唯一阶段判断。
 *
 * 没有正文时默认是加载；只有当前文档这次请求已经结束，并且留下了非空
 * 错误说明，才算失败。已有正文时即使带着刷新错误也保持 ready。
 */

export type DocDetailPhase = 'idle' | 'loading' | 'ready' | 'error';

export interface DocDetailPhaseInput {
  docId: string | null;
  hasData: boolean;
  /** 当前 docId 的最新一次请求是否已经结束（成功或失败）。 */
  settled: boolean;
  error: string;
}

export function resolveDocDetailPhase(input: DocDetailPhaseInput): DocDetailPhase {
  if (!input.docId) return 'idle';
  if (input.hasData) return 'ready';
  if (!input.settled) return 'loading';
  if (!input.error.trim()) return 'loading';
  return 'error';
}
