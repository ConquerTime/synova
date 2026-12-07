import fs from 'node:fs';
import path from 'node:path';
import type { StarStory, StoryBankCorpus, StorySceneRow } from '../types';
import { classifyStoryProvenance } from '../story-provenance';
import {
  parseMarkdownTables,
  relPathToDocId,
  splitByHeading,
  stripFrontmatter,
} from './markdown-utils';

export const STORY_BANK_REL_PATH = 'self/stories/story-bank.md';

type StoryField =
  | 'situational'
  | 'task'
  | 'action'
  | 'result'
  | 'reflection'
  | 'followUp'
  | 'provenance';

const PLAIN_FIELD_RE =
  /^\s*(?:[-*+]\s+)?(S|T|A|R|Situation|Task|Action|Result|Reflection|情境|任务|行动|结果|反思|适用追问|追问|Provenance|溯源)(\s*[（(][^）)]*[）)])?\s*[：:]\s*(.*)$/i;

function classifyFieldLabel(rawLabel: string): StoryField | null {
  const label = rawLabel.replace(/[：:\s*]/g, '').toLowerCase();
  if (!label) return null;
  if (label.includes('provenance') || label.includes('溯源')) return 'provenance';
  if (label.includes('适用追问') || label.includes('追问') || label.includes('followup')) {
    return 'followUp';
  }
  if (label.includes('reflection') || label.includes('反思')) return 'reflection';
  if (label.includes('situation') || label.includes('情境') || label.includes('背景')) {
    return 'situational';
  }
  if (label.includes('task') || label.includes('任务')) return 'task';
  if (label.includes('action') || label.includes('行动')) return 'action';
  if (label.includes('result') || label.includes('结果')) return 'result';
  if (label === 's') return 'situational';
  if (label === 't') return 'task';
  if (label === 'a') return 'action';
  if (label === 'r') return 'result';
  return null;
}

function readStoryBankBody(kbRoot: string): string {
  const filePath = path.join(/*turbopackIgnore: true*/ kbRoot, 'self', 'stories', 'story-bank.md');
  if (!fs.existsSync(filePath)) return '';
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return stripFrontmatter(raw).content;
  } catch {
    return '';
  }
}

function cleanCell(value: string): string {
  return value
    .replace(/\*\*/g, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')
    .trim();
}

function splitScenes(value: string): string[] {
  return value
    .split(/[、,，；;]/)
    .map((item) => cleanCell(item))
    .filter(Boolean);
}

function normalizeTitle(value: string): string {
  return cleanCell(value).replace(/\s+/g, '').replace(/[：:]/g, '');
}

function parseSceneIndex(md: string): StorySceneRow[] {
  for (const table of parseMarkdownTables(md)) {
    const titleIdx = table.headers.findIndex((header) => header.includes('故事'));
    const sceneIdx = table.headers.findIndex((header) => header.includes('场景'));
    if (titleIdx === -1 || sceneIdx === -1 || titleIdx === sceneIdx) continue;
    return table.rows.flatMap((row) => {
      const storyTitle = cleanCell(row[table.headers[titleIdx]] ?? '');
      if (!storyTitle) return [];
      return [{ storyTitle, scenes: splitScenes(row[table.headers[sceneIdx]] ?? '') }];
    });
  }
  return [];
}

function splitFollowUpPrompts(text: string): string[] {
  const prompts: string[] = [];
  for (const line of text.split(/\n+/)) {
    const cleaned = line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').trim();
    if (!cleaned) continue;
    for (const part of cleaned.split(/[；;]/)) {
      for (const piece of part.split(/(?<=[？?])/)) {
        const prompt = piece.trim();
        if (prompt) prompts.push(prompt);
      }
    }
  }
  return prompts;
}

function extractFields(body: string): Partial<Record<StoryField, string[]>> {
  const values: Partial<Record<StoryField, string[]>> = {};
  let current: StoryField | null = null;

  for (const line of body.replace(/\r\n/g, '\n').split('\n')) {
    const bold = line.match(/^\s*(?:[-*+]\s+)?\*\*([^*]+)\*\*\s*[：:]?\s*(.*)$/);
    let label: string | null = null;
    let rest = '';

    if (bold) {
      label = bold[1];
      rest = bold[2];
    } else {
      const plain = line.match(PLAIN_FIELD_RE);
      if (plain) {
        label = `${plain[1]}${plain[2] ?? ''}`;
        rest = plain[3] ?? '';
      }
    }

    const field = label ? classifyFieldLabel(label) : null;
    if (field) {
      current = field;
      (values[field] ??= []).push(rest);
    } else if (current && line.trim()) {
      values[current]!.push(line);
    }
  }

  return values;
}

/**
 * 只读解析 self/stories/story-bank.md：`###` 故事块 + 可选 `**Provenance:**` + 场景索引表格。
 * 文件缺失、为空或格式残缺时返回空结果，不抛错。
 */
export function parseStoryBank(kbRoot: string): StoryBankCorpus {
  const md = readStoryBankBody(kbRoot);
  if (!md.trim()) return { stories: [], sceneIndex: [] };

  const sceneIndex = parseSceneIndex(md);
  const sceneByTitle = new Map(
    sceneIndex.map((row) => [normalizeTitle(row.storyTitle), row.scenes])
  );

  const stories: StarStory[] = [];
  for (const section of splitByHeading(md, 3)) {
    const values = extractFields(section.body);
    const hasStoryField = (
      ['situational', 'task', 'action', 'result', 'reflection'] as StoryField[]
    ).some((field) => values[field]?.length);
    if (!hasStoryField) continue;

    const read = (field: StoryField) => (values[field] ?? []).join('\n').trim();
    const provenanceRaw = read('provenance');
    const title = section.heading.trim();
    const idx = stories.length + 1;
    stories.push({
      id: `story-${idx}`,
      title,
      situational: read('situational'),
      task: read('task'),
      action: read('action'),
      result: read('result'),
      reflection: read('reflection'),
      followUpPrompts: splitFollowUpPrompts(read('followUp')),
      scenes: sceneByTitle.get(normalizeTitle(title)) ?? [],
      provenanceTier: classifyStoryProvenance(provenanceRaw),
      provenanceRaw,
      sourceFile: STORY_BANK_REL_PATH,
      docId: relPathToDocId(STORY_BANK_REL_PATH),
    });
  }

  return { stories, sceneIndex };
}