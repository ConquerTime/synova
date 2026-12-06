import fs from 'node:fs';
import path from 'node:path';
import type {
  CardProgress,
  InterviewReviewState,
  MasteryStatus,
  MockSession,
  RehearsalRun,
  ReviewCard,
} from './types';

const EMPTY_STATE: InterviewReviewState = {
  version: 1,
  updatedAt: new Date(0).toISOString(),
  cards: {},
  scripts: {},
};

function addDaysIso(baseDate: Date, days: number): string {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayYmd(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function computeNextReview(
  prev: CardProgress | undefined,
  newStatus: MasteryStatus,
  now = new Date()
): { dueDate: string; streak: number; sameDayRetry: boolean } {
  const today = todayYmd(now);
  const lastDay = prev?.lastReviewedAt?.slice(0, 10);
  const sameDayRetry = Boolean(lastDay === today && prev?.status === 'gap' && newStatus !== 'gap');

  if (newStatus === 'untested') {
    return { dueDate: today, streak: 0, sameDayRetry: false };
  }
  if (newStatus === 'gap') {
    return { dueDate: addDaysIso(now, 1), streak: 0, sameDayRetry: false };
  }
  if (newStatus === 'partial') {
    if (sameDayRetry) {
      // Honor preparation.md: same-day retry after gap does not inflate long-term interval
      return { dueDate: addDaysIso(now, 1), streak: prev?.streak ?? 0, sameDayRetry: true };
    }
    const nextDays = prev?.status === 'partial' && (prev?.streak ?? 0) >= 1 ? 7 : 3;
    return { dueDate: addDaysIso(now, nextDays), streak: (prev?.streak ?? 0) + 1, sameDayRetry: false };
  }
  // strong (✅)
  if (sameDayRetry) {
    return { dueDate: addDaysIso(now, 3), streak: 1, sameDayRetry: true };
  }
  const nextDays = prev?.status === 'strong' && (prev?.streak ?? 0) >= 1 ? 14 : 7;
  return { dueDate: addDaysIso(now, nextDays), streak: (prev?.streak ?? 0) + 1, sameDayRetry: false };
}

/**
 * Isolated persistence store for the /interview module.
 * Writes strictly to <kbRoot>/.kb/interview-state.json and <kbRoot>/.kb/interview-sessions/,
 * never touching <kbRoot>/.kb/review-state.json.
 */
export class InterviewStore {
  private kbDir: string;
  private stateFile: string;
  private sessionsDir: string;

  constructor(kbRoot: string) {
    this.kbDir = path.join(/*turbopackIgnore: true*/ kbRoot, '.kb');
    this.stateFile = path.join(this.kbDir, 'interview-state.json');
    this.sessionsDir = path.join(this.kbDir, 'interview-sessions');
    fs.mkdirSync(this.kbDir, { recursive: true });
    fs.mkdirSync(this.sessionsDir, { recursive: true });
  }

  private writeAtomic(filePath: string, data: unknown): void {
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, filePath);
  }

  loadState(
    seedCards: ReviewCard[] = [],
    cardIdMigrations: Array<{ pattern: string; replacement: string }> = []
  ): InterviewReviewState {
    let state: InterviewReviewState = { ...EMPTY_STATE, cards: {}, scripts: {} };
    if (fs.existsSync(this.stateFile)) {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(this.stateFile, 'utf8')
        ) as Partial<InterviewReviewState>;
        state = {
          version: parsed.version ?? 1,
          updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          cards: parsed.cards ?? {},
          scripts: parsed.scripts ?? {},
        };
      } catch {
        fs.copyFileSync(this.stateFile, `${this.stateFile}.corrupt-${Date.now()}`);
      }
    }

    let mutated = false;
    for (const migration of cardIdMigrations) {
      let regex: RegExp;
      try {
        regex = new RegExp(migration.pattern);
      } catch {
        continue;
      }
      for (const oldId of Object.keys(state.cards)) {
        if (!regex.test(oldId)) continue;
        const newId = oldId.replace(regex, migration.replacement);
        if (newId === oldId || state.cards[newId]) continue;
        state.cards[newId] = { ...state.cards[oldId], cardId: newId };
        delete state.cards[oldId];
        mutated = true;
      }
    }
    for (const card of seedCards) {
      if (!state.cards[card.id] && card.seedStatus && card.seedStatus !== 'untested') {
        state.cards[card.id] = {
          cardId: card.id,
          status: card.seedStatus,
          dueDate: card.seedNextReview,
          lastReviewedAt: card.historicalEvidence?.lastTested
            ? `${card.historicalEvidence.lastTested}T00:00:00.000Z`
            : undefined,
          reviewCount: 1,
          streak: card.seedStatus === 'strong' ? 1 : 0,
          notes: card.historicalEvidence?.weaknessSummary,
        };
        mutated = true;
      }
    }

    if (mutated || !fs.existsSync(this.stateFile)) {
      state.updatedAt = new Date().toISOString();
      this.writeAtomic(this.stateFile, state);
    }
    return state;
  }

  updateCardProgress(
    cardId: string,
    payload: {
      status: MasteryStatus;
      notes?: string;
      durationSeconds?: number;
    },
    now = new Date()
  ): InterviewReviewState {
    const state = this.loadState();
    const prev = state.cards[cardId];
    const schedule = computeNextReview(prev, payload.status, now);

    state.cards[cardId] = {
      cardId,
      status: payload.status,
      dueDate: schedule.dueDate,
      lastReviewedAt: now.toISOString(),
      reviewCount: (prev?.reviewCount ?? 0) + 1,
      streak: schedule.streak,
      sameDayRetry: schedule.sameDayRetry,
      lastDurationSeconds: payload.durationSeconds ?? prev?.lastDurationSeconds,
      notes: payload.notes !== undefined ? payload.notes : prev?.notes,
    };
    state.updatedAt = now.toISOString();
    this.writeAtomic(this.stateFile, state);
    return state;
  }

  recordRehearsal(payload: {
    scriptId: string;
    durationSeconds?: number;
    targetSeconds?: number;
    mode?: 'read' | 'skeleton' | 'cloze';
    checkedHooks?: string[];
    hardSegmentIds?: string[];
    logRun?: boolean;
  }): InterviewReviewState {
    const state = this.loadState();
    const existing = state.scripts[payload.scriptId] ?? {
      scriptId: payload.scriptId,
      hardSegmentIds: [],
      runs: [],
    };

    if (payload.hardSegmentIds !== undefined) {
      existing.hardSegmentIds = Array.from(new Set(payload.hardSegmentIds));
    }

    if (payload.logRun && payload.durationSeconds !== undefined) {
      const run: RehearsalRun = {
        id: `run-${Date.now()}`,
        scriptId: payload.scriptId,
        timestamp: new Date().toISOString(),
        durationSeconds: payload.durationSeconds,
        targetSeconds: payload.targetSeconds ?? 120,
        mode: payload.mode ?? 'skeleton',
        checkedHooks: payload.checkedHooks ?? [],
        hardSegmentIds: existing.hardSegmentIds,
      };
      existing.runs = [run, ...existing.runs].slice(0, 30);
    }

    state.scripts[payload.scriptId] = existing;
    state.updatedAt = new Date().toISOString();
    this.writeAtomic(this.stateFile, state);
    return state;
  }

  saveSession(session: MockSession): MockSession {
    const safeId = session.id.replace(/[^a-zA-Z0-9_-]/g, '-');
    const file = path.join(this.sessionsDir, `${safeId}.json`);
    this.writeAtomic(file, session);
    return session;
  }

  listSessions(): MockSession[] {
    if (!fs.existsSync(this.sessionsDir)) return [];
    const files = fs
      .readdirSync(this.sessionsDir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse();

    const sessions: MockSession[] = [];
    for (const f of files.slice(0, 40)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(this.sessionsDir, f), 'utf8')) as MockSession;
        sessions.push(parsed);
      } catch {
        // skip unreadable file
      }
    }
    return sessions;
  }
}
