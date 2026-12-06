'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  Loader2,
  RefreshCw,
  Wrench,
  X,
} from 'lucide-react';
import { formatClientError } from '@/lib/kb/ui-meta';
import type {
  FormatCheckResult,
  FormatIssue,
  FormatRuleId,
} from '@/lib/kb/format-checker';

interface FormatCheckApiResponse extends FormatCheckResult {
  docId: string;
  relPath: string;
  title: string;
  contentHash: string;
}

interface FormatFixApiResponse {
  ok: boolean;
  changed: boolean;
  fixedIssues: number;
  fixedLines: number;
  appliedRuleIds: FormatRuleId[];
}

interface FormatCheckModalProps {
  open: boolean;
  docId: string;
  docTitle: string;
  onClose: () => void;
  onFixed: (outcome: {
    fixedIssues: number;
    fixedLines: number;
  }) => Promise<void> | void;
}

const DEFAULT_VISIBLE_ISSUES_PER_RULE = 8;
const DEFAULT_VISIBLE_CODE_LINES = 4;

export function FormatCheckModal({
  open,
  docId,
  docTitle,
  onClose,
  onFixed,
}: FormatCheckModalProps) {
  const [checking, setChecking] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<FormatCheckApiResponse | null>(null);
  const [selectedRuleIds, setSelectedRuleIds] = useState<FormatRuleId[]>([]);
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({});
  const [expandedIssues, setExpandedIssues] = useState<Record<string, boolean>>({});

  const runCheck = useCallback(
    async (signal?: AbortSignal) => {
      setChecking(true);
      setError('');
      setExpandedRules({});
      setExpandedIssues({});
      try {
        const res = await fetch(
          `/api/doc/format-check?id=${encodeURIComponent(docId)}`,
          { cache: 'no-store', signal }
        );
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          const rawText = await res.text().catch(() => '');
          throw new Error(
            formatClientError(rawText || `格式检查失败 (HTTP ${res.status})`)
          );
        }
        const payload = (await res.json()) as FormatCheckApiResponse;
        if (signal?.aborted) return;
        setReport(payload);
        setSelectedRuleIds(
          payload.rules
            .filter((rule) => rule.issueCount > 0)
            .map((rule) => rule.ruleId)
        );
      } catch (err) {
        if (signal?.aborted) return;
        setReport(null);
        setError(formatClientError(err));
      } finally {
        if (!signal?.aborted) {
          setChecking(false);
        }
      }
    },
    [docId]
  );

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void runCheck(controller.signal);
    return () => controller.abort();
  }, [open, runCheck]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !fixing) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, fixing, onClose]);

  const issuesByRule = useMemo(() => {
    const map = new Map<FormatRuleId, FormatIssue[]>();
    for (const issue of report?.issues ?? []) {
      const list = map.get(issue.ruleId) ?? [];
      list.push(issue);
      map.set(issue.ruleId, list);
    }
    return map;
  }, [report]);

  const selectedSummary = useMemo(() => {
    if (!report) return { issueCount: 0, lineCount: 0 };
    const selectedSet = new Set(selectedRuleIds);
    let issueCount = 0;
    let lineCount = 0;
    for (const rule of report.rules) {
      if (selectedSet.has(rule.ruleId)) {
        issueCount += rule.issueCount;
        lineCount += rule.affectedLineCount;
      }
    }
    return { issueCount, lineCount };
  }, [report, selectedRuleIds]);

  if (!open) return null;

  const toggleRuleSelection = (ruleId: FormatRuleId) => {
    setSelectedRuleIds((prev) =>
      prev.includes(ruleId)
        ? prev.filter((id) => id !== ruleId)
        : [...prev, ruleId]
    );
  };

  const handleConfirmFix = async () => {
    if (!report || selectedRuleIds.length === 0 || fixing) return;
    setFixing(true);
    setError('');
    try {
      const res = await fetch('/api/doc/format-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docId,
          ruleIds: selectedRuleIds,
          expectedHash: report.contentHash,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        const rawText = await res.text().catch(() => '');
        throw new Error(
          formatClientError(rawText || `自动修正失败 (HTTP ${res.status})`)
        );
      }
      const outcome = (await res.json()) as FormatFixApiResponse;
      await onFixed({
        fixedIssues: outcome.fixedIssues,
        fixedLines: outcome.fixedLines,
      });
      onClose();
    } catch (err) {
      setError(formatClientError(err));
    } finally {
      setFixing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!fixing) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="format-check-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] shadow-xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line-hairline)] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 shrink-0 text-blue-600" />
              <h2
                id="format-check-modal-title"
                className="text-base font-semibold text-[var(--ink-primary)]"
              >
                Markdown 格式检查
              </h2>
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--ink-secondary)]">
              {docTitle}
              {report?.relPath ? (
                <span className="ml-2 font-mono text-[11px] text-slate-400">
                  {report.relPath}
                </span>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            disabled={fixing}
            onClick={onClose}
            className="rounded-md p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] disabled:opacity-40"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {checking && (
            <div className="flex items-center justify-center gap-2.5 py-12 text-xs text-[var(--ink-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              <span>正在检查文档格式…</span>
            </div>
          )}

          {!checking && error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-800">
              <div className="font-semibold">格式检查操作未完成</div>
              <p className="mt-1 break-words">{error}</p>
              <button
                type="button"
                disabled={fixing}
                onClick={() => void runCheck()}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100/60"
              >
                <RefreshCw className="h-3 w-3" />
                <span>重新检查</span>
              </button>
            </div>
          )}

          {!checking && !error && report && !report.hasIssues && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-emerald-950">
                    未发现格式问题
                  </div>
                  <p className="mt-1 text-xs text-emerald-800">
                    已完成全部检查规则，当前文档无需修正。
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {report.rules.map((rule) => (
                      <span
                        key={rule.ruleId}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-emerald-800"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        <span>{rule.label}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {!checking && !error && report && report.hasIssues && (
            <>
              {/* Confirmation summary banner */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-amber-950">
                      检测到 {report.totalIssues} 处格式问题（共涉及{' '}
                      {report.totalAffectedLines} 行），是否自动修正并写回原文件？
                    </div>
                    <p className="mt-1 text-xs text-amber-800">
                      请核对下方改动预览；确认后将原子写回{' '}
                      <span className="font-mono">{report.relPath}</span>{' '}
                      并刷新知识库索引。
                    </p>
                  </div>
                </div>
              </div>

              {/* Passing rules compact strip */}
              {report.rules.some((r) => r.issueCount === 0) && (
                <div className="flex flex-wrap items-center gap-2">
                  {report.rules
                    .filter((r) => r.issueCount === 0)
                    .map((rule) => (
                      <span
                        key={rule.ruleId}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        <span>{rule.label} · 已通过 · 0 处</span>
                      </span>
                    ))}
                </div>
              )}

              {/* Rules with issues */}
              <div className="space-y-4">
                {report.rules
                  .filter((rule) => rule.issueCount > 0)
                  .map((rule) => {
                    const checked = selectedRuleIds.includes(rule.ruleId);
                    const ruleIssues = issuesByRule.get(rule.ruleId) ?? [];
                    const isRuleExpanded = Boolean(expandedRules[rule.ruleId]);
                    const visibleIssues = isRuleExpanded
                      ? ruleIssues
                      : ruleIssues.slice(0, DEFAULT_VISIBLE_ISSUES_PER_RULE);
                    const hiddenIssueCount =
                      ruleIssues.length - visibleIssues.length;

                    return (
                      <section
                        key={rule.ruleId}
                        className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-canvas)]/70 p-3.5"
                      >
                        <label className="flex cursor-pointer items-start justify-between gap-3">
                          <span className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={fixing}
                              onChange={() => toggleRuleSelection(rule.ruleId)}
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            />
                            <span>
                              <span className="block text-xs font-semibold text-[var(--ink-primary)]">
                                {rule.label}
                              </span>
                              <span className="mt-0.5 block text-[11px] text-[var(--ink-secondary)]">
                                {rule.description}
                              </span>
                            </span>
                          </span>
                          <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-800">
                            {rule.issueCount} 处 · {rule.affectedLineCount} 行
                          </span>
                        </label>

                        <div className="mt-3 space-y-2.5">
                          {visibleIssues.map((issue) => {
                            const isIssueExpanded = Boolean(
                              expandedIssues[issue.id]
                            );
                            const isCodeIssue =
                              issue.ruleId === 'code-block-escape';
                            const visibleChanges =
                              isCodeIssue && !isIssueExpanded
                                ? issue.changes.slice(
                                    0,
                                    DEFAULT_VISIBLE_CODE_LINES
                                  )
                                : issue.changes;
                            const hiddenChangeCount =
                              issue.changes.length - visibleChanges.length;

                            return (
                              <div
                                key={issue.id}
                                className="rounded-lg border border-[var(--line-hairline)] bg-white p-3"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                                      {issue.startLine === issue.endLine
                                        ? `L${issue.startLine}`
                                        : `L${issue.startLine}–L${issue.endLine}`}
                                    </span>
                                    <span className="text-xs font-medium text-[var(--ink-primary)]">
                                      {issue.summary}
                                    </span>
                                  </div>
                                  {issue.details && issue.details.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {issue.details.map((chip) => (
                                        <span
                                          key={chip}
                                          className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-600"
                                        >
                                          {chip}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                <div className="mt-2 space-y-1.5 font-mono text-[11px]">
                                  {visibleChanges.map((change) => (
                                    <div
                                      key={change.line}
                                      className="overflow-hidden rounded border border-slate-200/80"
                                    >
                                      <div className="flex items-start gap-2 bg-red-50/80 px-2.5 py-1 text-red-900">
                                        <span className="w-10 shrink-0 select-none text-[10px] text-red-500">
                                          -{change.line}
                                        </span>
                                        <span className="min-w-0 flex-1 break-all whitespace-pre-wrap">
                                          {change.before}
                                        </span>
                                      </div>
                                      <div className="flex items-start gap-2 border-t border-slate-200/70 bg-emerald-50/80 px-2.5 py-1 text-emerald-900">
                                        <span className="w-10 shrink-0 select-none text-[10px] text-emerald-600">
                                          +{change.line}
                                        </span>
                                        <span className="min-w-0 flex-1 break-all whitespace-pre-wrap">
                                          {change.after}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                {isCodeIssue && issue.changes.length > DEFAULT_VISIBLE_CODE_LINES && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedIssues((prev) => ({
                                        ...prev,
                                        [issue.id]: !isIssueExpanded,
                                      }))
                                    }
                                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                                  >
                                    {isIssueExpanded ? (
                                      <>
                                        <ChevronUp className="h-3 w-3" />
                                        <span>收起</span>
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDown className="h-3 w-3" />
                                        <span>
                                          展开全部 {issue.changes.length} 行（还有{' '}
                                          {hiddenChangeCount} 行）
                                        </span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {ruleIssues.length > DEFAULT_VISIBLE_ISSUES_PER_RULE && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRules((prev) => ({
                                ...prev,
                                [rule.ruleId]: !isRuleExpanded,
                              }))
                            }
                            className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                          >
                            {isRuleExpanded ? (
                              <>
                                <ChevronUp className="h-3.5 w-3.5" />
                                <span>收起多余项</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="h-3.5 w-3.5" />
                                <span>展开其余 {hiddenIssueCount} 项</span>
                              </>
                            )}
                          </button>
                        )}
                      </section>
                    );
                  })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line-hairline)] bg-[var(--bg-surface)] px-5 py-3">
          <span className="text-[11px] text-[var(--ink-secondary)]">
            {report?.hasIssues
              ? '仅修正已勾选的格式问题，保留 Frontmatter 与正文语义'
              : '规则支持后续继续扩充，目前检查：加粗格式、代码块转义'}
          </span>

          <div className="flex items-center gap-2">
            {report?.hasIssues && !checking && !error ? (
              <>
                <button
                  type="button"
                  disabled={fixing}
                  onClick={onClose}
                  className="rounded-lg border border-[var(--line-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-tint)] disabled:opacity-50"
                >
                  暂不修正
                </button>
                <button
                  type="button"
                  disabled={fixing || selectedRuleIds.length === 0}
                  onClick={() => void handleConfirmFix()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {fixing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wrench className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {fixing
                      ? '正在写入修正…'
                      : `确认自动修正（${selectedSummary.issueCount} 处）`}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={fixing}
                onClick={onClose}
                className="rounded-lg border border-[var(--line-hairline)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-tint)]"
              >
                关闭
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
