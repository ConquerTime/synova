'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  BookMarked,
  BookOpen,
  ClipboardList,
  Flame,
  Mic,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { setProvenanceCatalog } from '@/lib/interview/provenance-highlighter';
import {
  fetchInterviewCorpus,
  recordInterviewRehearsal,
  updateInterviewCardProgress,
} from '@/lib/interview/client-api';
import { pickDefaultScriptId } from '@/lib/interview/script-selection';
import type { InterviewCorpusPayload, MasteryStatus } from '@/lib/interview/types';
import { EmergencyCheatSheet } from './EmergencyCheatSheet';
import {
  InterviewCommandPalette,
  type InterviewPaletteTarget,
} from './InterviewCommandPalette';
import { InterviewDebriefsView } from './InterviewDebriefsView';
import { KnowledgeDeck } from './KnowledgeDeck';
import { MockArena } from './MockArena';
import { RehearsalStudio } from './RehearsalStudio';
import { StoryBankView } from './StoryBankView';

type ActiveTab = 'rehearsal' | 'emergency' | 'knowledge' | 'arena' | 'stories' | 'debriefs';

const VALID_TABS = new Set<ActiveTab>([
  'rehearsal',
  'emergency',
  'knowledge',
  'arena',
  'stories',
  'debriefs',
]);

