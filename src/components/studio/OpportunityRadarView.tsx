'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  Flame,
  Package,
  Sparkles,
  Video,
} from 'lucide-react';
import { docHref, LAYER_META } from '@/lib/kb/ui-meta';
import {
  REDACTION_PROFILE_META,
  STUDIO_STAGE_META,
  type OpportunityRadarData,
  type OpportunityStatus,
  type StudioKbDocRef,
  type StudioPacketSummary,
} from '@/lib/studio/types';

export interface OpportunityRadarViewProps {
  radar: OpportunityRadarData;
  packets: StudioPacketSummary[];
  onSelectForPacker: (docIds: string[], sourceLabel: string) => void;
  onSelectPacket: (slug: string, targetTab?: 'gate' | 'director' | 'pipeline') => void;
}

const OPPORTUNITY_STATUS_META: Record<
  OpportunityStatus,
  { label: string; className: string }
> = {
  'unshipped-moat': {
    label: '待外发实战壁垒',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  'in-production': {
    label: '制作推进中',
    className: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  shipped: {
    label: '已对外发布',
    className: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  'theory-ready': {
    label: 'Wiki 已就绪',
    className: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  accumulating: {
    label: '消化积累中',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

function SelectableDocPills({
  docs,
  emptyLabel,
  onSelectDoc,
}: {
  docs: StudioKbDocRef[];
  emptyLabel?: string;
  onSelectDoc: (doc: StudioKbDocRef) => void;
}) {
  if (docs.length === 0) {
    return <span className="text-xs text-slate-300">{emptyLabel ?? '—'}</span>;
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {docs.map((doc) => (
        <div
          key={doc.id}
          className="inline-flex items-center rounded-md border border-[var(--line-hairline)] bg-white text-xs text-[var(--ink-primary)] transition hover:border-blue-300 hover:bg-blue-50/40"
        >
          <button
            type="button"
            onClick={() => onSelectDoc(doc)}
            title={`带入组包台：${doc.title}`}
            className="inline-flex items-center gap-1.5 px-2 py-1 text-left"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: LAYER_META[doc.layer].barColor }}
            />
            <span className="max-w-[165px] truncate">{doc.title}</span>
          </button>
          <Link
            href={docHref(doc.id)}
            title={`查看原笔记 (${doc.relPath})`}
            className="border-l border-[var(--line-hairline)] px-1.5 py-1 text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
          >
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      ))}
    </div>
  );
}

export function OpportunityRadarView({
  radar,
  packets,
  onSelectForPacker,
  onSelectPacket,
}: OpportunityRadarViewProps) {
  const { summary, unshippedMoatQueue, articlePendingVideoQueue, domainMatrix } = radar;

  return (
    <div className="space-y-6">
      {/* Top Summary Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span>未输出实战壁垒</span>
            <Flame className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
            {summary.unshippedMoatCount}
          </div>
          <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
            `self/projects/` 中尚未关联制作包的项目
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span>长文待转视频</span>
            <Video className="h-4 w-4 text-violet-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
            {summary.articlePendingVideoCount}
          </div>
          <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
            已有 `01-article.md` 待补分镜或推进
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span>制作中制作包</span>
            <Clapperboard className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
            {summary.activePackets}
          </div>
          <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
            共 {summary.totalPackets} 个制作包（`studio/&lt;slug&gt;/`）
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span>已发布 / 复盘</span>
            <CheckCircle2 className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
            {summary.publishedPackets}
          </div>
          <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
            覆盖 {summary.totalDomains} 个知识域
          </p>
        </div>
      </section>

      {/* Two Priority Queues */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Queue 1: Unshipped Moat */}
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
                <Sparkles className="h-4 w-4 text-emerald-600" />
                <span>已有个人实战壁垒 · 尚未对外产出</span>
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                高差异化护城河候选，点击可直接带入「预脱敏组包台」
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-800">
              {unshippedMoatQueue.length}
            </span>
          </div>

          {unshippedMoatQueue.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--ink-secondary)]">
              所有 `self/projects/` 实战项目均已关联至至少一个 Studio 制作包。
            </div>
          ) : (
            <div className="space-y-2.5">
              {unshippedMoatQueue.map((item) => (
                <div
                  key={item.docId}
                  className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/60 p-3 transition hover:border-emerald-300 hover:bg-emerald-50/20"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                          {item.domain}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                          {item.wordCount} 字 · {item.mermaidCount} 图
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-semibold text-[var(--ink-primary)]">
                        {item.title}
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">{item.reason}</p>
                    </div>
                    <Link
                      href={docHref(item.docId)}
                      title={`打开 ${item.relPath}`}
                      className="shrink-0 rounded border border-[var(--line-hairline)] bg-white p-1.5 text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--ink-secondary)]">
                      将带入 {item.preselectedDocIds.length} 篇素材（含{' '}
                      {item.relatedEvergreenWikiIds.length} 篇常青 Wiki）
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectForPacker(item.preselectedDocIds, item.title)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-blue-800"
                    >
                      <Package className="h-3.5 w-3.5" />
                      <span>带入组包台</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Queue 2: Article Pending Video */}
        <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
                <Video className="h-4 w-4 text-violet-600" />
                <span>已有技术长文 · 待转为视频分镜</span>
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                已有 `01-article.md` 母稿但未完成 `02-video-script.md` 或仍在前置阶段
              </p>
            </div>
            <span className="rounded-full bg-violet-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-violet-800">
              {articlePendingVideoQueue.length}
            </span>
          </div>

          {articlePendingVideoQueue.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--ink-secondary)]">
              {packets.length === 0
                ? '尚无 `studio/<slug>/` 制作包，可从左侧实战壁垒队列或下方领域矩阵选素材启动首篇作品。'
                : '暂无待转视频的技术长文，所有已有长文的制作包均已进入分镜或后续阶段。'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {articlePendingVideoQueue.map((item) => {
                const stageMeta = STUDIO_STAGE_META[item.stage];
                const profileMeta = REDACTION_PROFILE_META[item.redactionProfile];
                return (
                  <div
                    key={item.slug}
                    className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/60 p-3 transition hover:border-violet-300 hover:bg-violet-50/20"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${stageMeta.badgeClass}`}
                      >
                        {stageMeta.label}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${profileMeta.badgeClass}`}
                      >
                        {item.redactionProfile}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                        {item.slug}
                      </span>
                    </div>

                    <div className="mt-1 text-sm font-semibold text-[var(--ink-primary)]">
                      {item.title}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">{item.reason}</p>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[var(--ink-secondary)]">
                        长文 {item.articleWordCount} 字 · {item.articleCodeBlockCount} 代码 ·{' '}
                        {item.articleMermaidCount} Mermaid · {item.sceneCount} 分镜
                      </span>
                      <div className="flex items-center gap-2">
                        {item.basedOnDocIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => onSelectForPacker(item.basedOnDocIds, item.title)}
                            className="rounded-lg border border-[var(--line-hairline)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition hover:border-blue-300 hover:bg-blue-50/40"
                          >
                            带入素材
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectPacket(item.slug, 'director')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-violet-800"
                        >
                          <Clapperboard className="h-3.5 w-3.5" />
                          <span>进入导演台</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Domain Opportunity Matrix */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--ink-primary)]">
              领域知识沉淀 × 对外产出矩阵（Opportunity Matrix）
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              点击任意知识文档胶囊或领域「选入组包台」，可自动预选对应素材并切入预脱敏组包台。
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line-hairline)] bg-[var(--bg-tint)] text-xs font-semibold text-[var(--ink-secondary)]">
                  <th className="px-4 py-3">知识领域 (Domain)</th>
                  <th className="px-4 py-3">常青 Wiki</th>
                  <th className="px-4 py-3">个人实战 (Self Projects)</th>
                  <th className="px-4 py-3">原始资料</th>
                  <th className="px-4 py-3">关联制作包 (Studio)</th>
                  <th className="px-4 py-3">机会判断与操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-hairline)] align-top">
                {domainMatrix.map((row) => {
                  const statusMeta = OPPORTUNITY_STATUS_META[row.opportunityStatus];
                  return (
                    <tr key={row.domain} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          disabled={row.suggestedDocIds.length === 0}
                          onClick={() =>
                            row.suggestedDocIds.length > 0 &&
                            onSelectForPacker(row.suggestedDocIds, `领域：${row.domain}`)
                          }
                          className="text-left font-mono text-xs font-semibold text-[var(--ink-primary)] hover:text-[var(--accent-primary)] disabled:cursor-default disabled:hover:text-[var(--ink-primary)]"
                        >
                          {row.domain}
                        </button>
                        <div className="mt-1 font-mono text-[11px] text-[var(--ink-secondary)]">
                          常青 {row.evergreenWikiCount}/{row.totalWikiCount} · 实战{' '}
                          {row.selfProjectsCount}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <SelectableDocPills
                          docs={row.evergreenWikiDocs}
                          emptyLabel={
                            row.totalWikiCount > 0
                              ? `${row.totalWikiCount} 篇消化中`
                              : '—'
                          }
                          onSelectDoc={(doc) => onSelectForPacker([doc.id], doc.title)}
                        />
                      </td>

                      <td className="px-4 py-3.5">
                        <SelectableDocPills
                          docs={row.selfProjectDocs}
                          onSelectDoc={(doc) => onSelectForPacker([doc.id], doc.title)}
                        />
                      </td>

                      <td className="px-4 py-3.5 font-mono text-xs text-[var(--ink-secondary)]">
                        {row.sourcesCount > 0 ? `${row.sourcesCount} 篇` : '—'}
                      </td>

                      <td className="px-4 py-3.5">
                        {row.linkedPackets.length === 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                            <AlertCircle className="h-3.5 w-3.5" />
                            <span>尚无制作包</span>
                          </span>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            {row.linkedPackets.map((pkt) => (
                              <button
                                key={pkt.slug}
                                type="button"
                                onClick={() => onSelectPacket(pkt.slug, 'director')}
                                className="inline-flex items-center gap-1.5 self-start rounded-md border border-[var(--line-hairline)] bg-white px-2 py-1 text-left text-xs transition hover:border-blue-300 hover:bg-blue-50/40"
                              >
                                <span
                                  className={`rounded border px-1 py-0.2 text-[10px] font-medium ${STUDIO_STAGE_META[pkt.stage].badgeClass}`}
                                >
                                  {STUDIO_STAGE_META[pkt.stage].label}
                                </span>
                                <span className="max-w-[160px] truncate font-medium text-[var(--ink-primary)]">
                                  {pkt.title}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-2">
                          <span
                            className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                          {row.suggestedDocIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onSelectForPacker(
                                  row.suggestedDocIds,
                                  `领域：${row.domain}`
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                            >
                              <span>选入 {row.suggestedDocIds.length} 篇至组包台</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
