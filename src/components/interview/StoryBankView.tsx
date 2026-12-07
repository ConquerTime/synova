'use client';

import { BookMarked, HelpCircle } from 'lucide-react';
import type { ProvenanceEntry, StarStory } from '@/lib/interview/types';
import { STORY_PROVENANCE_META } from '@/lib/interview/story-provenance';
import { ProvenanceBadge } from './ProvenanceBadge';

const STORY_FIELDS: Array<{
  key: 'situational' | 'task' | 'action' | 'result' | 'reflection';
  label: string;
}> = [
  { key: 'situational', label: 'S · 情境' },
  { key: 'task', label: 'T · 任务' },
  { key: 'action', label: 'A · 行动' },
  { key: 'result', label: 'R · 结果' },
  { key: 'reflection', label: 'Reflection · 反思' },
];

function storyProvenanceEntry(story: StarStory): ProvenanceEntry {
  const meta = STORY_PROVENANCE_META[story.provenanceTier];
  return {
    id: `story:${story.id}`,
    projectSlug: 'global',
    pattern: story.provenanceRaw || meta.label,
    tier: story.provenanceTier,
    label: meta.label,
    rule: meta.rule,
  };
}

export function StoryBankView({ stories }: { stories: StarStory[] }) {
  if (stories.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--line-hairline)] bg-[var(--bg-surface)] p-8 text-center">
        <BookMarked className="mx-auto h-6 w-6 text-[var(--ink-secondary)]" />
        <h2 className="mt-2 text-sm font-bold text-[var(--ink-primary)]">故事库为空</h2>
        <p className="mx-auto mt-1 max-w-xl text-xs leading-relaxed text-[var(--ink-secondary)]">
          在私有 KB 的 <code className="font-mono">self/stories/story-bank.md</code>{' '}
          中按 STAR+R 结构维护故事，并用 <code className="font-mono">**Provenance:**</code>{' '}
          标注数字溯源等级；保存后本页只读展示。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-4">
        <h2 className="text-base font-bold text-[var(--ink-primary)]">STAR+R 故事库</h2>
        <p className="text-xs text-[var(--ink-secondary)]">
          只读解析 <code className="font-mono">self/stories/story-bank.md</code> · 溯源标签 A 已核实 / B
          语境支持 / C 待核实 / D 不可确认
        </p>
      </div>

      {stories.map((story) => {
        const meta = STORY_PROVENANCE_META[story.provenanceTier];
        return (
          <article
            key={story.id}
            className="rounded-xl border border-[var(--line-hairline)] bg-[var(--bg-surface)] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--line-hairline)] pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[var(--ink-primary)]">{story.title}</h3>
                {story.scenes.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {story.scenes.map((scene) => (
                      <span
                        key={scene}
                        className="rounded bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]"
                      >
                        {scene}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <ProvenanceBadge
                entry={storyProvenanceEntry(story)}
                displayText={meta.label}
              />
            </div>

            <dl className="mt-3 space-y-2">
              {STORY_FIELDS.map(({ key, label }) => {
                const value = story[key];
                if (!value) return null;
                return (
                  <div key={key} className="grid gap-1 sm:grid-cols-[8rem_1fr]">
                    <dt className="font-mono text-[11px] font-semibold text-[var(--ink-secondary)]">
                      {label}
                    </dt>
                    <dd className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--ink-primary)]">
                      {value}
                    </dd>
                  </div>
                );
              })}
            </dl>

            {story.followUpPrompts.length > 0 && (
              <div className="mt-3 rounded-lg bg-[var(--bg-canvas)] p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                  <HelpCircle className="h-3.5 w-3.5" />
                  <span>适用追问</span>
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-[var(--ink-primary)]">
                  {story.followUpPrompts.map((prompt) => (
                    <li key={prompt}>{prompt}</li>
                  ))}
                </ul>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}