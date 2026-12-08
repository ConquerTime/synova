import fs from 'node:fs';
import path from 'node:path';
import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from 'ts-fsrs';
import { learningModel } from './learning-model';
import type {
  DocReviewRecord,
  DocStatus,
  FsrsRatingKey,
  MasteryLevel,
  ReviewStateFile,
  WeakSpotMarkInput,
  WeakSpotRecord,
  WeakSpotResolvedBy,
} from './types';

const scheduler = fsrs({ enable_short_term: false });

const RATING_MAP: Record<FsrsRatingKey, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

function ratingToMastery(rating: FsrsRatingKey): MasteryLevel {
  switch (rating) {
    case 'again':
      return 'gap';
    case 'hard':
      return 'partial';
    case 'good':
    case 'easy':
      return 'strong';
  }
}

function serializeCard(card: Card): DocReviewRecord['fsrsCard'] {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    learning_steps: card.learning_steps,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : undefined,
  };
}

function deserializeCard(raw: DocReviewRecord['fsrsCard']): Card {
  return {
    due: new Date(raw.due),
    stability: raw.stability,
    difficulty: raw.difficulty,
    scheduled_days: raw.scheduled_days,
    reps: raw.reps,
    lapses: raw.lapses,
    learning_steps: raw.learning_steps ?? 0,
    state: (raw.state as State) ?? State.New,
    last_review: raw.last_review ? new Date(raw.last_review) : undefined,
  };
}

