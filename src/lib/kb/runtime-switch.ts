import { KbIndexManager } from './index-manager';
import { validateKbRoot } from './kb-root-resolver';
import type { KbSettingsError, KbSettingsErrorCode } from './kb-settings-types';
import { writeUserConfig } from './user-config';

interface KbRuntimeState {
  switching: boolean;
  inFlightWrites: number;
  listeners: Set<() => void>;
}

declare global {
  var __synovaKbRuntime: KbRuntimeState | undefined;
}

function runtime(): KbRuntimeState {
  if (!globalThis.__synovaKbRuntime) {
    globalThis.__synovaKbRuntime = {
      switching: false,
      inFlightWrites: 0,
      listeners: new Set(),
    };
  }
  return globalThis.__synovaKbRuntime;
}

export function isKbSwitchBusy(): boolean {
  const state = runtime();
  return state.switching || state.inFlightWrites > 0;
}

export function beginKbWrite(): (() => void) | null {
  const state = runtime();
  // Reject new writes once a switch has started. The route wrapper turns this
  // into a 423 response, so no write can operate on the old managers while a
  // switch is publishing the new KB.
  if (state.switching) return null;
  state.inFlightWrites += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.inFlightWrites = Math.max(0, state.inFlightWrites - 1);
  };
}

export async function withKbWrite<T>(
  fn: () => Promise<T> | T
): Promise<T | Response> {
  const end = beginKbWrite();
  if (!end) {
    return new Response(
      JSON.stringify({ error: 'busy', message: '知识库正在切换，请稍后重试' }),
      {
        status: 423,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }
    );
  }
  try {
    return await fn();
  } finally {
    end();
  }
}

export function subscribeKbRuntime(listener: () => void): () => void {
  const state = runtime();
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
}

function notifyKbSwitched(): void {
  for (const listener of runtime().listeners) {
    try {
      listener();
    } catch {
      // listener errors must not break the switch
    }
  }
}

export interface SwitchKbResult {
  ok: boolean;
  error?: KbSettingsError;
}

/**
 * Transactional hot switch: build and validate the new managers first, persist
 * config, then swap globals. Any failure leaves the current KB untouched.
 */
export async function switchKbRoot(
  targetRoot: string,
  options?: { persist?: boolean; watchEnabled?: boolean }
): Promise<SwitchKbResult> {
  if (process.env.KB_ROOT?.trim()) {
    return {
      ok: false,
      error: { error: 'env_locked', message: 'KB_ROOT 环境变量优先，界面无法修改' },
    };
  }
  const state = runtime();
  if (state.switching || state.inFlightWrites > 0) {
    return {
      ok: false,
      error: { error: 'busy', message: '有写入或切换正在进行，请稍后重试' },
    };
  }

  const validation = validateKbRoot(targetRoot);
  if (!validation.ok) {
    return {
      ok: false,
      error: { error: validation.code, message: validation.message },
    };
  }

  state.switching = true;
  let nextIndex: KbIndexManager | null = null;
  const oldIndex = globalThis.__secondBrainIndexManager;
  try {
    const createdIndex = new KbIndexManager(validation.kbRoot, {
      watchEnabled: options?.watchEnabled ?? process.env.SYNOVA_WATCH !== '0',
    });
    nextIndex = createdIndex;

    const [studioMod, interviewMod] = await Promise.all([
      import('@/lib/studio/corpus'),
      import('@/lib/interview/corpus'),
    ]);
    const nextStudio = new studioMod.StudioCorpusManager(validation.kbRoot, {
      kbManager: createdIndex,
    });
    const nextInterview = new interviewMod.InterviewCorpusManager(validation.kbRoot);

    // A write may have started while the dynamic imports were loading. Abort
    // before publishing the new managers so that write keeps the old KB.
    if (state.inFlightWrites > 0) {
      nextIndex.close();
      nextIndex = null;
      return {
        ok: false,
        error: { error: 'busy', message: '有写入正在进行，请稍后重试' },
      };
    }

    if (options?.persist !== false) {
      try {
        writeUserConfig(validation.kbRoot);
      } catch {
        nextIndex?.close();
        nextIndex = null;
        return {
          ok: false,
          error: {
            error: 'no_permission' as KbSettingsErrorCode,
            message: '无法写入用户配置，请检查配置目录权限',
          },
        };
      }
    }

    globalThis.__secondBrainIndexManager = createdIndex;
    globalThis.__secondBrainStudioManager = nextStudio;
    globalThis.__secondBrainStudioSubscribed = false;
    globalThis.__secondBrainInterviewManager = nextInterview;
    globalThis.__secondBrainInterviewSubscribed = false;

    // Re-subscribe studio/interview to the new index manager. Subscription
    // failures must not roll back an already-successful switch.
    try {
      studioMod.getStudioCorpusManager();
      interviewMod.getInterviewCorpusManager();
    } catch {
      // managers still work via lazy mtime checks
    }

    try {
      oldIndex?.close();
    } catch {
      // old watcher cleanup is best effort
    }
    notifyKbSwitched();
    return { ok: true };
  } catch {
    nextIndex?.close();
    return {
      ok: false,
      error: { error: 'not_kb', message: '新知识库初始化失败，已保留旧知识库' },
    };
  } finally {
    state.switching = false;
  }
}

export function resetKbRuntimeForTests(): void {
  globalThis.__secondBrainIndexManager?.close();
  globalThis.__secondBrainIndexManager = undefined;
  globalThis.__secondBrainStudioManager = undefined;
  globalThis.__secondBrainStudioSubscribed = false;
  globalThis.__secondBrainInterviewManager = undefined;
  globalThis.__secondBrainInterviewSubscribed = false;
  const state = runtime();
  state.switching = false;
  state.inFlightWrites = 0;
  state.listeners.clear();
}
