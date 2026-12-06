'use client';

import type { KbDocDetail } from '@/lib/kb/types';

export function buildHtmlPreviewUrl(relPath: string): string {
  return `/api/html/${relPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`;
}

export function HtmlDocPreview({
  doc,
  heightClass = 'h-[calc(100vh-13rem)] min-h-[520px]',
  chromeless = false,
  fullscreen = false,
}: {
  doc: KbDocDetail;
  heightClass?: string;
  /** Fill the parent edge-to-edge without the preview chrome (used by the explore workbench). */
  chromeless?: boolean;
  /** 全屏阅读原文：iframe 撑满视口高度，容器去圆角去边框；同一 DOM 子树只切类，iframe 不重载。 */
  fullscreen?: boolean;
}) {
  const iframe = (
    <iframe
      src={buildHtmlPreviewUrl(doc.relPath)}
      title={doc.title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className={
        chromeless
          ? 'block h-full w-full border-0 bg-white'
          : fullscreen
            ? 'block h-[100dvh] w-full border-0 bg-white'
            : `block w-full border-0 bg-white ${heightClass}`
      }
    />
  );

  if (chromeless || fullscreen) {
    return <div className="h-full w-full overflow-hidden bg-white">{iframe}</div>;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-white">
      {iframe}
    </div>
  );
}