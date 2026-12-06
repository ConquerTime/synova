'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  Sparkles,
  Star,
} from 'lucide-react';
import { useKb } from '@/components/KbProvider';
import { findProvenanceMatches } from '@/lib/interview/provenance-highlighter';
import type {
  ClozeToken,
  OralScript,
  ProjectSlug,
  InterviewReviewState,
  ScriptSegment,
} from '@/lib/interview/types';
import { docHref } from '@/lib/kb/ui-meta';
import { PacingTimerBar, formatMmSs } from './PacingTimerBar';
import { ProvenanceBadge } from './ProvenanceBadge';

type PracticeMode = 'read' | 'skeleton' | 'cloze';

function renderInlineBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={idx}
          className="rounded bg-[var(--accent-soft)] px-1 font-bold text-[#0B193D]"
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderReadParagraph(rawMarkdown: string, projectSlug: ProjectSlug) {
  const parts = rawMarkdown.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    const isBold = part.startsWith('**') && part.endsWith('**') && part.length > 4;
    const text = isBold ? part.slice(2, -2) : part;
    const matches = findProvenanceMatches(text, projectSlug);

    const renderedInner =
      matches.length === 0
        ? text
        : (() => {
            const nodes = [];
            let cur = 0;
            matches.forEach((m, mi) => {
              if (m.start > cur) nodes.push(text.slice(cur, m.start));
              nodes.push(
                <ProvenanceBadge key={`${idx}-${mi}`} entry={m.entry} displayText={m.text} />
              );
              cur = m.end;
            });
            if (cur < text.length) nodes.push(text.slice(cur));
            return nodes;
          })();

    if (isBold) {
      return (
        <strong
          key={idx}
          className="rounded bg-[var(--accent-soft)] px-1 font-bold text-[#0B193D]"
        >
          {renderedInner}
        </strong>
      );
    }
    return <span key={idx}>{renderedInner}</span>;
  });
}

function renderSkeletonParagraph(
  seg: ScriptSegment,
  projectSlug: ProjectSlug,
  revealed: boolean
) {
  if (revealed) {
    return renderReadParagraph(seg.rawMarkdown, projectSlug);
  }

  const parts = seg.rawMarkdown.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    const isBold = part.startsWith('**') && part.endsWith('**') && part.length > 4;
    if (isBold) {
      const inner = part.slice(2, -2);
      return (
        <strong
          key={idx}
          className="mx-0.5 inline rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-bold text-[#0B193D] ring-1 ring-[#C7D7FE]"
        >
          {inner}
        </strong>
      );
    }
    const subParts = part.split(/([，。；：！？\n]+)/g);
    return (
      <span key={idx}>
        {subParts.map((sp, si) => {
          if (!sp) return null;
          if (/^[，。；：！？\s\n]+$/.test(sp)) {
            return (
              <span key={si} className="text-[var(--ink-secondary)]/50">
                {sp}
              </span>
            );
          }
          return (
            <span
              key={si}
              className="mx-0.5 inline select-none rounded bg-[var(--bg-tint)] px-1 text-transparent transition-colors hover:bg-[#e2e7ef]"
              title="点击该段或按 Space 揭开原句"
            >
              {sp}
            </span>
          );
        })}
      </span>
    );
  });
}

interface ClozePiece {
  text: string;
  token?: ClozeToken;
  key: string;
}

function buildClozePieces(seg: ScriptSegment): ClozePiece[] {
  const plain = seg.plainText;
  const sorted = [...seg.clozeTokens].sort((a, b) => b.text.length - a.text.length);
  const ranges: Array<{ start: number; end: number; token: ClozeToken }> = [];

  for (const tok of sorted) {
    let from = 0;
    while (from < plain.length) {
      const idx = plain.indexOf(tok.text, from);
      if (idx === -1) break;
      const start = idx;
      const end = idx + tok.text.length;
      const overlaps = ranges.some((r) => !(end <= r.start || start >= r.end));
      if (!overlaps) {
        ranges.push({ start, end, token: tok });
      }
      from = end;
    }
  }

  ranges.sort((a, b) => a.start - b.start);
  const pieces: ClozePiece[] = [];
  let cursor = 0;
  ranges.forEach((r, idx) => {
    if (r.start > cursor) {
      pieces.push({ text: plain.slice(cursor, r.start), key: `txt-${idx}-${cursor}` });
    }
    pieces.push({
      text: r.token.text,
      token: r.token,
      key: `blank-${seg.id}-${idx}`,
    });
    cursor = r.end;
  });
  if (cursor < plain.length) {
    pieces.push({ text: plain.slice(cursor), key: `tail-${cursor}` });
  }
  return pieces;
}

