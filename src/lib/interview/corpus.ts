import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getIndexManager, getKbRoot } from '@/lib/kb/index-manager';
import { getInterviewProfile, getInterviewProfilePath, INTERVIEW_PROFILE_REL_PATH } from './profile';
import { parseKnowledgeCorpus } from './parsers/knowledge-parser';
import { parseProjectsDirectory } from './parsers/projects-parser';
import { parseStoryBank } from './parsers/stories-parser';
import { parseDebriefsDirectory } from './parsers/debriefs-parser';
import { InterviewStore } from './store';
import type { InterviewCorpusPayload, InterviewReviewState } from './types';

const WATCH_SUBDIRS: Array<[string, string]> = [
  ['self', 'projects'],
  ['self', 'stories'],
  ['self', 'interviews'],
  ['wiki', 'ai-agent'],
  ['wiki', 'frontend-fullstack'],
  ['spaces', 'interview-sprints'],
  ['spaces', 'study-plans'],
  ['sources', 'interviews-ext'],
  ['sources', 'courses-books'],
];

function computeLanUrls(port = Number(process.env.PORT ?? 3210)): string[] {
  const urls = [`http://localhost:${port}/interview`];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const info of entries ?? []) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}/interview`);
      }
    }
  }
  return urls;
}

export class InterviewCorpusManager {
  readonly kbRoot: string;
  readonly store: InterviewStore;
  private lanUrls: string[];
  private cached: Omit<InterviewCorpusPayload, 'state'> | null = null;
  private snapshot = new Map<string, string>();
  private cardIdMigrations: Array<{ pattern: string; replacement: string }> = [];

  constructor(kbRoot = getKbRoot(), store?: InterviewStore, lanUrls?: string[]) {
    this.kbRoot = path.resolve(kbRoot);
    this.store = store ?? new InterviewStore(this.kbRoot);
    this.lanUrls = lanUrls ?? computeLanUrls();
  }

  private scanMarkdownSnapshot(): Map<string, string> {
    const out = new Map<string, string>();
    const walk = (dir: string, relPrefix: string) => {
      if (!fs.existsSync(dir)) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const fullPath = path.join(dir, entry.name);
        const relPath = `${relPrefix}/${entry.name}`;
        if (entry.isDirectory()) {
          walk(fullPath, relPath);
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          try {
            const st = fs.statSync(fullPath);
            out.set(relPath, `${st.mtimeMs}:${st.size}`);
          } catch {
            // file may be mid-rename during atomic save
          }
        }
      }
    };

    for (const [layer, sub] of WATCH_SUBDIRS) {
      const target = path.join(/*turbopackIgnore: true*/ this.kbRoot, layer, sub);
      walk(target, `${layer}/${sub}`);
    }
    try {
      const profilePath = getInterviewProfilePath(this.kbRoot);
      if (fs.existsSync(profilePath)) {
        const stat = fs.statSync(profilePath);
        out.set(INTERVIEW_PROFILE_REL_PATH, `${stat.mtimeMs}:${stat.size}`);
      }
    } catch {
      // profile may be missing or mid-write
    }
    return out;
  }

  invalidateCache(): void {
    this.cached = null;
    this.snapshot.clear();
  }

  syncIfChanged(): { changed: boolean; changedFiles: string[]; generatedAt: string } {
    const next = this.scanMarkdownSnapshot();
    const changedFiles: string[] = [];

    for (const [relPath, sig] of next) {
      if (this.snapshot.get(relPath) !== sig) {
        changedFiles.push(relPath);
      }
    }
    for (const relPath of this.snapshot.keys()) {
      if (!next.has(relPath)) {
        changedFiles.push(relPath);
      }
    }

    if (this.cached === null || changedFiles.length > 0) {
      const rebuilt = this.rebuild(next);
      return { changed: true, changedFiles, generatedAt: rebuilt.generatedAt };
    }

    return { changed: false, changedFiles: [], generatedAt: this.cached.generatedAt };
  }

  rebuild(preScannedSnapshot?: Map<string, string>): Omit<InterviewCorpusPayload, 'state'> {
    this.snapshot = preScannedSnapshot ?? this.scanMarkdownSnapshot();
    const profile = getInterviewProfile(this.kbRoot);
    this.cardIdMigrations = profile.knowledge?.cardIdMigrations ?? [];
    const projects = parseProjectsDirectory(this.kbRoot, profile);
    const knowledge = parseKnowledgeCorpus(this.kbRoot, profile);
    const storyBank = parseStoryBank(this.kbRoot);
    const debriefs = parseDebriefsDirectory(this.kbRoot);

    const cards = [...projects.cards, ...knowledge.cards];
    this.cached = {
      generatedAt: new Date().toISOString(),
      lanUrls: this.lanUrls,
      provenanceCatalog: profile.provenance,
      profile: {
        configured: profile.projects.length > 0,
        path: INTERVIEW_PROFILE_REL_PATH,
        projectCount: profile.projects.length,
        provenanceCount: profile.provenance.length,
        companyTags: profile.knowledge?.companyTags ?? [],
      },
      projectOverviews: projects.projectOverviews,
      scripts: projects.scripts,
      cards,
      chapters: knowledge.chapters,
      stories: storyBank.stories,
      storySceneIndex: storyBank.sceneIndex,
      debriefs,
    };
    return this.cached;
  }

  getPayload(): InterviewCorpusPayload {
    this.syncIfChanged();
    const base = this.cached ?? this.rebuild();
    const state: InterviewReviewState = this.store.loadState(base.cards, this.cardIdMigrations);
    return {
      ...base,
      state,
    };
  }
}

declare global {
  var __secondBrainInterviewManager: InterviewCorpusManager | undefined;
  var __secondBrainInterviewSubscribed: boolean | undefined;
}

export function getInterviewCorpusManager(): InterviewCorpusManager {
  if (!globalThis.__secondBrainInterviewManager) {
    globalThis.__secondBrainInterviewManager = new InterviewCorpusManager();
  }
  const manager = globalThis.__secondBrainInterviewManager;
  if (!globalThis.__secondBrainInterviewSubscribed) {
    globalThis.__secondBrainInterviewSubscribed = true;
    try {
      getIndexManager().subscribe(() => {
        manager.invalidateCache();
      });
    } catch {
      // safe fallback to snapshot mtime checks if index manager isn't running
    }
  }
  return manager;
}
