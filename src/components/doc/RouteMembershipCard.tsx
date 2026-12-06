'use client';

import Link from 'next/link';
import { Route } from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import {
  buildRouteHref,
  getRoutesForDoc,
  validRouteMembers,
} from '@/lib/kb/reading-route';

/** 只读提示：当前文档属于哪些阅读路线，以及在该路线中的位置。 */
export function RouteMembershipCard({ docId }: { docId: string }) {
  const { corpus } = useKb();
  const routes = corpus ? getRoutesForDoc(corpus.routes ?? [], docId) : [];
  if (routes.length === 0) return null;

  return (
    <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-3.5">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
        <Route className="h-3.5 w-3.5 text-blue-600" />
        <span>所属路线</span>
      </div>
      <ul className="space-y-1.5">
        {routes.map((route) => {
          const valid = validRouteMembers(route);
          const index = valid.findIndex((member) => member.docId === docId);
          return (
            <li key={route.id}>
              <Link
                href={buildRouteHref(docId, route.id)}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-2 text-xs transition hover:border-blue-300 hover:bg-blue-50/40"
              >
                <span className="min-w-0 truncate font-medium text-[var(--ink-primary)]">
                  {route.title}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-[var(--ink-secondary)]">
                  第 {index >= 0 ? index + 1 : '?'} / {valid.length} 篇
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}