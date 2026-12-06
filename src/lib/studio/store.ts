import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeArticleAssetRef } from './storyboard-parser';
import {
  STUDIO_PUBLISH_CHANNEL_STATUSES,
  type AddStudioFlywheelItemInput,
  type DeleteStudioFlywheelItemInput,
  type RecordStudioL3AuditInput,
  type RecordStudioRehearsalInput,
  type RedactionProfile,
  type StudioFlywheelItem,
  type StudioL3AuditRecord,
  type StudioL3DriftRisk,
  type StudioL3FingerprintRisk,
  type StudioL3RiskSeverity,
  type StudioL3SessionArchive,
  type StudioPacketState,
  type StudioPublishChannelRecord,
  type StudioPublishChannelStatus,
  type StudioRehearsalRun,
  type StudioStateFile,
  type UpdateStudioFlywheelItemInput,
  type UpdateStudioPublishChannelInput,
} from './types';
import { isPlainObject } from './utils';

const MAX_REHEARSAL_RUNS = 50;
const MAX_L3_AUDITS = 30;
const VALID_SEVERITIES = new Set<StudioL3RiskSeverity>(['high', 'medium', 'low']);
const VALID_PROFILES = new Set<RedactionProfile>(['strict', 'generalized', 'public']);
const VALID_CHANNEL_STATUSES = new Set<StudioPublishChannelStatus>(STUDIO_PUBLISH_CHANNEL_STATUSES);

function createEmptyPacketState(): StudioPacketState {
  return {
    rehearsals: [],
    confirmedAssetHashes: {},
    publishChannels: {},
    flywheel: [],
  };
}

function createEmptyState(updatedAt = new Date(0).toISOString()): StudioStateFile {
  return {
    version: 1,
    updatedAt,
    packets: {},
  };
}

function normalizeStringRecord(raw: unknown): Record<string, string> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && k.trim()) {
      out[k.trim()] = v;
    }
  }
  return out;
}

function normalizeNumberRecord(raw: unknown): Record<string, number> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && k.trim()) {
      out[k.trim()] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeRehearsalRun(raw: unknown): StudioRehearsalRun | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || typeof raw.timestamp !== 'string') return null;
  if (typeof raw.durationSec !== 'number' || !Number.isFinite(raw.durationSec)) return null;
  const targetTotalSec =
    typeof raw.targetTotalSec === 'number' && Number.isFinite(raw.targetTotalSec)
      ? raw.targetTotalSec
      : 0;
  const overtimeSec =
    typeof raw.overtimeSec === 'number' && Number.isFinite(raw.overtimeSec)
      ? Math.max(0, raw.overtimeSec)
      : targetTotalSec > 0
        ? Math.max(0, Number((raw.durationSec - targetTotalSec).toFixed(2)))
        : 0;
  const stumbleSceneIds = Array.isArray(raw.stumbleSceneIds)
    ? Array.from(
        new Set(raw.stumbleSceneIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0))
      )
    : [];

  let stumbleNotes: Record<string, string> | string | undefined;
  if (typeof raw.stumbleNotes === 'string' && raw.stumbleNotes.trim()) {
    stumbleNotes = raw.stumbleNotes.trim();
  } else if (isPlainObject(raw.stumbleNotes)) {
    const notesObj: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw.stumbleNotes)) {
      if (typeof v === 'string' && v.trim() && k.trim()) {
        notesObj[k.trim()] = v.trim();
      }
    }
    if (Object.keys(notesObj).length > 0) {
      stumbleNotes = notesObj;
    }
  }

  const perSceneActualSec = normalizeNumberRecord(raw.perSceneActualSec);

  return {
    id: raw.id,
    timestamp: raw.timestamp,
    durationSec: raw.durationSec,
    targetTotalSec,
    overtimeSec,
    stumbleSceneIds,
    ...(stumbleNotes !== undefined ? { stumbleNotes } : {}),
    ...(perSceneActualSec !== undefined ? { perSceneActualSec } : {}),
  };
}

function normalizeRiskSeverity(raw: unknown): StudioL3RiskSeverity {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase() as StudioL3RiskSeverity;
    if (VALID_SEVERITIES.has(lower)) return lower;
  }
  return 'medium';
}