export function todayYmd(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function createPlaceholderRecord(docId: string, now: Date): DocReviewRecord {
  // 仅为挂载 weakSpots 或状态覆盖而建立，不进入 FSRS 到期队列。
  return {
    docId,
    mastery: 'untested',
    dueDate: todayYmd(now),
    dueAt: now.toISOString(),
    reviewCount: 0,
    streak: 0,
    fsrsCard: serializeCard(createEmptyCard(now)),
    logs: [],
  };
}

export class ReviewStore {
  private kbDir: string;
  private stateFile: string;

  constructor(kbRoot: string) {
    this.kbDir = path.join(kbRoot, '.kb');
    this.stateFile = path.join(this.kbDir, 'review-state.json');
    fs.mkdirSync(this.kbDir, { recursive: true });
    fs.mkdirSync(path.join(this.kbDir, 'ai-sessions'), { recursive: true });
  }

  private writeAtomic(data: ReviewStateFile): void {
    const tmp = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, this.stateFile);
  }

  loadState(): ReviewStateFile {
    if (!fs.existsSync(this.stateFile)) {
      const initial: ReviewStateFile = {
        version: 1,
        updatedAt: new Date().toISOString(),
        docs: {},
      };
      this.writeAtomic(initial);
      return initial;
    }

    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as Partial<ReviewStateFile>;
      return {
        version: parsed.version ?? 1,
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
        docs: parsed.docs ?? {},
      };
    } catch {
      const backup = `${this.stateFile}.corrupt-${Date.now()}`;
      fs.copyFileSync(this.stateFile, backup);
      const recovered: ReviewStateFile = {
        version: 1,
        updatedAt: new Date().toISOString(),
        docs: {},
      };
      this.writeAtomic(recovered);
      return recovered;
    }
  }

  rateDocument(
    docId: string,
    rating: FsrsRatingKey,
    note?: string,
    now = new Date()
  ): { record: DocReviewRecord; state: ReviewStateFile } {
    const state = this.loadState();
    const prev = state.docs[docId];
    const baseCard = prev?.fsrsCard ? deserializeCard(prev.fsrsCard) : createEmptyCard(now);
    const outcome = scheduler.next(baseCard, now, RATING_MAP[rating]);
    const nextCard = outcome.card;
    const dueAt = nextCard.due.toISOString();
    const dueDate = dueAt.slice(0, 10);
    const mastery = ratingToMastery(rating);
    const streak = rating === 'again' ? 0 : (prev?.streak ?? 0) + 1;

    const cleanNote = note?.trim();
    const nextLogs = [
      ...(prev?.logs ?? []),
      {
        timestamp: now.toISOString(),
        rating,
        ...(cleanNote ? { note: cleanNote } : {}),
        scheduledDays: nextCard.scheduled_days,
      },
    ].slice(-30);

    const record: DocReviewRecord = {
      docId,
      mastery,
      statusOverride: prev?.statusOverride,
      dueDate,
      dueAt,
      lastReviewedAt: now.toISOString(),
      reviewCount: (prev?.reviewCount ?? 0) + 1,
      streak,
      fsrsCard: serializeCard(nextCard),
      logs: nextLogs,
      ...(prev?.enrolledAt ? { enrolledAt: prev.enrolledAt } : {}),
      ...(prev?.weakSpots ? { weakSpots: prev.weakSpots } : {}),
    };

    state.docs[docId] = record;
    state.updatedAt = now.toISOString();
    this.writeAtomic(state);
    return { record, state };
  }

  /**
   * 「标记学完并加入复习」的 FSRS 激活：已有评分或已入队则幂等返回；
   * 否则写入 enrolledAt，并把首次到期日排到 T + firstDueDays（默认次日）。
   * 未首测的 enrolled 记录在到期日前不会进入 dueIds。
   */
  enrollForReview(
    docId: string,
    options: { firstDueDays?: number } = {},
    now = new Date()
  ): { record: DocReviewRecord; state: ReviewStateFile; enrolled: boolean } {
    const state = this.loadState();
    const prev = state.docs[docId];
    if (prev && ((prev.reviewCount ?? 0) > 0 || prev.enrolledAt)) {
      return { record: prev, state, enrolled: false };
    }

    const firstDueDays = Number.isFinite(options.firstDueDays) ? options.firstDueDays! : 1;
    const dueAt = new Date(now.getTime() + firstDueDays * 24 * 60 * 60 * 1000);
    const base = prev ?? createPlaceholderRecord(docId, now);
    const record: DocReviewRecord = {
      ...base,
      docId,
      mastery: 'untested',
      reviewCount: prev?.reviewCount ?? 0,
      streak: prev?.streak ?? 0,
      dueDate: todayYmd(dueAt),
      dueAt: dueAt.toISOString(),
      enrolledAt: now.toISOString(),
    };

    state.docs[docId] = record;
    state.updatedAt = now.toISOString();
    this.writeAtomic(state);
    return { record, state, enrolled: true };
  }

  /**
   * 撤销学完时清除「尚未首测」的入队痕迹。已经产生真实 FSRS 评分的记录不动，
   * 避免把用户的学习历史误删。
   */
  clearEnrollmentIfUntested(
    docId: string,
    now = new Date()
  ): { record: DocReviewRecord | null; state: ReviewStateFile; cleared: boolean } {
    const state = this.loadState();
    const prev = state.docs[docId];
    if (!prev?.enrolledAt || (prev.reviewCount ?? 0) > 0) {
      return { record: prev ?? null, state, cleared: false };
    }
    const record: DocReviewRecord = { ...prev };
    delete record.enrolledAt;
    state.docs[docId] = record;
    state.updatedAt = now.toISOString();
    this.writeAtomic(state);
    return { record, state, cleared: true };
  }

  setStatusOverride(
    docId: string,
    status: DocStatus,
    now = new Date()
  ): { record: DocReviewRecord; state: ReviewStateFile } {
    const state = this.loadState();
    const prev = state.docs[docId];

    const record: DocReviewRecord = prev
      ? { ...prev, statusOverride: status }
      : createPlaceholderRecord(docId, now);

    if (!prev) record.statusOverride = status;

    state.docs[docId] = record;
    state.updatedAt = now.toISOString();
    this.writeAtomic(state);
    return { record, state };
  }

  markWeakSpot(
    docId: string,
    input: WeakSpotMarkInput,
    now = new Date()
  ): { record: DocReviewRecord; state: ReviewStateFile } {
    const state = this.loadState();
    const prev = state.docs[docId];
    const record: DocReviewRecord = prev
      ? { ...prev, weakSpots: { ...(prev.weakSpots ?? {}) } }
      : { ...createPlaceholderRecord(docId, now), weakSpots: {} };

    const weakSpots = record.weakSpots!;
    const existing = weakSpots[input.key];
    const stampedAt = now.toISOString();

    if (!existing) {
      weakSpots[input.key] = {
        key: input.key,
        kind: input.kind,
        anchorId: input.anchorId,
        titleSnapshot: input.titleSnapshot,
        ...(input.fingerprint ? { fingerprint: input.fingerprint } : {}),
        status: 'active',
        stuckCount: 1,
        markedAt: stampedAt,
      };
    } else if (existing.status === 'active') {
      // 幂等重复标红：只刷新快照/指纹，不累计复发次数。
      // 宫殿房间的「模糊」是逐轮记录，通过 incrementActive 累积 stuckCount。
      weakSpots[input.key] = {
        ...existing,
        kind: input.kind,
        anchorId: input.anchorId,
        titleSnapshot: input.titleSnapshot,
        ...(input.fingerprint
          ? { fingerprint: input.fingerprint }
          : { fingerprint: existing.fingerprint }),
        ...(input.incrementActive
          ? { stuckCount: existing.stuckCount + 1, markedAt: stampedAt }
          : {}),
      };
    } else {
      weakSpots[input.key] = {
        key: input.key,
        kind: input.kind,
        anchorId: input.anchorId,
        titleSnapshot: input.titleSnapshot,
        ...(input.fingerprint ? { fingerprint: input.fingerprint } : {}),
        status: 'active',
        stuckCount: existing.stuckCount + 1,
        markedAt: stampedAt,
        // 复发只清除消红字段；上次测试时间仍然有效，供补漏优先级排序。
        ...(existing.lastTestedAt
          ? { lastTestedAt: existing.lastTestedAt }
          : {}),
      };
    }

    state.docs[docId] = record;
    state.updatedAt = stampedAt;
    this.writeAtomic(state);
    return { record, state };
  }

  resolveWeakSpot(
    docId: string,
    key: string,
    resolvedBy: WeakSpotResolvedBy,
    now = new Date()
  ): { record: DocReviewRecord | null; state: ReviewStateFile } {
    const state = this.loadState();
    const prev = state.docs[docId];
    if (!prev?.weakSpots?.[key]) {
      return { record: prev ?? null, state };
    }

    const stampedAt = now.toISOString();
    const nextSpot: WeakSpotRecord = {
      ...prev.weakSpots[key],
      status: 'resolved',
      resolvedAt: stampedAt,
      resolvedBy,
      lastTestedAt: stampedAt,
    };
    const record: DocReviewRecord = {
      ...prev,
      weakSpots: { ...prev.weakSpots, [key]: nextSpot },
    };
    state.docs[docId] = record;
    state.updatedAt = stampedAt;
    this.writeAtomic(state);
    return { record, state };
  }

  touchWeakSpots(
    docId: string,
    keys: string[],
    now = new Date()
  ): { record: DocReviewRecord | null; state: ReviewStateFile } {
    const state = this.loadState();
    const prev = state.docs[docId];
    if (!prev?.weakSpots) return { record: prev ?? null, state };

    const stampedAt = now.toISOString();
    let touched = false;
    const nextWeakSpots: Record<string, WeakSpotRecord> = { ...prev.weakSpots };
    for (const key of keys) {
      const spot = nextWeakSpots[key];
      if (!spot) continue;
      nextWeakSpots[key] = { ...spot, lastTestedAt: stampedAt };
      touched = true;
    }
    if (!touched) return { record: prev, state };

    const record: DocReviewRecord = { ...prev, weakSpots: nextWeakSpots };
    state.docs[docId] = record;
    state.updatedAt = stampedAt;
    this.writeAtomic(state);
    return { record, state };
  }

  cleanupWeakSpots(
    docId: string,
    keys: string[],
    now = new Date()
  ): { record: DocReviewRecord | null; state: ReviewStateFile } {
    const state = this.loadState();
    const prev = state.docs[docId];
    if (!prev?.weakSpots) return { record: prev ?? null, state };

    const nextWeakSpots: Record<string, WeakSpotRecord> = { ...prev.weakSpots };
    let removed = false;
    for (const key of keys) {
      if (nextWeakSpots[key]) {
        delete nextWeakSpots[key];
        removed = true;
      }
    }
    if (!removed) return { record: prev, state };

    const stampedAt = now.toISOString();
    const record: DocReviewRecord = { ...prev, weakSpots: nextWeakSpots };
    state.docs[docId] = record;
    state.updatedAt = stampedAt;
    this.writeAtomic(state);
    return { record, state };
  }

  getDueDocIds(
    allDocIds: string[],
    state: ReviewStateFile,
    now = new Date(),
    options?: {
      activeWeakSpotDocIds?: ReadonlySet<string>;
      /** 显式关闭复习的文档不进入到期队列（来源：learning-state）。 */
      reviewDisabledDocIds?: ReadonlySet<string>;
    }
  ): string[] {
    const weakDocIds = options?.activeWeakSpotDocIds;
    const disabledDocIds = options?.reviewDisabledDocIds;
    const due: Array<{
      id: string;
      priority: number;
      dueDate: string;
      weak: number;
    }> = [];

    for (const docId of allDocIds) {
      // 单一到期谓词由 learning-state/model.js 提供，CLI 与 App 口径一致。
      if (
        !learningModel.isReviewRecordDue(docId, {
          reviewState: state,
          reviewDisabledDocIds: disabledDocIds,
          now,
        })
      ) {
        continue;
      }
      const rec = state.docs[docId];
      if (!rec) continue;
      due.push({
        id: docId,
        priority: rec.mastery === 'gap' ? 0 : rec.mastery === 'partial' ? 1 : 2,
        dueDate: rec.dueDate,
        weak: weakDocIds?.has(docId) ? 0 : 1,
      });
    }

    due.sort(
      (a, b) =>
        a.weak - b.weak ||
        a.priority - b.priority ||
        a.dueDate.localeCompare(b.dueDate)
    );
    return due.map((item) => item.id);
  }
}
