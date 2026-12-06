'use client';

import { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';

let mermaidInitialized = false;

export function MermaidDiagram({ code }: { code: string }) {
  const reactId = useId();
  const [svg, setSvg] = useState<string>('');
  const [renderError, setRenderError] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      try {
        if (!mermaidInitialized) {
          mermaid.initialize({
            startOnLoad: false,
            theme: 'neutral',
            securityLevel: 'loose',
            fontFamily: 'IBM Plex Sans, PingFang SC, sans-serif',
          });
          mermaidInitialized = true;
        }
        const safeId = `mmd_${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}_${Math.random()
          .toString(36)
          .slice(2, 7)}`;
        const result = await mermaid.render(safeId, code);
        if (!cancelled) {
          setSvg(result.svg);
          setRenderError('');
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : 'Mermaid 渲染失败');
        }
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [code, reactId]);

  if (renderError) {
    return (
      <div className="my-4 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs">
        <div className="mb-1.5 font-medium text-amber-800">
          Mermaid 图表预览降级（{renderError}）
        </div>
        <pre className="overflow-x-auto rounded bg-slate-900 p-3 font-mono text-xs text-slate-200">
          {code}
        </pre>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="my-4 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--ink-secondary)]">
        正在渲染流程图…
      </div>
    );
  }

  return (
    <div
      className="my-4 overflow-x-auto rounded-xl border border-[var(--line-hairline)] bg-white p-4 shadow-2xs"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