export function normalizeL3FingerprintRisks(raw: unknown): StudioL3FingerprintRisk[] {
  if (!Array.isArray(raw)) return [];
  const out: StudioL3FingerprintRisk[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const combination = typeof item.combination === 'string' ? item.combination.trim() : '';
    const reason = typeof item.reason === 'string' ? item.reason.trim() : '';
    if (!combination && !reason) continue;
    const suggestion = typeof item.suggestion === 'string' ? item.suggestion.trim() : '';
    const location = typeof item.location === 'string' && item.location.trim() ? item.location.trim() : undefined;
    out.push({
      severity: normalizeRiskSeverity(item.severity),
      ...(location ? { location } : {}),
      combination: combination || reason,
      reason: reason || combination,
      suggestion,
    });
  }
  return out;
}

export function normalizeL3DriftRisks(raw: unknown): StudioL3DriftRisk[] {
  if (!Array.isArray(raw)) return [];
  const out: StudioL3DriftRisk[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const articleClaim = typeof item.articleClaim === 'string' ? item.articleClaim.trim() : '';
    const scriptClaim = typeof item.scriptClaim === 'string' ? item.scriptClaim.trim() : '';
    const reason = typeof item.reason === 'string' ? item.reason.trim() : '';
    if (!articleClaim && !scriptClaim && !reason) continue;
    const suggestion = typeof item.suggestion === 'string' ? item.suggestion.trim() : '';
    out.push({
      severity: normalizeRiskSeverity(item.severity),
      articleClaim,
      scriptClaim,
      reason: reason || '长文与口播脚本存在口径差异',
      suggestion,
    });
  }
  return out;
}

function normalizeL3AuditRecord(raw: unknown): StudioL3AuditRecord | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    !raw.id.trim() ||
    typeof raw.timestamp !== 'string' ||
    !raw.timestamp.trim() ||
    typeof raw.summary !== 'string' ||
    typeof raw.passed !== 'boolean'
  ) {
    return null;
  }

  const redactionProfile =
    typeof raw.redactionProfile === 'string' && VALID_PROFILES.has(raw.redactionProfile as RedactionProfile)
      ? (raw.redactionProfile as RedactionProfile)
      : undefined;
  const provider = typeof raw.provider === 'string' && raw.provider.trim() ? raw.provider.trim() : undefined;
  const modelId = typeof raw.modelId === 'string' && raw.modelId.trim() ? raw.modelId.trim() : undefined;
  const sessionArchiveRelPath =
    typeof raw.sessionArchiveRelPath === 'string' && raw.sessionArchiveRelPath.trim()
      ? raw.sessionArchiveRelPath.trim()
      : undefined;
  const fingerprintRisks = Array.isArray(raw.fingerprintRisks)
    ? normalizeL3FingerprintRisks(raw.fingerprintRisks)
    : undefined;
  const driftRisks = Array.isArray(raw.driftRisks)
    ? normalizeL3DriftRisks(raw.driftRisks)
    : undefined;

  return {
    id: raw.id.trim(),
    timestamp: raw.timestamp.trim(),
    summary: raw.summary.trim(),
    passed: raw.passed,
    ...(redactionProfile ? { redactionProfile } : {}),
    ...(provider ? { provider } : {}),
    ...(modelId ? { modelId } : {}),
    ...(fingerprintRisks ? { fingerprintRisks } : {}),
    ...(driftRisks ? { driftRisks } : {}),
    ...(sessionArchiveRelPath ? { sessionArchiveRelPath } : {}),
  };
}

function normalizePublishChannelRecord(raw: unknown): StudioPublishChannelRecord | null {
  if (!isPlainObject(raw)) return null;
  const out: StudioPublishChannelRecord = {};
  if (typeof raw.status === 'string') {
    const trimmed = raw.status.trim();
    if (trimmed === 'draft') {
      out.status = 'draft';
    } else if (VALID_CHANNEL_STATUSES.has(trimmed as StudioPublishChannelStatus)) {
      out.status = trimmed as StudioPublishChannelStatus;
    }
  }
  if (typeof raw.url === 'string' && raw.url.trim()) {
    out.url = raw.url.trim();
  }
  if (typeof raw.publishedAt === 'string' && raw.publishedAt.trim()) {
    out.publishedAt = raw.publishedAt.trim();
  }
  if (typeof raw.notes === 'string' && raw.notes.trim()) {
    out.notes = raw.notes.trim();
  }
  return out;
}

function normalizePublishChannels(raw: unknown): Record<string, StudioPublishChannelRecord> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, StudioPublishChannelRecord> = {};
  for (const [k, v] of Object.entries(raw)) {
    const channel = k.trim();
    if (!channel) continue;
    const rec = normalizePublishChannelRecord(v);
    if (rec) {
      out[channel] = rec;
    }
  }
  return out;
}

