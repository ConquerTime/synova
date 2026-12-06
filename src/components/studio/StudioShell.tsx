'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Clapperboard,
  Package,
  Radar,
  RefreshCw,
  Rocket,
  ShieldCheck,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { fetchStudioCorpus } from '@/lib/studio/client-api';
import {
  REDACTION_PROFILE_META,
  STUDIO_STAGE_META,
  type StudioCorpusPayload,
  type StudioPacketSummary,
} from '@/lib/studio/types';
import { ContextPackerView } from './ContextPackerView';
import { OpportunityRadarView } from './OpportunityRadarView';
import { PipelineFlywheelView } from './PipelineFlywheelView';
import { PublishGateView } from './PublishGateView';
import { StoryboardDirectorView } from './StoryboardDirectorView';

export type StudioTab = 'radar' | 'packer' | 'gate' | 'director' | 'pipeline';

const VALID_TABS = new Set<StudioTab>(['radar', 'packer', 'gate', 'director', 'pipeline']);

export function StudioShell() {
  const { corpus: kbCorpus } = useKb();
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get('tab') as StudioTab | null;
  const initialSlugParam = searchParams.get('slug');

  const [corpus, setCorpus] = useState<StudioCorpusPayload | null>(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<StudioTab>(
    initialTabParam && VALID_TABS.has(initialTabParam) ? initialTabParam : 'radar'
  );
  const [selectedSlug, setSelectedSlug] = useState<string>(initialSlugParam ?? '');
  const [preselectedDocIds, setPreselectedDocIds] = useState<string[]>([]);
  const [packerSourceLabel, setPackerSourceLabel] = useState<string>('');
  const [syncing, setSyncing] = useState(false);
  const [liveUpdateNotice, setLiveUpdateNotice] = useState('');

  const noticeTimerRef = useRef<number | null>(null);
  const lastGeneratedAtRef = useRef<string>('');
  const lastKbUpdatedAtRef = useRef<string>('');

  const showNotice = useCallback((msg: string) => {
    setLiveUpdateNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => setLiveUpdateNotice(''), 4000);
  }, []);

  const reloadCorpus = useCallback(
    async (opts?: { notice?: string; onlyIfChanged?: boolean }) => {
      setSyncing(true);
      try {
        const data = await fetchStudioCorpus();
        const changed =
          lastGeneratedAtRef.current !== '' && data.generatedAt !== lastGeneratedAtRef.current;
        if (!opts?.onlyIfChanged || changed || lastGeneratedAtRef.current === '') {
          lastGeneratedAtRef.current = data.generatedAt;
          setCorpus(data);
          setSelectedSlug((prev) => {
            if (prev && data.packets.some((p) => p.slug === prev)) return prev;
            if (initialSlugParam && data.packets.some((p) => p.slug === initialSlugParam)) {
              return initialSlugParam;
            }
            return data.packets[0]?.slug ?? '';
          });
          if (opts?.notice) {
            showNotice(opts.notice);
          } else if (opts?.onlyIfChanged && changed) {
            showNotice('检测到 studio/ 或知识库更新，已自动热同步');
          }
        }
        setError('');
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载 Studio 创作中台失败');
      } finally {
        setSyncing(false);
      }
    },
    [initialSlugParam, showNotice]
  );

  useEffect(() => {
    void reloadCorpus();
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, [reloadCorpus]);

  // React to core KB SSE updates via KbProvider
  useEffect(() => {
    const nextKbTs = kbCorpus?.updatedAt ?? '';
    if (!nextKbTs) return;
    if (lastKbUpdatedAtRef.current && lastKbUpdatedAtRef.current !== nextKbTs) {
      void reloadCorpus({ onlyIfChanged: true });
    }
    lastKbUpdatedAtRef.current = nextKbTs;
  }, [kbCorpus?.updatedAt, reloadCorpus]);

  // Auto-sync on window focus, visibility change, and gentle background polling for studio/ edits
  useEffect(() => {
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void reloadCorpus({ onlyIfChanged: true });
      }
    };
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void reloadCorpus({ onlyIfChanged: true });
      }
    }, 15000);

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [reloadCorpus]);

  const selectedPacket: StudioPacketSummary | null = useMemo(() => {
    if (!corpus || corpus.packets.length === 0) return null;
    return corpus.packets.find((p) => p.slug === selectedSlug) ?? corpus.packets[0] ?? null;
  }, [corpus, selectedSlug]);

  const handleSelectForPacker = useCallback((docIds: string[], sourceLabel: string) => {
    const unique = Array.from(new Set(docIds));
    setPreselectedDocIds(unique);
    setPackerSourceLabel(sourceLabel);
    setActiveTab('packer');
  }, []);

  const handlePreselectedChange = useCallback((docIds: string[]) => {
    const unique = Array.from(new Set(docIds));
    setPreselectedDocIds(unique);
    if (unique.length === 0) {
      setPackerSourceLabel('');
    }
  }, []);

  const handlePacketCreated = useCallback(
    async (slug: string, targetTab?: 'gate' | 'director') => {
      if (targetTab) {
        setSelectedSlug(slug);
        setActiveTab(targetTab);
        return;
      }
      await reloadCorpus({
        notice: `已初始化 studio/${slug}/00-brief.md`,
      });
      setSelectedSlug(slug);
    },
    [reloadCorpus]
  );

  const handleSelectPacket = useCallback(
    (slug: string, targetTab?: 'gate' | 'director' | 'pipeline') => {
      setSelectedSlug(slug);
      if (targetTab) {
        setActiveTab(targetTab);
      }
    },
    []
  );

  if (error) {
    return (
      <div className="mx-auto max-w-7xl px-6 py-10">
        <div className="max-w-md rounded-xl border border-[#FECACA] bg-[var(--bg-surface)] p-5 text-sm text-[#B91C1C]">
          <div className="font-bold">创作中台加载异常</div>
          <p className="mt-1">{error}</p>
          <button
            type="button"
            onClick={() => void reloadCorpus()}
            className="mt-3 rounded bg-[var(--ink-primary)] px-3 py-1.5 text-xs text-white"
          >
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!corpus) {
    return (
      <div className="p-8 text-sm text-[var(--ink-secondary)]">
        正在扫描 studio/ 制作包与知识库选题雷达…
      </div>
    );
  }

  const radarActionCount =
    corpus.radar.summary.unshippedMoatCount + corpus.radar.summary.articlePendingVideoCount;

  const navItems: Array<{
    id: StudioTab;
    label: string;
    desc: string;
    icon: typeof Radar;
    badge?: string;
  }> = [
    {
      id: 'radar',
      label: '选题雷达',
      desc: '实战壁垒与长文待转视频机会',
      icon: Radar,
      badge: radarActionCount > 0 ? `${radarActionCount} 建议` : undefined,
    },
    {
      id: 'packer',
      label: '预脱敏组包',
      desc: 'Gate 0 · 选素材生成 00-brief',
      icon: Package,
      badge: preselectedDocIds.length > 0 ? `已选 ${preselectedDocIds.length}` : undefined,
    },
    {
      id: 'gate',
      label: '脱敏与口径安检门',
      desc: 'Gate 1 / 2 / 3 放行校验',
      icon: ShieldCheck,
    },
    {
      id: 'director',
      label: '长文→视频导演台',
      desc: '双轨分镜 · 提词排练 · 交接导出',
      icon: Clapperboard,
    },
    {
      id: 'pipeline',
      label: '发布台账与回流',
      desc: '多平台产出与评论区知识回流',
      icon: Rocket,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl px-5 py-6 sm:px-6">
      {/* Studio Header & 5-Tab Workbench Nav */}
      <header className="mb-5 space-y-4 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg font-bold tracking-tight text-[var(--ink-primary)]">
                创作中台（Content Studio）
              </h1>
              <button
                type="button"
                onClick={() =>
                  void reloadCorpus({
                    notice: '已从磁盘热同步最新 Studio 制作包与选题雷达',
                  })
                }
                title="立即扫描 studio/ 与核心四层最新 Markdown"
                className="inline-flex items-center gap-1 rounded-full bg-[#E7F6EC] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#136C3E] transition-colors hover:bg-[#d3f0dd]"
              >
                <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? '同步中' : '热同步'}</span>
              </button>
            </div>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              只读消费四层知识库 · 第 5 层制作包{' '}
              <code className="font-mono">studio/&lt;slug&gt;/</code> · 绝不监听仓外目录
            </p>
          </div>

          {/* Right Controls: Packet Switcher & Counters */}
          <div className="flex flex-wrap items-center gap-2.5">
            {corpus.packets.length > 0 ? (
              <label className="flex items-center gap-2 text-xs text-[var(--ink-secondary)]">
                <span className="hidden sm:inline">当前制作包</span>
                <select
                  value={selectedPacket?.slug ?? ''}
                  onChange={(e) => setSelectedSlug(e.target.value)}
                  className="max-w-[280px] rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  {corpus.packets.map((pkt) => (
                    <option key={pkt.slug} value={pkt.slug}>
                      {pkt.title} ({pkt.slug}) · {STUDIO_STAGE_META[pkt.stage].label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--ink-secondary)]">
                暂无 studio/&lt;slug&gt;/ 制作包
              </span>
            )}

            {selectedPacket && (
              <div className="hidden items-center gap-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] md:flex">
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${STUDIO_STAGE_META[selectedPacket.stage].badgeClass}`}
                >
                  {STUDIO_STAGE_META[selectedPacket.stage].label}
                </span>
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${REDACTION_PROFILE_META[selectedPacket.redactionProfile].badgeClass}`}
                >
                  {selectedPacket.redactionProfile}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 5 Workbench Tabs */}
        <nav className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]/50 text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)]'
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    active ? 'text-[var(--accent-primary)]' : 'text-[var(--ink-secondary)]'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-bold">{item.label}</span>
                    {item.badge && (
                      <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-800">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 hidden truncate text-[11px] text-[var(--ink-secondary)] sm:block">
                    {item.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>
      </header>

      {liveUpdateNotice && (
        <div className="mb-4 rounded-lg border border-[#BFDBFE] bg-[#E8F0FE] px-3.5 py-2 text-xs font-medium text-[#1D4ED8]">
          {liveUpdateNotice}
        </div>
      )}

      {activeTab === 'radar' && (
        <OpportunityRadarView
          radar={corpus.radar}
          packets={corpus.packets}
          onSelectForPacker={handleSelectForPacker}
          onSelectPacket={handleSelectPacket}
        />
      )}

      {activeTab === 'packer' && (
        <ContextPackerView
          kbDocs={corpus.kbDocs}
          preselectedDocIds={preselectedDocIds}
          packerSourceLabel={packerSourceLabel}
          redactionConfigStatus={corpus.redactionConfigStatus}
          onPreselectedChange={handlePreselectedChange}
          onPacketCreated={handlePacketCreated}
        />
      )}

      {activeTab === 'gate' && (
        <PublishGateView
          packet={selectedPacket}
          packetState={selectedPacket ? corpus.state?.packets?.[selectedPacket.slug] : undefined}
          corpusUpdatedAt={corpus.generatedAt}
          onAuditCompleted={() => reloadCorpus({ notice: 'Gate 3 AI 语义审计已完成并归档' })}
        />
      )}

      {activeTab === 'director' && (
        <StoryboardDirectorView
          packet={selectedPacket}
          packetState={selectedPacket ? corpus.state?.packets?.[selectedPacket.slug] : undefined}
          onStateUpdated={(notice) => reloadCorpus({ notice })}
          onWorkspaceChanged={() => reloadCorpus({ notice: '外部工作区状态已刷新' })}
        />
      )}

      {activeTab === 'pipeline' && (
        <PipelineFlywheelView
          packets={corpus.packets}
          selectedPacket={selectedPacket}
          kbDocs={corpus.kbDocs}
          stateFile={corpus.state}
          onSelectPacket={handleSelectPacket}
          onStateUpdated={(notice) => reloadCorpus({ notice })}
        />
      )}
    </div>
  );
}
