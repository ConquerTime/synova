/**
 * Mermaid 渲染调用约定（纯逻辑，不依赖 DOM 或 mermaid 本身）。
 *
 * 这里的三个约定是修复原文滚动时图反复重绘与 body 末尾残留临时节点的基础：
 * - 渲染 id 只由组件实例的稳定 id 推导，同一次挂载永远得到同一个 id；
 * - 同一页的渲染调用串行执行，库的渲染入口不能被重入；
 * - 无论成功、失败还是调用方取消，都要按宿主 id 删掉库留在容器里的临时节点。
 */

/** 库会为渲染创建 `<div id="d{渲染 id}">` 作为宿主。 */
export function deriveMermaidHostId(renderId: string): string {
  return `d${renderId}`;
}

/**
 * 由组件实例的稳定 id 推导渲染 id。
 *
 * 只保留安全字符，往返调用得到完全相同的字符串，因此同一次挂载重复进入渲染时
 * 库会替换已有宿主而不是再追加一个。没有随机后缀。
 */
export function deriveMermaidRenderId(instanceId: string): string {
  const safe = instanceId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `mmd_${safe}`;
}

export interface MermaidTempHostParent {
  querySelector(selectors: string): { remove(): void } | null;
}

/**
 * 按宿主 id 移除库留下的临时节点。容器不存在或节点已不存在时静默返回。
 */
export function removeMermaidTempHost(
  parent: MermaidTempHostParent | null | undefined,
  hostId: string
): void {
  if (!parent) return;
  const node = parent.querySelector(`#${hostId}`);
  node?.remove();
}

/**
 * 串行队列：任务按入队顺序一个个执行，前一个结束（成功或失败）后才开始下一个。
 * 一张图失败不能卡死后面所有图。
 */
export interface MermaidSerialQueue {
  enqueue<T>(task: () => Promise<T>): Promise<T>;
}

export function createSerialQueue(): MermaidSerialQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    enqueue<T>(task: () => Promise<T>): Promise<T> {
      const run = tail.then(task, task);
      tail = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
  };
}

/**
 * 在给定容器里执行一次渲染，并在结束后清理临时宿主。
 *
 * - 渲染抛错：错误继续向上抛，临时节点已删除；
 * - 调用方取消：结果丢弃（返回 undefined），临时节点仍已删除。
 */
export async function runWithMermaidTempHost<T>(
  parent: MermaidTempHostParent | null | undefined,
  hostId: string,
  run: () => Promise<T>,
  isCancelled: () => boolean = () => false
): Promise<T | undefined> {
  try {
    const result = await run();
    return isCancelled() ? undefined : result;
  } finally {
    removeMermaidTempHost(parent, hostId);
  }
}

/** 同一页共享的渲染队列：所有 MermaidDiagram 实例都走这一条。 */
export const mermaidRenderQueue = createSerialQueue();