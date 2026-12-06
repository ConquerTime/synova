import fs from 'node:fs';
import path from 'node:path';
import { auditStudioPacket } from './provenance-checker';
import { buildStoryboardHandoff } from './storyboard-handoff';
import type {
  PublishGateReport,
  StoryboardHandoff,
  StudioPacketSummary,
  WorkspaceStatus,
} from './types';
import {
  isValidWorkspaceSubpath,
  loadWorkspaceConfig,
  probeWorkspaceStatus,
  probeWorkspaceStatusWithConfig,
  resolveSafeWorkspacePath,
} from './workspace-bridge';

export { buildStoryboardHandoff };

export type SyncWorkspaceHandoffResult =
  | {
      status: 200;
      ok: true;
      storyboard: StoryboardHandoff;
      workspaceStatus: WorkspaceStatus;
    }
  | {
      status: 403;
      sandboxViolation: true;
      error: string;
    }
  | {
      status: 404;
      unmounted: true;
      error: string;
      storyboard: StoryboardHandoff;
      workspaceStatus: WorkspaceStatus;
    }
  | {
      status: 409;
      blocked: true;
      error: string;
      gate: PublishGateReport;
    };

function writeJsonAtomic(targetFile: string, payload: unknown): void {
  const tmpFile = `${targetFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpFile, targetFile);
}

/**
 * Enforces Gate 1 red-light guard, validates external workspace dual-sandbox paths,
 * creates `.studio-handoff/` and configured track directories (`video`, `video/out`, `demo`),
 * and atomically writes `.studio-handoff/storyboard.json`.
 */
export function syncWorkspaceHandoff(
  kbRoot: string,
  packet: StudioPacketSummary
): SyncWorkspaceHandoffResult {
  if (!packet.workspacePathValid || !isValidWorkspaceSubpath(packet.workspace.subpath)) {
    return {
      status: 403,
      sandboxViolation: true,
      error: '拒绝访问：00-brief.md 中的 workspace.subpath 非法，无法写入外部工作区',
    };
  }

  const gate = packet.gate ?? auditStudioPacket(kbRoot, packet).gate;
  if (gate.summary.gate1BlockCount > 0) {
    return {
      status: 409,
      blocked: true,
      error: `Gate 1 检测到 ${gate.summary.gate1BlockCount} 项阻断性敏感信息/本机路径，已拦截 storyboard.json 外部导出；请先完成脱敏处理。`,
      gate,
    };
  }

  const storyboard = buildStoryboardHandoff(packet);
  const loadedConfig = loadWorkspaceConfig(kbRoot);
  const workspaceStatus = probeWorkspaceStatusWithConfig(loadedConfig, packet);

  const dirsToCreate: string[] = [];
  const handoffDirRes = resolveSafeWorkspacePath(loadedConfig, packet, '.studio-handoff', {
    allowMissingLeaf: true,
    requireExistingRoot: true,
  });

  if (!handoffDirRes.ok) {
    if (handoffDirRes.status === 404) {
      return {
        status: 404,
        unmounted: true,
        error: handoffDirRes.error,
        storyboard,
        workspaceStatus,
      };
    }
    return {
      status: 403,
      sandboxViolation: true,
      error: handoffDirRes.error,
    };
  }
  dirsToCreate.push(handoffDirRes.resolvedPath);

  const storyboardFileRes = resolveSafeWorkspacePath(
    loadedConfig,
    packet,
    '.studio-handoff/storyboard.json',
    { allowMissingLeaf: true, requireExistingRoot: true }
  );
  if (!storyboardFileRes.ok) {
    if (storyboardFileRes.status === 404) {
      return {
        status: 404,
        unmounted: true,
        error: storyboardFileRes.error,
        storyboard,
        workspaceStatus,
      };
    }
    return {
      status: 403,
      sandboxViolation: true,
      error: storyboardFileRes.error,
    };
  }

  if (fs.existsSync(storyboardFileRes.resolvedPath)) {
    try {
      if (fs.statSync(storyboardFileRes.resolvedPath).isDirectory()) {
        return {
          status: 403,
          sandboxViolation: true,
          error: '外部工作区路径冲突：.studio-handoff/storyboard.json 是目录而非文件',
        };
      }
    } catch {
      return {
        status: 403,
        sandboxViolation: true,
        error: '无法校验外部 storyboard.json 目标状态',
      };
    }
  }

  const trackSubPaths: string[] = [];
  for (const track of packet.workspace.tracks) {
    if (track === 'video') {
      trackSubPaths.push('video', 'video/out');
    } else if (track === 'demo') {
      trackSubPaths.push('demo');
    }
  }

  for (const rel of trackSubPaths) {
    const res = resolveSafeWorkspacePath(loadedConfig, packet, rel, {
      allowMissingLeaf: true,
      requireExistingRoot: true,
    });
    if (!res.ok) {
      if (res.status === 404) {
        return {
          status: 404,
          unmounted: true,
          error: res.error,
          storyboard,
          workspaceStatus,
        };
      }
      return {
        status: 403,
        sandboxViolation: true,
        error: res.error,
      };
    }
    dirsToCreate.push(res.resolvedPath);
  }

  for (const dir of dirsToCreate) {
    fs.mkdirSync(dir, { recursive: true });
  }

  writeJsonAtomic(storyboardFileRes.resolvedPath, storyboard);

  return {
    status: 200,
    ok: true,
    storyboard,
    workspaceStatus: probeWorkspaceStatus(kbRoot, packet),
  };
}
