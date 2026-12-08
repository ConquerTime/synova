import type {
  DebriefOutcome,
  InterviewDebrief,
  InterviewDebriefSections,
  ProvenanceTier,
  StarStory,
  StatedPriority,
} from './types';

/**
 * 只读视图的安全归一化层。
 * `/interview` 的服务端语料可能来自旧版本内存缓存（字段缺失/类型漂移），
 * 组件不得直接对 `corpus.stories` / `corpus.debriefs` 的字段调用 `.trim()` 或 `.map()`。
 */

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asTextArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function asTier(value: unknown): ProvenanceTier {
  return value === 'A' || value === 'B' || value === 'C' || value === 'D' ? value : 'C';
}

function asOutcome(value: unknown): DebriefOutcome {
  return value === 'pass' || value === 'reject' || value === 'pending' ? value : 'unknown';
}

function normalizePriorities(value: unknown): StatedPriority[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === 'string') {
      const quote = item.trim();
      return quote ? [{ speaker: '', quote }] : [];
    }
    const record = asRecord(item);
    const speaker = asText(record.speaker);
    const quote = asText(record.quote);
    return speaker || quote ? [{ speaker, quote }] : [];
  });
}

function normalizeSections(value: unknown): InterviewDebriefSections {
  const sections = asRecord(value);
  return {
    priorities: asText(sections.priorities),
    questions: asText(sections.questions),
    gaps: asText(sections.gaps),
    nextSteps: asText(sections.nextSteps),
  };
}

function normalizeStory(raw: unknown, index: number): StarStory {
  const story = asRecord(raw);
  const docId = asText(story.docId);
  return {
    id: asText(story.id) || `story-${index + 1}`,
    title: asText(story.title) || '未命名故事',
    situational: asText(story.situational),
    task: asText(story.task),
    action: asText(story.action),
    result: asText(story.result),
    reflection: asText(story.reflection),
    followUpMarkdown: asText(story.followUpMarkdown),
    scenes: asTextArray(story.scenes),
    provenanceTier: asTier(story.provenanceTier),
    provenanceRaw: asText(story.provenanceRaw),
    sourceFile: asText(story.sourceFile),
    ...(docId ? { docId } : {}),
  };
}

function normalizeDebrief(raw: unknown, index: number): InterviewDebrief {
  const debrief = asRecord(raw);
  const docId = asText(debrief.docId);
  return {
    id: asText(debrief.id) || `debrief-${index + 1}`,
    company: asText(debrief.company),
    role: asText(debrief.role),
    round: asText(debrief.round),
    date: asText(debrief.date),
    outcome: asOutcome(debrief.outcome),
    inputSource: asText(debrief.inputSource),
    interviewerRole: asText(debrief.interviewerRole),
    statedPriorities: normalizePriorities(debrief.statedPriorities),
    related: asTextArray(debrief.related),
    sections: normalizeSections(debrief.sections),
    bodyMarkdown: asText(debrief.bodyMarkdown),
    sourceFile: asText(debrief.sourceFile),
    ...(docId ? { docId } : {}),
  };
}

export function normalizeStoryList(value: unknown): StarStory[] {
  return Array.isArray(value) ? value.map(normalizeStory) : [];
}

export function normalizeDebriefList(value: unknown): InterviewDebrief[] {
  return Array.isArray(value) ? value.map(normalizeDebrief) : [];
}