'use client';

import { useEffect, useId, useRef, useState } from 'react';
import mermaid from 'mermaid';
import { Maximize2 } from 'lucide-react';
import {
  deriveMermaidHostId,
  deriveMermaidRenderId,
  mermaidRenderQueue,
  removeMermaidTempHost,
  runWithMermaidTempHost,
} from '@/lib/mermaid-render';

let mermaidInitialized = false;

function ensureMermaidInitialized() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'neutral',
    securityLevel: 'loose',
    fontFamily: 'IBM Plex Sans, PingFang SC, sans-serif',
  });
  mermaidInitialized = true;
}

export function MermaidDiagram({
  code,
  onEnlarge,
}: {
  code: string;
  /** 已绘制完成时把同一份 SVG 交给放大弹窗；渲染中与失败兜底不提供入口。 */
  onEnlarge?: (svg: string) => void;
}) {
  const reactId = useId();
  // 渲染 id 只由组件实例的稳定 id 推导，不带随机后缀：同一次挂载重复渲染时
  // 库会替换已有宿主而不是再追加一个。
  const renderId = deriveMermaidRenderId(reactId);
  const hostId = deriveMermaidHostId(renderId);
  const scratchRef = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string>('');
  const [renderError, setRenderError] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    // 临时宿主放在调用方拥有、卸载时一定随组件移除的节点里，不再追加到 document.body。
    const scratch = scratchRef.current;

    const task = () =>
      runWithMermaidTempHost(
        scratch ?? (typeof document === 'undefined' ? null : document.body),
        hostId,
        async () => {
          ensureMermaidInitialized();
          return mermaid.render(renderId, code, scratch ?? undefined);
        },
        () => cancelled
      );

    mermaidRenderQueue
      .enqueue(task)
      .then((result) => {
        if (!result || cancelled) return;
        setSvg(result.svg);
        setRenderError('');
      })
      .catch((err) => {
        if (cancelled) return;
        setRenderError(err instanceof Error ? err.message : 'Mermaid 渲染失败');
      });

    return () => {
      cancelled = true;
      // 取消时渲染可能已经挂上临时节点，立刻按宿主 id 清掉；若渲染尚未结束，
      // 队列任务结束后的 finally 还会再清一次。
      removeMermaidTempHost(scratch, hostId);
    };
  }, [code, renderId, hostId]);

  return (
    <>
      <div
        ref={scratchRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: 0,
          left: '-10000px',
          visibility: 'hidden',
          pointerEvents: 'none',
        }}
      />
      {renderError ? (
        <div className="my-4 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs">
          <div className="mb-1.5 font-medium text-amber-800">
            Mermaid 图表预览降级（{renderError}）
          </div>
          <pre className="overflow-x-auto rounded bg-slate-900 p-3 font-mono text-xs text-slate-200">
            {code}
          </pre>
        </div>
      ) : !svg ? (
        <div className="my-4 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--ink-secondary)]">
          正在渲染流程图…
        </div>
      ) : (
        <div
          className={`my-4 rounded-xl border border-[var(--line-hairline)] bg-white p-4 shadow-2xs ${
            onEnlarge ? 'group relative cursor-zoom-in' : ''
          }`}
          onClick={
            onEnlarge
              ? (event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onEnlarge(svg);
                }
              : undefined
          }
        >
          {onEnlarge ? (
            <button
              type="button"
              aria-label="放大查看"
              title="放大查看"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onEnlarge(svg);
              }}
              className="absolute right-2 top-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--line-hairline)] bg-white/90 text-[var(--ink-secondary)] shadow-sm transition hover:bg-white hover:text-[var(--ink-primary)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <div
            className="overflow-x-auto"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      )}
    </>
  );
}