export function InterviewStudioShell() {
  const { corpus: kbCorpus, paletteOpen: kbPaletteOpen, settingsOpen } = useKb();
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get('tab') as ActiveTab | null;

  const [corpus, setCorpus] = useState<InterviewCorpusPayload | null>(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<ActiveTab>(
    initialTabParam && VALID_TABS.has(initialTabParam) ? initialTabParam : 'rehearsal'
  );
  const [selectedScriptId, setSelectedScriptId] = useState('');
  const [emergencyFilter, setEmergencyFilter] = useState('all');
  const [initialCardId, setInitialCardId] = useState<string | null>(null);
  const [initialChapterId, setInitialChapterId] = useState<string | null>(null);
  const [interviewPaletteOpen, setInterviewPaletteOpen] = useState(false);
  const [liveUpdateNotice, setLiveUpdateNotice] = useState('');
  const [syncing, setSyncing] = useState(false);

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
        const data = await fetchInterviewCorpus();
        const changed =
          lastGeneratedAtRef.current !== '' && data.generatedAt !== lastGeneratedAtRef.current;
        if (!opts?.onlyIfChanged || changed || lastGeneratedAtRef.current === '') {
          lastGeneratedAtRef.current = data.generatedAt;
          setProvenanceCatalog(data.provenanceCatalog);
          setCorpus(data);
          setSelectedScriptId((prev) =>
            data.scripts.some((s) => s.id === prev) ? prev : pickDefaultScriptId(data.scripts)
          );
          if (opts?.notice) {
            showNotice(opts.notice);
          } else if (opts?.onlyIfChanged && changed) {
            showNotice('检测到原稿更新，已同步最新面试语料');
          }
        }
        setError('');
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载面试语料库失败');
      } finally {
        setSyncing(false);
      }
    },
    [showNotice]
  );

  useEffect(() => {
    void reloadCorpus();
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, [reloadCorpus]);

  // Reuse second-brain's existing SSE chokidar sync via KbProvider's corpus.updatedAt
  useEffect(() => {
    const nextKbTs = kbCorpus?.updatedAt ?? '';
    if (!nextKbTs) return;
    if (lastKbUpdatedAtRef.current && lastKbUpdatedAtRef.current !== nextKbTs) {
      void reloadCorpus({ onlyIfChanged: true });
    }
    lastKbUpdatedAtRef.current = nextKbTs;
  }, [kbCorpus?.updatedAt, reloadCorpus]);

  // Sync automatically when returning to the browser tab
  useEffect(() => {
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void reloadCorpus({ onlyIfChanged: true });
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [reloadCorpus]);

  // Scoped shortcuts: Cmd/Ctrl+Shift+K (interview search), Cmd/Ctrl+E (emergency cheat sheet)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setInterviewPaletteOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setActiveTab((prev) => (prev === 'emergency' ? 'rehearsal' : 'emergency'));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const stats = useMemo(() => {
    if (!corpus) return { dueCount: 0, gapCount: 0, strongCount: 0, totalCards: 0 };
    const today = new Date().toISOString().slice(0, 10);
    let dueCount = 0;
    let gapCount = 0;
    let strongCount = 0;
    for (const c of corpus.cards) {
      const prog = corpus.state.cards[c.id];
      const st = prog?.status ?? c.seedStatus ?? 'untested';
      if (st === 'gap') {
        gapCount++;
        dueCount++;
      } else if (st === 'strong') {
        strongCount++;
        if (prog?.dueDate && prog.dueDate <= today) dueCount++;
      } else if (st === 'partial') {
        if ((prog?.dueDate ?? c.seedNextReview ?? '9999') <= today) dueCount++;
      }
    }
    return { dueCount, gapCount, strongCount, totalCards: corpus.cards.length };
  }, [corpus]);

  const handleRateCard = async (
    cardId: string,
    status: MasteryStatus,
    notes?: string,
    durationSeconds?: number
  ) => {
    const nextState = await updateInterviewCardProgress({
      cardId,
      status,
      notes,
      durationSeconds,
    });
    setCorpus((prev) => (prev ? { ...prev, state: nextState } : prev));
  };

  const handleRecordRehearsal = async (payload: {
    scriptId: string;
    durationSeconds?: number;
    targetSeconds?: number;
    mode?: 'read' | 'skeleton' | 'cloze';
    checkedHooks?: string[];
    hardSegmentIds?: string[];
    logRun?: boolean;
  }) => {
    const nextState = await recordInterviewRehearsal(payload);
    setCorpus((prev) => (prev ? { ...prev, state: nextState } : prev));
  };

  const handlePaletteSelect = (target: InterviewPaletteTarget) => {
    if (target.kind === 'script') {
      setSelectedScriptId(target.scriptId);
      setActiveTab('rehearsal');
    } else if (target.kind === 'emergency') {
      setEmergencyFilter(target.projectSlug);
      setActiveTab('emergency');
    } else if (target.kind === 'card') {
      setInitialCardId(target.cardId);
      setActiveTab('knowledge');
    } else if (target.kind === 'chapter') {
      setInitialChapterId(target.chapterId);
      setActiveTab('knowledge');
    }
  };

  if (error) {
    return (
      <div className="mx-auto max-w-7xl px-6 py-10">
        <div className="max-w-md rounded-xl border border-[#FECACA] bg-[var(--bg-surface)] p-5 text-sm text-[#B91C1C]">
          <div className="font-bold">面试排练台加载异常</div>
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
        正在解析 second-brain 面试语料与 A/B/C/D 口径红线…
      </div>
    );
  }

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    desc: string;
    icon: typeof Mic;
    badge?: string;
  }> = [
    {
      id: 'rehearsal',
      label: '排练台 · 背面试稿',
      desc: `${corpus.scripts.length} 份口述稿 · 骨架/挖空/计时`,
      icon: Mic,
    },
    {
      id: 'emergency',
      label: '5 分钟急救速查台',
      desc: '⌘E · 口径红线/60s稿/快跳',
      icon: ShieldAlert,
    },
    {
      id: 'knowledge',
      label: '知识点与链路闪卡',
      desc: `${corpus.cards.length} 题 · 八股/全栈图/项目深挖`,
      icon: BookOpen,
    },
    {
      id: 'arena',
      label: '模拟面试场',
      desc: '闭卷抽卷 · 踩坑对照 · AI 追问',
      icon: Flame,
      badge: stats.dueCount > 0 ? `${stats.dueCount} 待补` : undefined,
    },
    {
      id: 'stories',
      label: '故事库',
      desc: `${(corpus.stories ?? []).length} 个 STAR 故事 · A/B/C/D 溯源`,
      icon: BookMarked,
    },
    {
      id: 'debriefs',
      label: '面试复盘',
      desc: `${(corpus.debriefs ?? []).length} 场真实复盘 · 优先级与薄弱点`,
      icon: ClipboardList,
    },
  ];

  const lanHint = corpus.lanUrls.find((u) => !u.includes('localhost'));
  const modalOpen = interviewPaletteOpen || kbPaletteOpen || settingsOpen;

  return (
    <div className="mx-auto max-w-7xl px-5 py-6 sm:px-6">
      {/* Studio Header & Sub-Navigation */}
      <header className="mb-5 space-y-4 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        {!corpus.profile.configured && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
            <div className="font-semibold">尚未配置 Interview profile</div>
            <p className="mt-1">
              在私有 KB 的 <code className="font-mono">{corpus.profile.path}</code> 中配置项目后，
              这里会生成项目 tabs、60s/2min 稿与口径高亮。字段与示例见
              <code className="mx-1 font-mono">doc-templates/README.md</code>
              与 <code className="font-mono">kb-template/self/projects/_interview-profile.example.json</code>。
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg font-bold tracking-tight text-[var(--ink-primary)]">
                面试排练台
              </h1>
              <button
                type="button"
                onClick={() =>
                  void reloadCorpus({ notice: '已从 second-brain 磁盘同步最新 Markdown 原稿' })
                }
                title="点击立即同步最新 .md 内容"
                className="inline-flex items-center gap-1 rounded-full bg-[#E7F6EC] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#136C3E] transition-colors hover:bg-[#d3f0dd]"
              >
                <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? '同步中' : '实时同步'}</span>
              </button>
              {lanHint && (
                <span
                  className="hidden items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-secondary)] lg:inline-flex"
                  title="同局域网手机浏览器可直接打开背稿"
                >
                  <Smartphone className="h-3 w-3 text-[var(--accent-primary)]" />
                  <span>{lanHint}</span>
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              只读解析 second-brain 四层目录（self / wiki / spaces / sources）· 独立状态落盘{' '}
              <code className="font-mono">.kb/interview-*</code>
            </p>
          </div>

          {/* Right Controls: Interview Search & Stats */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-3 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs">
              <span>
                待补{' '}
                <strong className="tabular-nums text-[#B91C1C]">{stats.dueCount}</strong>
              </span>
              <span className="text-[var(--line-hairline)]">|</span>
              <span>
                已稳 <strong className="tabular-nums text-[#136C3E]">{stats.strongCount}</strong>
              </span>
              <span className="text-[var(--line-hairline)]">|</span>
              <span>
                题库 <strong className="tabular-nums text-[var(--ink-primary)]">{stats.totalCards}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setInterviewPaletteOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)]/50 hover:text-[var(--ink-primary)]"
            >
              <Search className="h-3.5 w-3.5" />
              <span>搜口径 / 追问</span>
              <kbd className="rounded border border-[var(--line-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                ⌘⇧K
              </kbd>
            </button>
          </div>
        </div>

        {/* Sub-view Tabs */}
        <nav className="grid grid-cols-2 gap-2 lg:grid-cols-3">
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
                      <span className="rounded bg-[#FEE2E2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#B91C1C]">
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

      {activeTab === 'rehearsal' && (
        <RehearsalStudio
          scripts={corpus.scripts}
          state={corpus.state}
          selectedScriptId={selectedScriptId}
          hotkeyDisabled={modalOpen}
          onSelectScript={setSelectedScriptId}
          onRecordRehearsal={handleRecordRehearsal}
        />
      )}

      {activeTab === 'emergency' && (
        <EmergencyCheatSheet
          projectOverviews={corpus.projectOverviews}
          cards={corpus.cards}
          scriptIds={corpus.scripts.map((script) => script.id)}
          initialFilter={emergencyFilter}
          onJumpToScript={(scriptId) => {
            setSelectedScriptId(scriptId);
            setActiveTab('rehearsal');
          }}
        />
      )}

      {activeTab === 'knowledge' && (
        <KnowledgeDeck
          cards={corpus.cards}
          chapters={corpus.chapters}
          state={corpus.state}
          initialCardId={initialCardId}
          initialChapterId={initialChapterId}
          hotkeyDisabled={modalOpen}
          onClearInitial={() => {
            setInitialCardId(null);
            setInitialChapterId(null);
          }}
          onRateCard={handleRateCard}
        />
      )}

      {activeTab === 'arena' && (
        <MockArena
          cards={corpus.cards}
          projectOverviews={corpus.projectOverviews}
          companyTags={corpus.profile.companyTags}
          state={corpus.state}
          onRateCard={handleRateCard}
        />
      )}

      {activeTab === 'stories' && <StoryBankView stories={corpus.stories ?? []} />}

      {activeTab === 'debriefs' && (
        <InterviewDebriefsView debriefs={corpus.debriefs ?? []} />
      )}

      <InterviewCommandPalette
        open={interviewPaletteOpen}
        onClose={() => setInterviewPaletteOpen(false)}
        scripts={corpus.scripts}
        cards={corpus.cards}
        chapters={corpus.chapters}
        provenanceCatalog={corpus.provenanceCatalog}
        onSelect={handlePaletteSelect}
      />
    </div>
  );
}
