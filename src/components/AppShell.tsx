'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertCircle,
  BookOpenCheck,
  Clapperboard,
  Compass,
  Landmark,
  ListChecks,
  ListTodo,
  Mic,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useKb } from './KbProvider';
import { BrandLogo } from './BrandLogo';
import { CommandPalette } from './CommandPalette';
import { AiSettingsModal } from './AiSettingsModal';
import { KbRootOnboarding } from './KbRootOnboarding';
import { RevisionQueueDrawer } from './revision/RevisionQueueDrawer';
import { queueBadgeCount } from '@/lib/kb/revision-queue/drawer';
import { OPEN_MODE_META } from '@/lib/kb/ui-meta';
import {
  persistNavCollapsed,
  readNavCollapsed,
  shouldToggleNavRail,
} from '@/lib/kb/nav-rail';

const NAV_RAIL_ID = 'app-nav-rail';

function applyNavCollapsedMarker(collapsed: boolean): void {
  document.documentElement.dataset.navCollapsed = collapsed ? '1' : '0';
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function formatCollapsedDueBadge(count: number): string {
  return count > 99 ? '99+' : String(count);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    corpus,
    sseConnected,
    syncNotice,
    aiStatus,
    aiStatusError,
    aiOverride,
    openMode,
    setPaletteOpen,
    setSettingsOpen,
    refreshCorpus,
    kbSettings,
    revisionQueue,
    openQueueDrawer,
  } = useKb();

  const [navCollapsed, setNavCollapsed] = React.useState(false);
  const [navTransitionReady, setNavTransitionReady] = React.useState(false);

  React.useEffect(() => {
    const stored = readNavCollapsed(safeLocalStorage());
    setNavCollapsed(stored);
    applyNavCollapsedMarker(stored);
  }, []);

  React.useEffect(() => {
    const frame = window.requestAnimationFrame(() => setNavTransitionReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const toggleNavRail = React.useCallback(() => {
    // Read the pre-paint marker: it is always current, even for a click that lands
    // before the mount effect syncs React state from localStorage.
    const next = document.documentElement.dataset.navCollapsed !== '1';
    setNavCollapsed(next);
    persistNavCollapsed(safeLocalStorage(), next);
    applyNavCollapsedMarker(next);
  }, []);

  React.useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        !shouldToggleNavRail({
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          targetTagName: target?.tagName ?? null,
          targetIsContentEditable: target?.isContentEditable ?? false,
          viewportWidth: window.innerWidth,
        })
      ) {
        return;
      }
      event.preventDefault();
      toggleNavRail();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleNavRail]);

  const dueCount = corpus?.dueIds.length ?? 0;
  const totalDocs = corpus?.docs.length ?? 0;
  const queueCount = queueBadgeCount(revisionQueue?.items ?? []);
  const activeProvider =
    aiOverride.provider ?? aiStatus?.activeProvider ?? 'openai-compatible';
  const activeConfigured =
    Boolean(aiOverride.apiKey) ||
    Boolean(aiStatus?.providers[activeProvider]?.configured);
  const providerLabel =
    activeProvider === 'anthropic' ? 'Anthropic' : 'OpenAI 兼容';
  const aiStatusDotClass = aiStatusError
    ? 'bg-red-500'
    : activeConfigured
      ? 'bg-emerald-500'
      : 'bg-amber-400';
  const aiStatusLabel = aiStatusError
    ? 'AI 配置异常'
    : activeConfigured
      ? 'AI 已配置'
      : 'AI 未配置';
  const aiSettingsTitle = `AI 设置 · ${providerLabel} · ${aiStatusLabel}`;
  const toggleNavRailLabel = navCollapsed ? '展开侧栏' : '收起侧栏';
  const syncStatusLabel = sseConnected ? '文件监听实时同步' : '连接同步中';

  const navGroups: Array<{
    key: string;
    title: string;
    items: Array<{
      href: string;
      label: string;
      icon: typeof Compass;
      badge?: number;
      active: boolean;
    }>;
  }> = [
    {
      key: 'library',
      title: 'Library · 知识库',
      items: [
        {
          href: '/',
          label: '今日行动台',
          icon: Compass,
          active: pathname === '/',
        },
        {
          href: '/explore',
          label: '知识网络',
          icon: Network,
          active: pathname.startsWith('/explore'),
        },
      ],
    },
    {
      key: 'learn',
      title: 'Learn · 内化台',
      items: [
        {
          href: '/plans',
          label: '学习计划',
          icon: ListTodo,
          active: pathname.startsWith('/plans'),
        },
        {
          href: '/palace',
          label: '记忆宫殿',
          icon: Landmark,
          active: pathname.startsWith('/palace'),
        },
        {
          href: '/review',
          label: '复习中心',
          icon: BookOpenCheck,
          badge: dueCount > 0 ? dueCount : undefined,
          active: pathname.startsWith('/review'),
        },
        {
          href: '/interview',
          label: '面试排练台',
          icon: Mic,
          active: pathname.startsWith('/interview'),
        },
      ],
    },
    {
      key: 'studio',
      title: 'Studio · 创作中台',
      items: [
        {
          href: '/studio',
          label: '创作中台',
          icon: Clapperboard,
          active: pathname.startsWith('/studio'),
        },
      ],
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] md:flex-row">
      {/* Slim Left Navigation Rail */}
      <aside
        id={NAV_RAIL_ID}
        className={`app-nav-rail flex shrink-0 flex-col overflow-hidden border-b border-[var(--line-hairline)] bg-[var(--bg-surface)] md:sticky md:top-0 md:h-screen md:w-58 md:border-r md:border-b-0 ${
          navTransitionReady
            ? 'transition-[width] duration-[180ms] ease-out motion-reduce:transition-none'
            : ''
        }`}
      >
        <div className="app-nav-brand flex items-center justify-between border-b border-[var(--line-hairline)] px-4 py-3.5">
          <Link href="/" className="group flex items-center gap-2.5" title="返回首页">
            <BrandLogo
              size={30}
              className="shrink-0 rounded-[8px] shadow-sm transition-transform duration-150 group-hover:scale-[1.03]"
            />
            <div className="nav-rail-label">
              <div className="text-sm font-semibold leading-tight tracking-[-0.01em] text-[var(--ink-primary)]">
                Synova · 星脑
              </div>
              <div className="text-[11px] text-[var(--ink-secondary)]">
                {totalDocs > 0 ? `一库三台 · ${totalDocs} 篇索引` : '一库三台工作台'}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="rounded-md border border-[var(--line-hairline)] p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] md:hidden"
            title="应用与模型设置"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={toggleNavRail}
            aria-expanded={!navCollapsed}
            aria-controls={NAV_RAIL_ID}
            aria-label={toggleNavRailLabel}
            title={`${toggleNavRailLabel}（⌘B / Ctrl+B）`}
            className="hidden rounded-md border border-[var(--line-hairline)] p-1.5 text-[var(--ink-secondary)] transition hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)] md:inline-flex"
          >
            {navCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <div className="nav-rail-expanded-only p-3">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex w-full items-center justify-between rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--ink-secondary)] transition hover:border-slate-300 hover:text-[var(--ink-primary)]"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              <span>全文检索…</span>
            </span>
            <kbd className="rounded border border-[var(--line-hairline)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => openQueueDrawer()}
            className="mt-2 flex w-full items-center justify-between rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--ink-secondary)] transition hover:border-slate-300 hover:text-[var(--ink-primary)]"
            title="打开备注队列"
          >
            <span className="flex items-center gap-2">
              <ListChecks className="h-3.5 w-3.5" />
              <span>备注队列</span>
            </span>
            {queueCount > 0 ? (
              <span className="tabular-nums rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                {queueCount > 99 ? '99+' : queueCount}
              </span>
            ) : (
              <span className="text-[10px] text-slate-400">空</span>
            )}
          </button>
        </div>

        <div className="nav-rail-collapsed-only flex-col items-center gap-2 justify-center px-3 py-3">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="全文检索（⌘K）"
            aria-label="全文检索"
            className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-2 text-[var(--ink-secondary)] transition hover:border-slate-300 hover:text-[var(--ink-primary)]"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => openQueueDrawer()}
            title={`备注队列${queueCount > 0 ? `：${queueCount} 条未关闭` : ''}`}
            aria-label={`备注队列${queueCount > 0 ? `，${queueCount} 条未关闭` : ''}`}
            className="relative mt-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-2 text-[var(--ink-secondary)] transition hover:border-slate-300 hover:text-[var(--ink-primary)]"
          >
            <ListChecks className="h-4 w-4" />
            {queueCount > 0 && (
              <span className="absolute -right-1 -top-1 h-4 min-w-4 rounded-full bg-amber-500 px-1 text-center text-[9px] font-semibold leading-4 text-white">
                {queueCount > 99 ? '99+' : queueCount}
              </span>
            )}
          </button>
        </div>

        <nav className="app-nav-nav flex flex-row gap-1 overflow-x-auto px-2 pb-2 md:flex-1 md:flex-col md:gap-3.5 md:overflow-y-auto md:px-3">
          {navGroups.map((group) => (
            <div key={group.key} className="flex flex-row gap-1 md:flex-col md:gap-0.5">
              <div className="nav-rail-label hidden px-3 pb-1 text-[10px] font-semibold tracking-wider text-[var(--ink-secondary)] uppercase md:block">
                {group.title}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const accessibleLabel =
                  item.badge !== undefined
                    ? `${item.label}，待复习 ${item.badge} 篇`
                    : item.label;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-label={accessibleLabel}
                    title={navCollapsed ? accessibleLabel : undefined}
                    className={`app-nav-link flex shrink-0 items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                      item.active
                        ? 'bg-blue-50 text-blue-800'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <span className="relative flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="nav-rail-label">{item.label}</span>
                      {item.badge !== undefined && (
                        <span className="nav-rail-collapsed-only absolute -right-2 -top-2 h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[9px] font-semibold leading-none tabular-nums text-white">
                          {formatCollapsedDueBadge(item.badge)}
                        </span>
                      )}
                    </span>
                    {item.badge !== undefined && (
                      <span className="nav-rail-label tabular-nums rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="nav-rail-expanded-only hidden border-t border-[var(--line-hairline)] p-3 text-xs md:block">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="mb-2 flex w-full items-center justify-between rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-left transition hover:bg-[var(--bg-tint)]"
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span className="truncate font-medium text-[var(--ink-primary)]">
                  {providerLabel}
                </span>
              </span>
              <span className="mt-0.5 block truncate pl-5 text-[10px] text-[var(--ink-secondary)]">
                打开方式：{OPEN_MODE_META[openMode].shortLabel}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${aiStatusDotClass}`} />
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
            </span>
          </button>

          <div className="flex items-center justify-between px-1 text-[11px] text-[var(--ink-secondary)]">
            <span className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  sseConnected ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              <span>{syncStatusLabel}</span>
            </span>
            <button
              type="button"
              onClick={() => void refreshCorpus('已手动刷新索引')}
              title="立即重新索引"
              className="rounded p-1 hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="nav-rail-collapsed-only flex-col items-center gap-2 border-t border-[var(--line-hairline)] py-3">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title={aiSettingsTitle}
            aria-label={aiSettingsTitle}
            className="relative rounded-md border border-[var(--line-hairline)] p-2 text-[var(--ink-secondary)] transition hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span
              className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ${aiStatusDotClass}`}
            />
          </button>
          <button
            type="button"
            onClick={() => void refreshCorpus('已手动刷新索引')}
            title={`${syncStatusLabel} · 立即重新索引`}
            aria-label={`${syncStatusLabel}，立即重新索引`}
            className="relative rounded-md border border-[var(--line-hairline)] p-2 text-[var(--ink-secondary)] transition hover:bg-[var(--bg-tint)] hover:text-[var(--ink-primary)]"
          >
            <RefreshCw className="h-4 w-4" />
            <span
              className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ${
                sseConnected ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1">
        {kbSettings && !kbSettings.valid && (
          <div className="mx-5 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              未配置有效的知识库目录，阅读、搜索与复习暂不可用。
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-800"
            >
              去设置
            </button>
          </div>
        )}
        {syncNotice && (
          <div className="fixed right-5 top-4 z-40 rounded-lg border border-blue-200 bg-white px-3.5 py-2 text-xs font-medium text-blue-800 shadow-lg">
            {syncNotice}
          </div>
        )}
        {children}
      </main>

      <CommandPalette />
      <AiSettingsModal />
      <KbRootOnboarding />
      <RevisionQueueDrawer />
    </div>
  );
}