export function RehearsalStudio({
  scripts,
  state,
  selectedScriptId,
  hotkeyDisabled = false,
  onSelectScript,
  onRecordRehearsal,
}: {
  scripts: OralScript[];
  state: InterviewReviewState;
  selectedScriptId: string;
  hotkeyDisabled?: boolean;
  onSelectScript: (scriptId: string) => void;
  onRecordRehearsal: (payload: {
    scriptId: string;
    durationSeconds?: number;
    targetSeconds?: number;
    mode?: PracticeMode;
    checkedHooks?: string[];
    hardSegmentIds?: string[];
    logRun?: boolean;
  }) => Promise<void>;
}) {
  const { openLocalFile } = useKb();

  const currentScript = useMemo(
    () => scripts.find((s) => s.id === selectedScriptId) ?? scripts[0],
    [scripts, selectedScriptId]
  );

  const projectTabs = useMemo(() => {
    const map = new Map<ProjectSlug, { slug: ProjectSlug; title: string; scripts: OralScript[] }>();
    for (const s of scripts) {
      if (!map.has(s.projectSlug)) {
        map.set(s.projectSlug, { slug: s.projectSlug, title: s.projectTitle, scripts: [] });
      }
      map.get(s.projectSlug)!.scripts.push(s);
    }
    return [...map.values()];
  }, [scripts]);

  const activeProjectTab =
    projectTabs.find((p) => p.slug === currentScript?.projectSlug) ?? projectTabs[0];

  const [mode, setMode] = useState<PracticeMode>('skeleton');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [running, setRunning] = useState(false);
  const [revealedSegIds, setRevealedSegIds] = useState<Set<string>>(new Set());
  const [revealedBlankKeys, setRevealedBlankKeys] = useState<Set<string>>(new Set());
  const [checkedHooks, setCheckedHooks] = useState<Set<string>>(new Set());
  const [expandedHookIdx, setExpandedHookIdx] = useState<number | null>(0);
  const [showCalibrations, setShowCalibrations] = useState(false);
  const [savedToast, setSavedToast] = useState<string>('');

  const scriptProgress = currentScript ? state.scripts[currentScript.id] : undefined;
  const hardSegSet = useMemo(
    () => new Set(scriptProgress?.hardSegmentIds ?? []),
    [scriptProgress]
  );

  useEffect(() => {
    setRunning(false);
    setElapsedSeconds(0);
    setRevealedSegIds(new Set());
    setRevealedBlankKeys(new Set());
    setCheckedHooks(new Set());
    setSavedToast('');
  }, [currentScript?.id]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const clozeMap = useMemo(() => {
    const m = new Map<string, ClozePiece[]>();
    for (const seg of currentScript?.segments ?? []) {
      m.set(seg.id, buildClozePieces(seg));
    }
    return m;
  }, [currentScript]);

  const revealNext = useCallback(() => {
    if (!currentScript) return;
    if (mode === 'skeleton') {
      const nextSeg = currentScript.segments.find((s) => !revealedSegIds.has(s.id));
      if (nextSeg) {
        setRevealedSegIds((prev) => new Set(prev).add(nextSeg.id));
      }
    } else if (mode === 'cloze') {
      for (const seg of currentScript.segments) {
        const pieces = clozeMap.get(seg.id) ?? [];
        const nextBlank = pieces.find((p) => p.token && !revealedBlankKeys.has(p.key));
        if (nextBlank) {
          setRevealedBlankKeys((prev) => new Set(prev).add(nextBlank.key));
          return;
        }
      }
    }
  }, [currentScript, mode, revealedSegIds, revealedBlankKeys, clozeMap]);

  useEffect(() => {
    if (hotkeyDisabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setRunning((v) => !v);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        setRunning(false);
        setElapsedSeconds(0);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setMode((prev) => (prev === 'read' ? 'skeleton' : prev === 'skeleton' ? 'cloze' : 'read'));
      } else if (e.code === 'Space') {
        if (mode !== 'read') {
          e.preventDefault();
          revealNext();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, revealNext, hotkeyDisabled]);

  if (!currentScript) {
    return <div className="p-6 text-sm text-[var(--ink-secondary)]">暂无已解析的项目面试稿。</div>;
  }

  const toggleHardSegment = async (segId: string) => {
    const next = new Set(hardSegSet);
    if (next.has(segId)) next.delete(segId);
    else next.add(segId);
    await onRecordRehearsal({
      scriptId: currentScript.id,
      hardSegmentIds: Array.from(next),
      logRun: false,
    });
  };

  const handleSaveRun = async () => {
    setRunning(false);
    await onRecordRehearsal({
      scriptId: currentScript.id,
      durationSeconds: elapsedSeconds,
      targetSeconds: currentScript.targetSeconds,
      mode,
      checkedHooks: Array.from(checkedHooks),
      hardSegmentIds: Array.from(hardSegSet),
      logRun: true,
    });
    const ok = elapsedSeconds <= currentScript.targetSeconds;
    setSavedToast(
      `已记录本次用时 ${formatMmSs(elapsedSeconds)}（${ok ? '目标时间内达标' : '超出目标时间，下次精简枝节'}）`
    );
  };

  const allSegmentsRevealed = currentScript.segments.every((s) => revealedSegIds.has(s.id));

  return (
    <div className="flex flex-col gap-4">
      {/* Project + Variant Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {projectTabs.map((proj) => {
              const active = proj.slug === activeProjectTab?.slug;
              return (
                <button
                  key={proj.slug}
                  type="button"
                  onClick={() => onSelectScript(proj.scripts[0].id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--ink-primary)] text-white'
                      : 'border border-[var(--line-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {proj.title}
                </button>
              );
            })}
          </div>

          {/* Mode Toggle */}
          <div className="flex items-center gap-1 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-1">
            {(
              [
                { id: 'read', label: '全文提词' },
                { id: 'skeleton', label: '骨架锚点' },
                { id: 'cloze', label: '数字口径挖空' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  mode === opt.id
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs ring-1 ring-[var(--line-hairline)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Script Variant Selector */}
        <div className="flex flex-wrap items-center gap-2">
          {activeProjectTab?.scripts.map((sc) => {
            const active = sc.id === currentScript.id;
            const lastRun = state.scripts[sc.id]?.runs[0];
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => onSelectScript(sc.id)}
                className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--line-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <span>{sc.title}</span>
                <span className="font-mono tabular-nums opacity-75">
                  {formatMmSs(sc.targetSeconds)}
                </span>
                {lastRun && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      lastRun.durationSeconds <= lastRun.targetSeconds
                        ? 'text-[#136C3E]'
                        : 'text-[#B91C1C]'
                    }`}
                  >
                    上次 {formatMmSs(lastRun.durationSeconds)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Role Verbs + Calibration Strip + Second-Brain Source Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {currentScript.isPlannedOnly ? (
              <span className="inline-flex items-center gap-1 rounded bg-[#FEE2E2] px-1.5 py-0.5 font-medium text-[#B91C1C]">
                <AlertTriangle className="h-3.5 w-3.5" />
                规划中 · 非简历事实
              </span>
            ) : (
              <span className="font-semibold text-[var(--ink-primary)]">简历角色边界：</span>
            )}
            <span className="text-[var(--ink-secondary)]">{currentScript.roleVerbs}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {currentScript.docId && (
              <Link
                href={docHref(currentScript.docId)}
                className="inline-flex items-center gap-1 font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>站内阅读原文</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => void openLocalFile(currentScript.sourceFile)}
              className="inline-flex items-center gap-1 font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>编辑器打开</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCalibrations((v) => !v)}
              className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
            >
              <Info className="h-3.5 w-3.5" />
              <span>{showCalibrations ? '收起口径声明' : '查看口径校准声明'}</span>
            </button>
          </div>
        </div>

        {showCalibrations && (
          <div className="space-y-1.5 rounded-lg border border-[#FDE68A] bg-[#FEF3C7]/45 p-3 text-xs leading-relaxed text-[#78350F]">
            {currentScript.calibrations.map((c, idx) => (
              <p key={idx}>{c}</p>
            ))}
            {currentScript.pacingHint && (
              <p className="font-medium text-[var(--ink-primary)]">节奏提示：{currentScript.pacingHint}</p>
            )}
          </div>
        )}
      </div>

      {/* Pacing Timer Bar */}
      <PacingTimerBar
        elapsedSeconds={elapsedSeconds}
        targetSeconds={currentScript.targetSeconds}
        running={running}
        onToggle={() => setRunning((v) => !v)}
        onReset={() => {
          setRunning(false);
          setElapsedSeconds(0);
        }}
        onSaveRun={handleSaveRun}
        recentDurations={(scriptProgress?.runs ?? []).map((r) => r.durationSeconds)}
      />

      {savedToast && (
        <div className="rounded-lg border border-[#B7E4C7] bg-[#E7F6EC] px-3.5 py-2 text-xs font-medium text-[#136C3E]">
          {savedToast}
        </div>
      )}

      {/* Main Split: Cue Sheet + Hooks/Boundaries Sidecar */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        {/* Cue Sheet */}
        <section className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
            <div>
              <h2 className="text-base font-bold text-[var(--ink-primary)]">{currentScript.title}</h2>
              <p className="text-xs text-[var(--ink-secondary)]">
                {mode === 'read' && '全文提词模式：点击任意数字徽章可查看 A/B/C/D 使用限定语'}
                {mode === 'skeleton' &&
                  '骨架锚点模式：仅保留主线逻辑锚点词，点击段落或按 Space 逐段揭开'}
                {mode === 'cloze' &&
                  '数字口径挖空模式：点击空槽或按 Space 逐个揭开数字与取舍，顺便核对口径层级'}
              </p>
            </div>

            {mode !== 'read' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={revealNext}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-primary)] hover:bg-blue-100"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>揭开下一处 (Space)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (mode === 'skeleton') {
                      if (allSegmentsRevealed) {
                        setRevealedSegIds(new Set());
                      } else {
                        setRevealedSegIds(new Set(currentScript.segments.map((s) => s.id)));
                      }
                    } else {
                      const allKeys = currentScript.segments.flatMap((s) =>
                        (clozeMap.get(s.id) ?? []).filter((p) => p.token).map((p) => p.key)
                      );
                      if (revealedBlankKeys.size >= allKeys.length) {
                        setRevealedBlankKeys(new Set());
                      } else {
                        setRevealedBlankKeys(new Set(allKeys));
                      }
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--line-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  {allSegmentsRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>全部切换</span>
                </button>
              </div>
            )}
          </div>

          <div className="space-y-5">
            {currentScript.segments.map((seg) => {
              const isRevealed = revealedSegIds.has(seg.id);
              const isHard = hardSegSet.has(seg.id);

              return (
                <div
                  key={seg.id}
                  onClick={() => {
                    if (mode === 'skeleton') {
                      setRevealedSegIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(seg.id)) next.delete(seg.id);
                        else next.add(seg.id);
                        return next;
                      });
                    }
                  }}
                  className={`group grid grid-cols-1 gap-2 rounded-lg border p-3.5 transition-colors sm:grid-cols-[126px_1fr] sm:gap-4 ${
                    isHard
                      ? 'border-[#FDE68A] bg-[#FEF3C7]/25'
                      : 'border-transparent hover:border-[var(--line-hairline)] hover:bg-[var(--bg-canvas)]/60'
                  } ${mode === 'skeleton' ? 'cursor-pointer' : ''}`}
                >
                  {/* Cue Label Rail */}
                  <div className="flex items-start justify-between gap-2 sm:flex-col sm:justify-start">
                    <span className="inline-block rounded bg-[var(--bg-tint)] px-2 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                      {seg.cueLabel}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleHardSegment(seg.id);
                      }}
                      title={isHard ? '取消易卡壳标记' : '标记为易卡壳段落'}
                      className={`inline-flex items-center gap-1 text-[11px] transition-opacity ${
                        isHard
                          ? 'font-medium text-[#92400E] opacity-100'
                          : 'text-[var(--ink-secondary)] opacity-60 hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100'
                      }`}
                    >
                      <Star className={`h-3 w-3 ${isHard ? 'fill-[#D97706] text-[#D97706]' : ''}`} />
                      <span>{isHard ? '易卡壳段' : '标卡壳'}</span>
                    </button>
                  </div>

                  {/* Paragraph Body (64ch reading measure) */}
                  <div className="cue-prose max-w-[64ch]">
                    {mode === 'read' && renderReadParagraph(seg.rawMarkdown, currentScript.projectSlug)}
                    {mode === 'skeleton' &&
                      renderSkeletonParagraph(seg, currentScript.projectSlug, isRevealed)}
                    {mode === 'cloze' && (
                      <span>
                        {(clozeMap.get(seg.id) ?? []).map((piece) => {
                          if (!piece.token) return <span key={piece.key}>{piece.text}</span>;
                          const shown = revealedBlankKeys.has(piece.key);
                          if (!shown) {
                            return (
                              <button
                                key={piece.key}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRevealedBlankKeys((prev) => new Set(prev).add(piece.key));
                                }}
                                className="mx-1 inline-flex items-center rounded border border-dashed border-[var(--accent-primary)]/60 bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--accent-primary)] hover:bg-blue-100"
                              >
                                {piece.token.provenance
                                  ? `${piece.token.provenance.tier}口径 · 填空`
                                  : piece.token.kind === 'metric'
                                    ? '数字填空'
                                    : '关键取舍'}
                              </button>
                            );
                          }
                          if (piece.token.provenance) {
                            return (
                              <span key={piece.key} className="mx-0.5 inline-block">
                                <ProvenanceBadge
                                  entry={piece.token.provenance}
                                  displayText={piece.text}
                                />
                              </span>
                            );
                          }
                          return (
                            <span
                              key={piece.key}
                              className="mx-0.5 rounded bg-[#E7F6EC] px-1.5 py-0.5 font-semibold text-[#136C3E]"
                            >
                              {piece.text}
                            </span>
                          );
                        })}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {currentScript.cheatSheet.oneLineSummary && (
            <div className="mt-6 rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="text-xs font-semibold text-[var(--ink-secondary)]">收尾金句</div>
              <p className="mt-1 text-sm font-medium leading-relaxed text-[var(--ink-primary)]">
                {currentScript.cheatSheet.oneLineSummary}
              </p>
            </div>
          )}
        </section>

        {/* Right Sidecar: Hooks & Honest Boundaries */}
        <aside className="space-y-4">
          <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                必埋钩子清单 ({checkedHooks.size}/{currentScript.hooks.length})
              </h3>
              <span className="text-[11px] text-[var(--ink-secondary)]">背完打勾自检</span>
            </div>

            {currentScript.hooks.length === 0 ? (
              <p className="text-xs text-[var(--ink-secondary)]">当前稿件未配置独立钩子表。</p>
            ) : (
              <div className="space-y-2.5">
                {currentScript.hooks.map((h, idx) => {
                  const checked = checkedHooks.has(h.hook);
                  const expanded = expandedHookIdx === idx;
                  return (
                    <div
                      key={idx}
                      className={`rounded-lg border p-2.5 transition-colors ${
                        checked
                          ? 'border-[#B7E4C7] bg-[#E7F6EC]/45'
                          : 'border-[var(--line-hairline)] bg-[var(--bg-canvas)]/50'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCheckedHooks((prev) => {
                              const next = new Set(prev);
                              if (next.has(h.hook)) next.delete(h.hook);
                              else next.add(h.hook);
                              return next;
                            });
                          }}
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked
                              ? 'border-[#136C3E] bg-[#136C3E] text-white'
                              : 'border-[var(--ink-secondary)]/50 bg-[var(--bg-surface)]'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedHookIdx(expanded ? null : idx)}
                          className="flex flex-1 items-start justify-between gap-1 text-left"
                        >
                          <span className="text-xs font-medium leading-snug text-[var(--ink-primary)]">
                            {renderInlineBold(h.hook)}
                          </span>
                          {expanded ? (
                            <ChevronUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
                          ) : (
                            <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]" />
                          )}
                        </button>
                      </div>

                      {expanded && (
                        <div className="mt-2 border-t border-[var(--line-hairline)]/80 pt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                          <div className="font-semibold text-[var(--accent-primary)]">引向：{h.leadsTo}</div>
                          <p className="mt-1 text-[var(--ink-primary)]">{h.coreAnswer}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
            <h3 className="mb-2.5 text-sm font-bold text-[var(--ink-primary)]">诚实边界（主动暴露不硬吹）</h3>
            {currentScript.honestBoundaries.length === 0 ? (
              <p className="text-xs text-[var(--ink-secondary)]">当前稿件为全局串联稿，各项目边界详见具体项目稿。</p>
            ) : (
              <div className="space-y-2.5">
                {currentScript.honestBoundaries.slice(0, 6).map((b, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/60 p-2.5 text-xs"
                  >
                    <div className="font-semibold text-[var(--ink-primary)]">{b.gap}</div>
                    <p className="mt-1 leading-relaxed text-[var(--ink-secondary)]">{b.howToSay}</p>
                    {b.improvement && (
                      <p className="mt-1 font-medium text-[#136C3E]">改进方向：{b.improvement}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
