import fs from 'node:fs';
import path from 'node:path';
import type { ChapterDoc, MasteryStatus, ReviewCard } from '../types';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import type { InterviewProfile } from '../profile';
import {
  extractMermaidBlocks,
  normalizeFeishuMarkdown,
  parseMarkdownTables,
  relPathToDocId,
  splitByHeading,
  stripFrontmatter,
} from './markdown-utils';

function readBodyIfExists(filePath: string): string {
  if (!fs.existsSync(filePath)) return '';
  const raw = fs.readFileSync(filePath, 'utf8');
  return stripFrontmatter(raw).content;
}

function readProfileBody(kbRoot: string, relPath: string): string {
  const safePath = resolveSafeKbFile(kbRoot, relPath);
  return safePath ? readBodyIfExists(safePath) : '';
}

function mapRawStatus(raw: string): MasteryStatus {
  if (raw.includes('🔴')) return 'gap';
  if (raw.includes('🟡')) return 'partial';
  if (raw.includes('✅')) return 'strong';
  return 'untested';
}

function parseBaguwen(kbRoot: string): {
  cards: ReviewCard[];
  chapters: ChapterDoc[];
} {
  const dir = path.join(/*turbopackIgnore: true*/ kbRoot, 'wiki', 'ai-agent');
  if (!fs.existsSync(dir)) return { cards: [], chapters: [] };

  const files = fs
    .readdirSync(dir)
    .filter((f) => /^\d{2}-.*\.md$/.test(f) && !f.startsWith('00-'))
    .sort();

  const cards: ReviewCard[] = [];
  const chapters: ChapterDoc[] = [];

  for (const file of files) {
    const filePath = path.join(/*turbopackIgnore: true*/ dir, file);
    if (!fs.existsSync(filePath)) continue;
    const rawFile = fs.readFileSync(filePath, 'utf8');
    const { content: raw, data } = stripFrontmatter(rawFile);
    const rawStatus =
      typeof data.status === 'string' ? data.status.trim().toLowerCase() : 'evergreen';
    if (rawStatus === 'inbox' || rawStatus === 'digesting') {
      continue;
    }

    const md = normalizeFeishuMarkdown(raw);
    const titleMatch = md.match(/^#\s+(.+)$/m);
    const chapterTitle = titleMatch ? titleMatch[1].trim() : file.replace(/\.md$/, '');
    const chapterId = `baguwen:${file}`;
    const relPath = `wiki/ai-agent/${file}`;
    const docId = relPathToDocId(relPath);

    chapters.push({
      id: chapterId,
      category: 'baguwen',
      title: chapterTitle,
      sourceFile: relPath,
      docId,
      markdown: md,
    });

    const lines = md.split('\n');
    let inFence = false;
    let currentH2 = '';
    let currentH3 = '';
    let idx = 0;

    while (idx < lines.length) {
      const line = lines[idx];
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        idx++;
        continue;
      }
      if (inFence) {
        idx++;
        continue;
      }

      if (line.startsWith('## ') && !line.startsWith('### ')) {
        currentH2 = line.slice(3).replace(/\*\*/g, '').trim();
        currentH3 = '';
      } else if (line.startsWith('### ') && !line.startsWith('#### ')) {
        currentH3 = line.slice(4).replace(/\*\*/g, '').trim();
      }

      const qMatch = line.match(/^\s*\*\*Q(\d+)[：:]\s*(.+)$/);
      const h3QMatch = line.match(/^\s*###\s+[\d.]+\s*面试\s*Q(\d+)[：:]\s*(.+)$/);
      const followMatch =
        currentH3.includes('追问') ? line.match(/^\s*\*\*追问[：:]\s*(.+)$/) : null;

      if (qMatch || h3QMatch || followMatch) {
        const qNum = qMatch?.[1] ?? h3QMatch?.[1];
        const rawQ = (qMatch?.[2] ?? h3QMatch?.[2] ?? followMatch?.[1] ?? '').trim();
        const cleanQ = rawQ.replace(/\*\*/g, '').trim();

        const ansLines: string[] = [];
        let j = idx + 1;
        let ansFence = false;
        while (j < lines.length) {
          const next = lines[j];
          if (/^\s*```/.test(next)) ansFence = !ansFence;
          if (!ansFence) {
            if (
              /^\s*(?:##|###)\s+/.test(next) ||
              /^\s*---\s*$/.test(next) ||
              /^\s*\*\*Q\d+[：:]/.test(next) ||
              (currentH3.includes('追问') && /^\s*\*\*追问[：:]/.test(next))
            ) {
              break;
            }
          }
          ansLines.push(next);
          j++;
        }

        const answerBody = ansLines.join('\n').trim();
        if (cleanQ && answerBody) {
          const idSuffix = qNum ? `Q${qNum}` : `F${cards.length + 1}`;
          cards.push({
            id: `BGW:${file.slice(0, 2)}:${idSuffix}`,
            category: 'baguwen',
            topic: chapterTitle.replace(/^\d+\s*/, ''),
            subTopic: currentH2 || currentH3 || undefined,
            tags: ['八股', chapterTitle.replace(/^\d+\s*/, '')],
            question: cleanQ,
            answerMarkdown: answerBody,
            mermaidBlocks: extractMermaidBlocks(answerBody),
            chapterId,
            sourceFile: relPath,
            docId,
          });
        }
        idx = j;
        continue;
      }

      idx++;
    }
  }

  return { cards, chapters };
}

function parseFullstackReview(kbRoot: string): {
  cards: ReviewCard[];
  chapters: ChapterDoc[];
} {
  const dir = path.join(/*turbopackIgnore: true*/ kbRoot, 'wiki', 'frontend-fullstack');
  if (!fs.existsSync(dir)) return { cards: [], chapters: [] };

  const files = fs
    .readdirSync(dir)
    .filter((f) => /^\d{2}-.*\.md$/.test(f))
    .sort();

  const cards: ReviewCard[] = [];
  const chapters: ChapterDoc[] = [];

  for (const file of files) {
    const md = normalizeFeishuMarkdown(readBodyIfExists(path.join(/*turbopackIgnore: true*/ dir, file)));
    const titleMatch = md.match(/^#\s+(.+)$/m);
    const chapterTitle = titleMatch ? titleMatch[1].trim() : file.replace(/\.md$/, '');
    const chapterId = `fullstack:${file}`;
    const relPath = `wiki/frontend-fullstack/${file}`;
    const docId = relPathToDocId(relPath);

    chapters.push({
      id: chapterId,
      category: 'fullstack',
      title: chapterTitle,
      sourceFile: relPath,
      docId,
      markdown: md,
    });

    const h2Sections = splitByHeading(md, 2);
    for (const sec of h2Sections) {
      if (sec.heading === '本周算法') continue;

      if (sec.heading === '练习') {
        const h3s = splitByHeading(sec.body, 3);
        const ansSection = h3s.find((x) => x.heading.includes('参考答案'));
        const numberedAnswers = new Map<string, string>();
        if (ansSection) {
          const ansLines = ansSection.body.split('\n');
          let curNum = '';
          let buf: string[] = [];
          for (const l of ansLines) {
            const m = l.match(/^\s*(\d+)\.\s+(.*)$/);
            if (m) {
              if (curNum) numberedAnswers.set(curNum, buf.join('\n').trim());
              curNum = m[1];
              buf = [m[2]];
            } else if (curNum) {
              buf.push(l);
            }
          }
          if (curNum) numberedAnswers.set(curNum, buf.join('\n').trim());
        }

        for (const qSec of h3s) {
          const qm = qSec.heading.match(/^题\s*(\d+)/);
          if (!qm) continue;
          const num = qm[1];
          const ans = numberedAnswers.get(num) ?? '请点击下方「阅读所在章节原文」核对答案。';
          cards.push({
            id: `FS:${file.slice(0, 2)}:P${num}`,
            category: 'fullstack',
            topic: chapterTitle,
            subTopic: `练习题 ${num}`,
            tags: ['全栈专题', '练习题', chapterTitle.replace(/^第\s*\d+\s*周\s*·\s*/, '')],
            question: qSec.body.trim(),
            answerMarkdown: ans,
            mermaidBlocks: extractMermaidBlocks(qSec.body + '\n' + ans),
            chapterId,
            sourceFile: relPath,
            docId,
          });
        }
        continue;
      }

      if (sec.heading === '模拟面试') {
        cards.push({
          id: `FS:${file.slice(0, 2)}:MOCK`,
          category: 'fullstack',
          topic: chapterTitle,
          subTopic: '限时模拟面试连环追问',
          tags: ['全栈专题', '模拟追问'],
          question: `【${chapterTitle} · 限时模拟追问】\n\n` + sec.body.split('\n强回答')[0].trim(),
          answerMarkdown: sec.body,
          mermaidBlocks: [],
          chapterId,
          sourceFile: relPath,
          docId,
        });
        continue;
      }

      const diagrams = extractMermaidBlocks(sec.body);
      if (diagrams.length > 0) {
        const cleanTitle = sec.heading.replace(/^\d+\.\s*/, '');
        const withoutMermaid = sec.body.replace(/```mermaid[\s\S]*?```/g, '').trim();
        cards.push({
          id: `FS:${file.slice(0, 2)}:MAP:${sec.startLine}`,
          category: 'fullstack',
          topic: chapterTitle,
          subTopic: sec.heading,
          tags: ['全栈专题', '链路图盲讲', chapterTitle.replace(/^第\s*\d+\s*周\s*·\s*/, '')],
          question:
            sec.heading === '本周地图'
              ? `请闭卷画出并口述【${chapterTitle}】的完整知识链路图与核心不变量`
              : `请闭卷讲清「${cleanTitle}」的机制链路、时序与常见误区`,
          answerMarkdown: withoutMermaid || '对照下方 Mermaid 链路图复盘关键节点。',
          mermaidBlocks: diagrams,
          chapterId,
          sourceFile: relPath,
          docId,
        });
      }
    }
  }

  return { cards, chapters };
}

function parseQuestionBank(kbRoot: string, profile: InterviewProfile): ReviewCard[] {
  const relPath = profile.knowledge?.questionBankFile;
  if (!relPath) return [];
  const docId = relPathToDocId(relPath);
  const raw = readProfileBody(kbRoot, relPath);
  if (!raw) return [];

  const md = normalizeFeishuMarkdown(raw);
  const h2Sections = splitByHeading(md, 2);

  const feedbackById = new Map<string, string[]>();
  for (const sec of h2Sections) {
    const idMatch = sec.heading.match(/^(Q-[A-Z]+\d+)/);
    if (idMatch) {
      const qId = idMatch[1];
      const existing = feedbackById.get(qId) ?? [];
      existing.push(`### ${sec.heading}\n\n${sec.body}`);
      feedbackById.set(qId, existing);
    }
  }

  const cards: ReviewCard[] = [];
  const seenIds = new Set<string>();

  for (const sec of h2Sections) {
    const tables = parseMarkdownTables(sec.body);
    for (const table of tables) {
      if (!table.headers.includes('ID') || !table.headers.includes('问题')) continue;
      for (const row of table.rows) {
        const qId = (row['ID'] ?? '').trim();
        if (!qId || seenIds.has(qId)) continue;
        seenIds.add(qId);

        const topic = (row['主题'] ?? '').trim();
        const question = (row['问题'] ?? '').trim();
        const source = (row['来源'] ?? '').trim();
        const rawStatus = (row['状态'] ?? '').trim();
        const weakness = (row['证据／薄弱点'] ?? '').trim();
        const lastTested = (row['最近测评'] ?? '').trim();
        const nextRetest = (row['下次复测'] ?? '').trim();

        const detailParts = feedbackById.get(qId) ?? [];
        const detailMarkdown = detailParts.join('\n\n---\n\n');

        const refMatch = detailMarkdown.match(/###[^\n]*准确表达[^\n]*\n+([\s\S]*?)(?=\n### |\n---|$)/);
        const answerParts: string[] = [];
        if (refMatch) {
          answerParts.push(`**参考准确表达：**\n\n${refMatch[1].trim()}`);
        }
        if (weakness) {
          answerParts.push(`**关键检验点 / 上次暴露缺口：**\n\n${weakness}`);
        }
        if (source) {
          answerParts.push(`**题目来源：** ${source}`);
        }
        if (detailMarkdown) {
          answerParts.push(`**完整复盘与改进细节：**\n\n${detailMarkdown}`);
        }

        const projectSlug = profile.projects.find((project) =>
          (project.questionPrefixes ?? []).some((prefix) => qId.startsWith(prefix))
        )?.slug;

        cards.push({
          id: `QB:${qId}`,
          category: 'question-bank',
          projectSlug,
          topic: `${qId} · ${topic}`,
          subTopic: sec.heading,
          tags: ['基线题库', topic, ...(projectSlug ? [projectSlug] : [])],
          question,
          answerMarkdown: answerParts.join('\n\n') || weakness,
          mermaidBlocks: [],
          historicalEvidence: {
            weaknessSummary: weakness,
            lastTested: /^\d{4}-\d{2}-\d{2}$/.test(lastTested) ? lastTested : undefined,
            nextRetest: /^\d{4}-\d{2}-\d{2}$/.test(nextRetest) ? nextRetest : undefined,
            detailFeedbackMarkdown: detailMarkdown || undefined,
          },
          seedStatus: mapRawStatus(rawStatus),
          seedNextReview: /^\d{4}-\d{2}-\d{2}$/.test(nextRetest) ? nextRetest : undefined,
          sourceFile: relPath,
          docId,
        });
      }
    }
  }

  return cards;
}

function parseSingleMianjingFile(
  absPath: string,
  relPath: string,
  idPrefix: string,
  companyTags: string[]
): ReviewCard[] {
  const raw = readBodyIfExists(absPath);
  if (!raw) return [];

  const docId = relPathToDocId(relPath);
  const md = normalizeFeishuMarkdown(raw);
  const h2 = splitByHeading(md, 2);
  const bankSec = h2.find((s) => s.heading.includes('题库（按考点）'));
  const subTopics = bankSec
    ? splitByHeading(bankSec.body, 3)
    : splitByHeading(md, 3).length > 0
      ? splitByHeading(md, 3)
      : h2.map((s) => ({ ...s, level: 3 }));

  const cards: ReviewCard[] = [];

  for (const sub of subTopics) {
    const lines = sub.body.split('\n');
    const items: Array<{ num: string; text: string }> = [];
    let curNum = '';
    let buf: string[] = [];

    for (const line of lines) {
      const m = line.match(/^(\d+)\.\s+(.*)$/);
      if (m) {
        if (curNum) items.push({ num: curNum, text: buf.join('\n').trim() });
        curNum = m[1];
        buf = [m[2]];
      } else if (curNum && line.trim()) {
        buf.push(line);
      }
    }
    if (curNum) items.push({ num: curNum, text: buf.join('\n').trim() });

    for (const item of items) {
      const full = item.text;
      const tags = ['AI前端面经', sub.heading.replace(/（.*）/, '')];
      for (const comp of companyTags) {
        if (full.includes(comp)) tags.push(comp);
      }

      const qEndIdx = full.search(/[？?]/);
      let question = full;
      let answerMarkdown = full;
      if (qEndIdx !== -1 && qEndIdx < full.length - 12) {
        question = full.slice(0, qEndIdx + 1).trim();
        const rest = full.slice(qEndIdx + 1).trim();
        answerMarkdown = `**核心要点与踩坑提醒：**\n\n${rest}\n\n---\n\n**原题完整记录：**\n${full}`;
      } else {
        answerMarkdown = `**考察要点与出题背景：**\n\n${full}`;
      }

      const cardId =
        idPrefix === 'interview'
          ? `interview:${item.num}`
          : `extra:${idPrefix}:${cards.length + 1}`;

      cards.push({
        id: cardId,
        category: 'interview',
        topic: sub.heading.replace(/（.*）/, ''),
        subTopic: `第 ${item.num} 题`,
        tags,
        question,
        answerMarkdown,
        mermaidBlocks: [],
        sourceFile: relPath,
        docId,
      });
    }
  }

  return cards;
}

function parseMianjingFiles(kbRoot: string, profile: InterviewProfile): ReviewCard[] {
  const cards: ReviewCard[] = [];
  const interviewsExtDir = path.join(/*turbopackIgnore: true*/ kbRoot, 'sources', 'interviews-ext');
  if (!fs.existsSync(interviewsExtDir)) return cards;

  const knowledge = profile.knowledge;
  const defaultFile = knowledge?.defaultInterviewFile;
  const excludeFiles = new Set(knowledge?.excludeFiles ?? []);
  const companyTags = knowledge?.companyTags ?? [];

  if (defaultFile) {
    const defaultPath = resolveSafeKbFile(kbRoot, defaultFile);
    if (defaultPath) {
      cards.push(
        ...parseSingleMianjingFile(
          defaultPath,
          defaultFile,
          'interview',
          companyTags
        )
      );
    }
  }

  const defaultFileName = defaultFile ? path.basename(defaultFile) : undefined;
  const extraFiles = fs
    .readdirSync(/*turbopackIgnore: true*/ interviewsExtDir)
    .filter(
      (f) =>
        f.endsWith('.md') &&
        f !== defaultFileName &&
        !excludeFiles.has(f)
    )
    .sort();

  for (const file of extraFiles) {
    const slug = file.replace(/\.md$/, '');
    const safePath = resolveSafeKbFile(kbRoot, `sources/interviews-ext/${file}`);
    if (!safePath) continue;
    cards.push(
      ...parseSingleMianjingFile(
        safePath,
        `sources/interviews-ext/${file}`,
        slug,
        companyTags
      )
    );
  }

  return cards;
}

function parseHelloAgentsMock(kbRoot: string, profile: InterviewProfile): ReviewCard[] {
  const relPath = profile.knowledge?.helloAgentsMockFile;
  if (!relPath) return [];
  const docId = relPathToDocId(relPath);
  const raw = readProfileBody(kbRoot, relPath);
  if (!raw) return [];

  const md = normalizeFeishuMarkdown(raw);
  const h2 = splitByHeading(md, 2);
  const cards: ReviewCard[] = [];

  for (const sec of h2) {
    if (!/^D[123]/.test(sec.heading)) continue;
    const tables = parseMarkdownTables(sec.body);
    for (const table of tables) {
      for (const row of table.rows) {
        const id = (row['ID'] ?? '').trim();
        const chapter = (row['章节'] ?? '').trim();
        const q = (row['主问题'] ?? '').trim();
        const follow = (row['可选追问'] ?? '').trim();
        const st = (row['状态'] ?? '').trim();
        if (!id || !q) continue;

        cards.push({
          id: `mock:${id}`,
          category: 'hello-agents',
          topic: `${id} · ${sec.heading.split('（')[0]}`,
          subTopic: `第 ${chapter} 章`,
          tags: ['Hello-Agents', `Ch.${chapter}`],
          question: q,
          followUpPrompt: follow || undefined,
          answerMarkdown: `**闭卷检验提示（对应课程第 ${chapter} 章）：**\n\n- 主问题：${q}${
            follow ? `\n- 二层追问：${follow}` : ''
          }\n\n> 提示：结合「概念 / 机制 / 代码证据 / 失败边界」四维口述，禁止虚构未跑通的实验结论。`,
          mermaidBlocks: [],
          seedStatus: mapRawStatus(st),
          sourceFile: relPath,
          docId,
        });
      }
    }
  }

  return cards;
}

export function parseKnowledgeCorpus(kbRoot: string, profile: InterviewProfile): {
  cards: ReviewCard[];
  chapters: ChapterDoc[];
} {
  const baguwen = parseBaguwen(kbRoot);
  const fullstack = parseFullstackReview(kbRoot);
  const qbCards = parseQuestionBank(kbRoot, profile);
  const xmmCards = parseMianjingFiles(kbRoot, profile);
  const haCards = parseHelloAgentsMock(kbRoot, profile);

  return {
    cards: [
      ...qbCards,
      ...baguwen.cards,
      ...fullstack.cards,
      ...xmmCards,
      ...haCards,
    ],
    chapters: [...baguwen.chapters, ...fullstack.chapters],
  };
}
