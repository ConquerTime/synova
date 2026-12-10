import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  compareSessionsDesc,
  deriveChatSessionTitle,
  deriveQuizSessionTitle,
  isSafeAiSessionId,
  normalizeAiSessionRecord,
  shouldPersistChatTurn,
  type AiChatMessageRecord,
  type AiChatMode,
  type AiChatSessionRecord,
  type AiDocSessionsMap,
  type AiQuizQuestionRecord,
  type AiQuizSessionRecord,
  type AiSessionRecord,
} from './ai-session-state';

export class AiSessionValidationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'AiSessionValidationError';
    this.code = code;
  }
}

function isWithinDir(parentReal: string, childPath: string): boolean {
  const normalizedParent = parentReal.endsWith(path.sep)
    ? parentReal
    : parentReal + path.sep;
  return childPath.startsWith(normalizedParent);
}

function generateSessionId(prefix: string, now: Date): string {
  const stamp = now.getTime().toString(36);
  const rand = crypto.randomBytes(4).toString('hex');
  return `ai-${prefix}-${stamp}-${rand}`;
}

function normalizeFocusKeysInput(keys?: string[]): string[] | undefined {
  if (!keys || keys.length === 0) return undefined;
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const key of keys) {
    const trimmed = key.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    clean.push(trimmed);
  }
  return clean.length > 0 ? clean : undefined;
}

export class AiSessionStore {
  readonly kbRoot: string;
  readonly sessionsDir: string;

  constructor(kbRoot: string) {
    this.kbRoot = path.resolve(kbRoot);
    this.sessionsDir = path.join(this.kbRoot, '.kb', 'ai-sessions');
  }

  private resolveRealSessionsDir(createIfMissing: boolean): string | null {
    let realRoot: string;
    try {
      realRoot = fs.realpathSync(this.kbRoot);
    } catch {
      return null;
    }

    if (!fs.existsSync(this.sessionsDir)) {
      if (!createIfMissing) return null;
      fs.mkdirSync(this.sessionsDir, { recursive: true });
    }

    let realDir: string;
    try {
      const lstat = fs.lstatSync(this.sessionsDir);
      if (lstat.isSymbolicLink() || !lstat.isDirectory()) return null;
      realDir = fs.realpathSync(this.sessionsDir);
    } catch {
      return null;
    }

    if (!isWithinDir(realRoot, realDir)) {
      return null;
    }

    return realDir;
  }

  private resolveSafeTargetPath(
    id: string,
    createDirIfMissing: boolean
  ): { filePath: string; realDir: string } | null {
    if (!isSafeAiSessionId(id)) return null;
    const realDir = this.resolveRealSessionsDir(createDirIfMissing);
    if (!realDir) return null;

    const candidate = path.resolve(realDir, `${id}.json`);
    if (path.dirname(candidate) !== realDir || !isWithinDir(realDir, candidate)) {
      return null;
    }

    try {
      const lstat = fs.lstatSync(candidate);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        return null;
      }
      const realCandidate = fs.realpathSync(candidate);
      if (!isWithinDir(realDir, realCandidate)) {
        return null;
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') return null;
    }

    return { filePath: candidate, realDir };
  }