function normalizeFlywheelItem(raw: unknown): StudioFlywheelItem | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.question !== 'string' || !raw.question.trim()) return null;

  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim()
      ? raw.createdAt.trim()
      : new Date(0).toISOString();
  const status: 'open' | 'resolved' = raw.status === 'resolved' ? 'resolved' : 'open';

  const out: StudioFlywheelItem = {
    id: raw.id.trim(),
    question: raw.question.trim(),
    status,
    createdAt,
  };

  if (
    raw.kind === 'question' ||
    raw.kind === 'challenge' ||
    raw.kind === 'empirical-finding'
  ) {
    out.kind = raw.kind;
  }
  if (typeof raw.targetDocId === 'string' && raw.targetDocId.trim()) {
    out.targetDocId = raw.targetDocId.trim();
  }
  if (typeof raw.notes === 'string' && raw.notes.trim()) {
    out.notes = raw.notes.trim();
  }
  if (typeof raw.resolvedAt === 'string' && raw.resolvedAt.trim()) {
    out.resolvedAt = raw.resolvedAt.trim();
  }

  return out;
}

function normalizeFlywheelItems(raw: unknown): StudioFlywheelItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: StudioFlywheelItem[] = [];
  for (const entry of raw) {
    const item = normalizeFlywheelItem(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function normalizePacketState(raw: unknown): StudioPacketState {
  if (!isPlainObject(raw)) {
    return createEmptyPacketState();
  }

  const rehearsals = Array.isArray(raw.rehearsals)
    ? raw.rehearsals
        .map(normalizeRehearsalRun)
        .filter((r): r is StudioRehearsalRun => r !== null)
    : [];
  const confirmedAssetHashes = normalizeStringRecord(raw.confirmedAssetHashes);
  const l3Audits = Array.isArray(raw.l3Audits)
    ? raw.l3Audits
        .map(normalizeL3AuditRecord)
        .filter((a): a is StudioL3AuditRecord => a !== null)
    : undefined;
  const publishChannels = normalizePublishChannels(raw.publishChannels);
  const flywheel = normalizeFlywheelItems(raw.flywheel);

  const normalized: StudioPacketState = {
    ...raw,
    rehearsals,
    confirmedAssetHashes,
    ...(l3Audits !== undefined ? { l3Audits } : {}),
    publishChannels,
    flywheel,
  };
  return normalized;
}

/**
 * Isolated sidecar persistence store for /studio.
 * Writes strictly to <kbRoot>/.kb/studio-state.json and ensures <kbRoot>/.kb/studio-sessions/ exists.
 * Never reads, writes, or touches .kb/review-state.json, .kb/interview-state.json, or .kb/interview-sessions/.
 */
export class StudioStore {
  readonly kbRoot: string;
  private kbDir: string;
  private stateFile: string;
  private sessionsDir: string;
  private revision = 0;
  private runSeq = 0;
  private tmpSeq = 0;

  constructor(kbRoot: string) {
    this.kbRoot = path.resolve(kbRoot);
    this.kbDir = path.join(/*turbopackIgnore: true*/ this.kbRoot, '.kb');
    this.stateFile = path.join(this.kbDir, 'studio-state.json');
    this.sessionsDir = path.join(this.kbDir, 'studio-sessions');
    fs.mkdirSync(this.kbDir, { recursive: true });
    fs.mkdirSync(this.sessionsDir, { recursive: true });
  }

  private writeAtomic(filePath: string, data: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.tmpSeq++;
    const tmp = `${filePath}.${process.pid}.${Date.now()}.${this.tmpSeq}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, filePath);
    this.revision++;
  }

  getRevision(): number {
    return this.revision;
  }

  getStateSignature(): string {
    if (!fs.existsSync(this.stateFile)) {
      return `missing:${this.revision}`;
    }
    try {
      const st = fs.statSync(this.stateFile);
      return `${st.mtimeMs}:${st.size}:${this.revision}`;
    } catch {
      return `unreadable:${this.revision}`;
    }
  }

  loadState(): StudioStateFile {
    if (!fs.existsSync(this.stateFile)) {
      return createEmptyState();
    }

    try {
      const rawText = fs.readFileSync(this.stateFile, 'utf8');
      const parsed = JSON.parse(rawText) as unknown;
      if (!isPlainObject(parsed)) {
        throw new Error('studio-state.json root is not an object');
      }

      const rawPackets = isPlainObject(parsed.packets) ? parsed.packets : {};
      const packets: Record<string, StudioPacketState> = {};
      for (const [slug, rawPkt] of Object.entries(rawPackets)) {
        if (slug.trim()) {
          packets[slug] = normalizePacketState(rawPkt);
        }
      }

      return {
        version: typeof parsed.version === 'number' && Number.isFinite(parsed.version) ? parsed.version : 1,
        updatedAt: typeof parsed.updatedAt === 'string' && parsed.updatedAt ? parsed.updatedAt : new Date().toISOString(),
        packets,
      };
    } catch {
      const backupPath = `${this.stateFile}.corrupt-${Date.now()}`;
      try {
        fs.copyFileSync(this.stateFile, backupPath);
      } catch {
        // ignore backup failure if file disappeared mid-read
      }
      const recovered = createEmptyState(new Date().toISOString());
      this.writeAtomic(this.stateFile, recovered);
      return recovered;
    }
  }

  getPacketState(slug: string): StudioPacketState {
    const state = this.loadState();
    return state.packets[slug] ?? createEmptyPacketState();
  }

  getConfirmedAssetHashes(slug: string): Record<string, string> {
    return { ...this.getPacketState(slug).confirmedAssetHashes };
  }

  recordRehearsal(
    input: Omit<RecordStudioRehearsalInput, 'action'>,
    now = new Date()
  ): StudioStateFile {
    const state = this.loadState();
    const existing = state.packets[input.slug] ?? createEmptyPacketState();

    const durationSec = Math.max(0, Number(input.durationSec));
    const targetTotalSec = Math.max(0, Number(input.targetTotalSec));
    const overtimeSec =
      targetTotalSec > 0
        ? Math.max(0, Number((durationSec - targetTotalSec).toFixed(2)))
        : 0;
    const stumbleSceneIds = Array.from(
      new Set(
        input.stumbleSceneIds
          .map((id) => id.trim())
          .filter((id) => id.length > 0)
      )
    );

    let cleanNotes: Record<string, string> | string | undefined;
    if (typeof input.stumbleNotes === 'string') {
      const trimmed = input.stumbleNotes.trim();
      if (trimmed) cleanNotes = trimmed;
    } else if (isPlainObject(input.stumbleNotes)) {
      const obj: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.stumbleNotes)) {
        if (typeof v === 'string' && v.trim() && k.trim()) {
          obj[k.trim()] = v.trim();
        }
      }
      if (Object.keys(obj).length > 0) {
        cleanNotes = obj;
      }
    }

    const cleanPerScene = normalizeNumberRecord(input.perSceneActualSec);

    this.runSeq++;
    const run: StudioRehearsalRun = {
      id: `run-${now.getTime()}-${this.runSeq}`,
      timestamp: now.toISOString(),
      durationSec,
      targetTotalSec,
      overtimeSec,
      stumbleSceneIds,
      ...(cleanNotes !== undefined ? { stumbleNotes: cleanNotes } : {}),
      ...(cleanPerScene !== undefined ? { perSceneActualSec: cleanPerScene } : {}),
    };

    const nextPacketState: StudioPacketState = {
      ...existing,
      rehearsals: [run, ...existing.rehearsals].slice(0, MAX_REHEARSAL_RUNS),
      confirmedAssetHashes: { ...existing.confirmedAssetHashes },
    };

    state.packets[input.slug] = nextPacketState;
    state.updatedAt = now.toISOString();
    this.writeAtomic(this.stateFile, state);
    return state;
  }

  ackAssetDrift(
    slug: string,
    assetHashes: Record<string, string>,
    now = new Date()
  ): StudioStateFile {
    const state = this.loadState();
    const existing = state.packets[slug] ?? createEmptyPacketState();
    const nextHashes: Record<string, string> = {
      ...existing.confirmedAssetHashes,
    };

    for (const [rawId, hash] of Object.entries(assetHashes)) {
      if (typeof hash !== 'string' || !hash.trim()) continue;
      const normId = normalizeArticleAssetRef(rawId);
      if (normId) {
        nextHashes[normId] = hash.trim();
      }
    }

    state.packets[slug] = {
      ...existing,
      rehearsals: [...existing.rehearsals],
      confirmedAssetHashes: nextHashes,
    };
    state.updatedAt = now.toISOString();
    this.writeAtomic(this.stateFile, state);
    return state;
  }

  updatePublishChannel(
    input: Omit<UpdateStudioPublishChannelInput, 'action'>,
    now = new Date()
  ): StudioStateFile {
    const state = this.loadState();
    const existing = state.packets[input.slug] ?? createEmptyPacketState();
    const channel = input.channel.trim();
    const prevRecord = existing.publishChannels?.[channel];

    const nextRecord: StudioPublishChannelRecord = {
      status: input.status,
    };

    if (input.url !== undefined) {
      const trimmedUrl = input.url.trim();
      if (trimmedUrl) {
        nextRecord.url = trimmedUrl;
      }
    } else if (prevRecord?.url) {
      nextRecord.url = prevRecord.url;
    }

    if (input.publishedAt !== undefined) {
      const trimmedPublishedAt = input.publishedAt.trim();
      if (trimmedPublishedAt) {
        nextRecord.publishedAt = trimmedPublishedAt;
      }
    } else if (input.status === 'published') {
      nextRecord.publishedAt = prevRecord?.publishedAt ?? now.toISOString();
    } else if (prevRecord?.publishedAt) {
      nextRecord.publishedAt = prevRecord.publishedAt;
    }

    if (input.notes !== undefined) {
      const trimmedNotes = input.notes.trim();
      if (trimmedNotes) {
        nextRecord.notes = trimmedNotes;
      }
    } else if (prevRecord?.notes) {
      nextRecord.notes = prevRecord.notes;
    }

    state.packets[input.slug] = {
      ...existing,
      rehearsals: [...existing.rehearsals],
      confirmedAssetHashes: { ...existing.confirmedAssetHashes },
      publishChannels: {
        ...(existing.publishChannels ?? {}),
        [channel]: nextRecord,
      },
    };
    state.updatedAt = now.toISOString();
    this.writeAtomic(this.stateFile, state);
    return state;
  }

  addFlywheelItem(
    input: Omit<AddStudioFlywheelItemInput, 'action'>,
    now = new Date()
  ): StudioStateFile {
    const question = input.question.trim();
    if (!question) {
      throw new Error('Flywheel item question cannot be empty');
    }

    const state = this.loadState();
    const existing = state.packets[input.slug] ?? createEmptyPacketState();
    const existingList = existing.flywheel ?? [];

    this.runSeq++;
    const item: StudioFlywheelItem = {
      id: `fw-${now.getTime()}-${this.runSeq}-${crypto.randomUUID().slice(0, 6)}`,
      question,
      status: 'open',
      createdAt: now.toISOString(),
    };

    if (input.kind) {
      item.kind = input.kind;
    }
    const targetDocId = input.targetDocId?.trim();
    if (targetDocId) {
      item.targetDocId = targetDocId;
    }
    const notes = input.notes?.trim();
    if (notes) {
      item.notes = notes;
    }

    state.packets[input.slug] = {
      ...existing,
      rehearsals: [...existing.rehearsals],
      confirmedAssetHashes: { ...existing.confirmedAssetHashes },
      flywheel: [item, ...existingList],
    };
    state.updatedAt = now.toISOString();
    this.writeAtomic(this.stateFile, state);
    return state;
  }

  updateFlywheelItem(
    input: Omit<UpdateStudioFlywheelItemInput, 'action'>,
    now = new Date()
  ): StudioStateFile | null {
    const state = this.loadState();
    const existing = state.packets[input.slug];
    if (!existing) return null;

    const existingList = existing.flywheel ?? [];
    const targetId = input.id.trim();
    const idx = existingList.findIndex((item) => item.id === targetId);
    if (idx === -1) return null;

    const prev = existingList[idx];
    const nextItem: StudioFlywheelItem = { ...prev };

    if (input.question !== undefined) {
      const q = input.question.trim();
      if (!q) {
        throw new Error('Flywheel item question cannot be empty');
      }
      nextItem.question = q;
    }

    if (input.kind !== undefined) {
      nextItem.kind = input.kind;
    }

    if (input.targetDocId !== undefined) {
      const docId = input.targetDocId.trim();
      if (docId) {
        nextItem.targetDocId = docId;
      } else {
        delete nextItem.targetDocId;
      }
    }

    if (input.notes !== undefined) {
      const notes = input.notes.trim();
      if (notes) {
        nextItem.notes = notes;
      } else {
        delete nextItem.notes;
      }
    }

    if (input.status !== undefined) {
      nextItem.status = input.status;
      if (input.status === 'resolved') {
        nextItem.resolvedAt = prev.resolvedAt ?? now.toISOString();
      } else {
        delete nextItem.resolvedAt;
      }
    }

    const nextList = [...existingList];
    nextList[idx] = nextItem;

    state.packets[input.slug] = {
      ...existing,
      rehearsals: [...existing.rehearsals],
      confirmedAssetHashes: { ...existing.confirmedAssetHashes },
      flywheel: nextList,
    };
    state.updatedAt = now.toISOString();
    this.writeAtomic(this.stateFile, state);
    return state;
  }

  deleteFlywheelItem(
    input: Omit<DeleteStudioFlywheelItemInput, 'action'>,
    now = new Date()
  ): StudioStateFile | null {
    const state = this.loadState();
    const existing = state.packets[input.slug];
    if (!existing) return null;

    const existingList = existing.flywheel ?? [];
    const targetId = input.id.trim();
    const nextList = existingList.filter((item) => item.id !== targetId);
    if (nextList.length === existingList.length) {
      return null;
    }

    state.packets[input.slug] = {
      ...existing,
      rehearsals: [...existing.rehearsals],
      confirmedAssetHashes: { ...existing.confirmedAssetHashes },
      flywheel: nextList,
    };
    state.updatedAt = now.toISOString();
    this.writeAtomic(this.stateFile, state);
    return state;
  }

  /**
   * Atomically archives a Gate 3 AI semantic audit session into `<kbRoot>/.kb/studio-sessions/`
   * and appends its summary record to `state.packets[slug].l3Audits`, preserving all other packet fields.
   */
  recordL3Audit(
    slug: string,
    input: RecordStudioL3AuditInput,
    now = new Date()
  ): {
    state: StudioStateFile;
    record: StudioL3AuditRecord;
    archiveRelPath: string;
    archiveAbsPath: string;
  } {
    const safeSlug = slug.replace(/[^a-zA-Z0-9._-]/g, '-');
    const ts = now.getTime();
    this.runSeq++;

    let archiveFileName = `l3-${safeSlug}-${ts}.json`;
    let archiveAbsPath = path.join(this.sessionsDir, archiveFileName);
    if (fs.existsSync(archiveAbsPath)) {
      archiveFileName = `l3-${safeSlug}-${ts}-${this.runSeq}.json`;
      archiveAbsPath = path.join(this.sessionsDir, archiveFileName);
    }
    const archiveRelPath = `.kb/studio-sessions/${archiveFileName}`;
    const timestamp = now.toISOString();
    const id = `l3-${ts}-${this.runSeq}`;

    const fingerprintRisks = normalizeL3FingerprintRisks(input.fingerprintRisks);
    const driftRisks = normalizeL3DriftRisks(input.driftRisks);

    const record: StudioL3AuditRecord = {
      id,
      timestamp,
      summary: input.summary.trim() || (input.passed ? 'Gate 3 AI 语义审计通过' : 'Gate 3 AI 语义审计检出潜在风险'),
      passed: input.passed,
      redactionProfile: input.redactionProfile,
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.modelId ? { modelId: input.modelId } : {}),
      fingerprintRisks,
      driftRisks,
      sessionArchiveRelPath: archiveRelPath,
    };

    const archivePayload: StudioL3SessionArchive = {
      version: 1,
      id,
      slug,
      timestamp,
      redactionProfile: input.redactionProfile,
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.modelId ? { modelId: input.modelId } : {}),
      basedOnDocIds: [...(input.basedOnDocIds ?? [])],
      verdict: {
        passed: record.passed,
        summary: record.summary,
        fingerprintRisks,
        driftRisks,
      },
      rawMarkdown: input.rawMarkdown,
      record,
    };

    this.writeAtomic(archiveAbsPath, archivePayload);

    const state = this.loadState();
    const existing = state.packets[slug] ?? createEmptyPacketState();
    const prevAudits = Array.isArray(existing.l3Audits) ? existing.l3Audits : [];
    const nextAudits = [...prevAudits, record].slice(-MAX_L3_AUDITS);

    state.packets[slug] = {
      ...existing,
      rehearsals: [...existing.rehearsals],
      confirmedAssetHashes: { ...existing.confirmedAssetHashes },
      l3Audits: nextAudits,
    };
    state.updatedAt = timestamp;
    this.writeAtomic(this.stateFile, state);

    return {
      state,
      record,
      archiveRelPath,
      archiveAbsPath,
    };
  }
}