  private writeAtomic(filePath: string, data: AiSessionRecord): void {
    const tmp = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
      fs.renameSync(tmp, filePath);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // best-effort temp cleanup
      }
      throw err;
    }
  }

  private readRecordFromFile(
    realDir: string,
    filePath: string,
    fallbackId: string
  ): AiSessionRecord | null {
    try {
      const lstat = fs.lstatSync(filePath);
      if (lstat.isSymbolicLink() || !lstat.isFile()) return null;
      const realFile = fs.realpathSync(filePath);
      if (!isWithinDir(realDir, realFile)) return null;
      const rawText = fs.readFileSync(realFile, 'utf8');
      const parsed: unknown = JSON.parse(rawText);
      return normalizeAiSessionRecord(parsed, fallbackId);
    } catch {
      return null;
    }
  }

  getById(id: string): AiSessionRecord | null {
    const resolved = this.resolveSafeTargetPath(id, false);
    if (!resolved) return null;
    if (!fs.existsSync(resolved.filePath)) return null;
    return this.readRecordFromFile(resolved.realDir, resolved.filePath, id);
  }

  listForDoc(docId: string): AiDocSessionsMap {
    const result: AiDocSessionsMap = {
      feynman: [],
      quiz: [],
      interviewer: [],
    };
    const realDir = this.resolveRealSessionsDir(false);
    if (!realDir) return result;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(realDir, { withFileTypes: true });
    } catch {
      return result;
    }

    for (const entry of entries) {
      if (!entry.name.endsWith('.json')) continue;
      if (entry.isSymbolicLink() || !entry.isFile()) continue;
      const fallbackId = entry.name.slice(0, -'.json'.length);
      if (!isSafeAiSessionId(fallbackId)) continue;

      const filePath = path.join(realDir, entry.name);
      const record = this.readRecordFromFile(realDir, filePath, fallbackId);
      if (!record || record.docId !== docId) continue;

      if (record.mode === 'quiz') {
        result.quiz.push(record);
      } else if (record.mode === 'feynman') {
        result.feynman.push(record);
      } else {
        result.interviewer.push(record);
      }
    }

    result.feynman.sort(compareSessionsDesc);
    result.quiz.sort(compareSessionsDesc);
    result.interviewer.sort(compareSessionsDesc);
    return result;
  }

  saveChatSession(input: {
    docId: string;
    mode: AiChatMode;
    sessionId?: string;
    messages: AiChatMessageRecord[];
    focusWeakSpotKeys?: string[];
    now?: Date;
  }): AiChatSessionRecord {
    const docId = input.docId.trim();
    if (!docId) {
      throw new AiSessionValidationError('invalid-doc', '缺少有效文档 ID');
    }

    const sanitizedMessages: AiChatMessageRecord[] = input.messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
      .map((m, idx) => {
        const msg: AiChatMessageRecord = {
          id: m.id?.trim() || `msg-${idx + 1}`,
          role: m.role,
          text: m.text,
        };
        if (m.partial === true) msg.partial = true;
        return msg;
      });

    if (!shouldPersistChatTurn(sanitizedMessages)) {
      throw new AiSessionValidationError(
        'empty-turn',
        '当前对话尚无已产出可见正文的助手回复，不写入历史'
      );
    }

    const now = input.now ?? new Date();
    const nowIso = now.toISOString();

    let id: string;
    let existing: AiSessionRecord | null = null;
    if (input.sessionId !== undefined) {
      if (!isSafeAiSessionId(input.sessionId)) {
        throw new AiSessionValidationError('invalid-session-id', '会话 ID 非法');
      }
      id = input.sessionId;
      existing = this.getById(id);
      if (existing && (existing.docId !== docId || existing.mode !== input.mode)) {
        throw new AiSessionValidationError(
          'session-mismatch',
          '会话归属文档或模式不匹配'
        );
      }
    } else {
      id = generateSessionId(input.mode, now);
    }

    const resolved = this.resolveSafeTargetPath(id, true);
    if (!resolved) {
      throw new AiSessionValidationError('unsafe-path', '会话存储路径越界或包含符号链接');
    }

    const focusKeys = normalizeFocusKeysInput(input.focusWeakSpotKeys);
    const record: AiChatSessionRecord = {
      version: 1,
      id,
      docId,
      mode: input.mode,
      title: deriveChatSessionTitle(sanitizedMessages, input.mode),
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      messages: sanitizedMessages,
    };
    if (focusKeys) {
      record.focusWeakSpotKeys = focusKeys;
    }

    this.writeAtomic(resolved.filePath, record);
    return record;
  }

  saveQuizSession(input: {
    docId: string;
    questions: AiQuizQuestionRecord[];
    focusWeakSpotKeys?: string[];
    sessionId?: string;
    now?: Date;
  }): AiQuizSessionRecord {
    const docId = input.docId.trim();
    if (!docId) {
      throw new AiSessionValidationError('invalid-doc', '缺少有效文档 ID');
    }
    if (!Array.isArray(input.questions) || input.questions.length === 0) {
      throw new AiSessionValidationError('empty-quiz', '快测题目为空，不写入历史');
    }

    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const id = input.sessionId ?? generateSessionId('quiz', now);
    if (!isSafeAiSessionId(id)) {
      throw new AiSessionValidationError('invalid-session-id', '会话 ID 非法');
    }

    const resolved = this.resolveSafeTargetPath(id, true);
    if (!resolved) {
      throw new AiSessionValidationError('unsafe-path', '会话存储路径越界或包含符号链接');
    }

    const focusKeys = normalizeFocusKeysInput(input.focusWeakSpotKeys);
    const record: AiQuizSessionRecord = {
      version: 1,
      id,
      docId,
      mode: 'quiz',
      title: deriveQuizSessionTitle(input.questions),
      createdAt: nowIso,
      updatedAt: nowIso,
      questions: input.questions,
    };
    if (focusKeys) {
      record.focusWeakSpotKeys = focusKeys;
    }

    this.writeAtomic(resolved.filePath, record);
    return record;
  }

  deleteSession(id: string): { deleted: boolean; unsafe?: boolean } {
    if (!isSafeAiSessionId(id)) {
      return { deleted: false, unsafe: true };
    }
    const realDir = this.resolveRealSessionsDir(false);
    if (!realDir) {
      return { deleted: false };
    }
    const candidate = path.resolve(realDir, `${id}.json`);
    if (path.dirname(candidate) !== realDir || !isWithinDir(realDir, candidate)) {
      return { deleted: false, unsafe: true };
    }

    try {
      const lstat = fs.lstatSync(candidate);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        return { deleted: false, unsafe: true };
      }
      const realCandidate = fs.realpathSync(candidate);
      if (!isWithinDir(realDir, realCandidate)) {
        return { deleted: false, unsafe: true };
      }
      fs.unlinkSync(realCandidate);
      return { deleted: true };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return { deleted: false };
      return { deleted: false, unsafe: true };
    }
  }
}
