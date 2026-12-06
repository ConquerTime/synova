import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { resolveSafeKbFile } from '@/lib/kb/path-guard';
import type {
  DriftState,
  RenderManifest,
  RenderManifestSceneSummary,
  StudioPacketSummary,
  StudioTrack,
  WorkspaceConfig,
  WorkspaceConfigStatus,
  WorkspaceOpenApp,
  WorkspaceRenderManifestSummary,
  WorkspaceStatus,
  WorkspaceTarget,
  WorkspaceTrackStatus,
} from './types';
import { isPlainObject } from './utils';

const execFileAsync = promisify(execFile);

export const STUDIO_LOCAL_CONFIG_REL_PATH = '.kb/studio-config.local.json';

const CONFIG_GUIDANCE =
  '未检测到可用的本机外部工作区配置 .kb/studio-config.local.json。可执行 `cp .kb/studio-config.example.json .kb/studio-config.local.json` 并填入本机 workspaceRoot（受 .gitignore 隔离，绝不入库）。未挂载时所有仓内创作、安检、分镜与复制 storyboard.json 功能均 100% 正常可用。';

const APP_BUNDLE_NAME: Record<Exclude<WorkspaceOpenApp, 'finder'>, string> = {
  cursor: 'Cursor',
  vscode: 'Visual Studio Code',
  orca: 'Orca',
};

export type WorkspaceLauncher = (args: string[]) => Promise<void>;

export const defaultWorkspaceLauncher: WorkspaceLauncher = async (args: string[]) => {
  await execFileAsync('open', args);
};

/**
 * Builds macOS `open` CLI argument array for opening an external workspace directory.
 */
export function buildWorkspaceOpenArgs(app: WorkspaceOpenApp, resolvedDir: string): string[] {
  if (app === 'finder') {
    return [resolvedDir];
  }
  return ['-a', APP_BUNDLE_NAME[app], resolvedDir];
}

/**
 * Strictly validates `workspace.subpath` from `00-brief.md`:
 * rejects empty values, null bytes, absolute prefixes, `~`, drive letters, backslashes, and `.`/`..` segments.
 */
export function isValidWorkspaceSubpath(subpath: string): boolean {
  if (!subpath || typeof subpath !== 'string') return false;
  const trimmed = subpath.trim();
  if (!trimmed) return false;
  if (trimmed.includes('\0') || trimmed.includes('\\')) return false;
  if (
    path.isAbsolute(trimmed) ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('~') ||
    /^[A-Za-z]:/.test(trimmed)
  ) {
    return false;
  }
  const parts = trimmed.split('/');
  if (parts.some((p) => !p || p === '..' || p === '.')) return false;
  return true;
}

function isSafeAbsoluteConfigRoot(rawPath: string): boolean {
  if (!rawPath || typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('\\')) return false;
  if (!path.isAbsolute(trimmed)) return false;
  const segments = trimmed.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) return false;
  return true;
}

function directoryExistsSafe(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

export interface LoadedWorkspaceConfig {
  status: WorkspaceConfigStatus;
  configPath: string;
  guidance: string;
  error?: string;
  config: WorkspaceConfig;
}

/**
 * Dynamically loads `<kbRoot>/.kb/studio-config.local.json`.
 * Never throws when missing or malformed; gracefully reports `missing` / `invalid` / `unmounted`.
 */
export function loadWorkspaceConfig(kbRoot: string): LoadedWorkspaceConfig {
  const absPath = path.join(/*turbopackIgnore: true*/ kbRoot, '.kb', 'studio-config.local.json');

  let existsLstat = false;
  try {
    fs.lstatSync(absPath);
    existsLstat = true;
  } catch {
    existsLstat = false;
  }

  if (!existsLstat) {
    return {
      status: 'missing',
      configPath: STUDIO_LOCAL_CONFIG_REL_PATH,
      guidance: CONFIG_GUIDANCE,
      config: {},
    };
  }

  const safeFile = resolveSafeKbFile(kbRoot, STUDIO_LOCAL_CONFIG_REL_PATH);
  if (!safeFile) {
    return {
      status: 'invalid',
      configPath: STUDIO_LOCAL_CONFIG_REL_PATH,
      guidance: CONFIG_GUIDANCE,
      error: '.kb/studio-config.local.json 非普通文件或越出知识库安全边界',
      config: {},
    };
  }

  let rawText = '';
  try {
    rawText = fs.readFileSync(safeFile, 'utf8');
  } catch (err) {
    return {
      status: 'invalid',
      configPath: STUDIO_LOCAL_CONFIG_REL_PATH,
      guidance: CONFIG_GUIDANCE,
      error: err instanceof Error ? err.message : String(err),
      config: {},
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawText);
  } catch (err) {
    return {
      status: 'invalid',
      configPath: STUDIO_LOCAL_CONFIG_REL_PATH,
      guidance: CONFIG_GUIDANCE,
      error: `JSON 解析失败：${err instanceof Error ? err.message : String(err)}`,
      config: {},
    };
  }

  if (!isPlainObject(parsedRaw)) {
    return {
      status: 'invalid',
      configPath: STUDIO_LOCAL_CONFIG_REL_PATH,
      guidance: CONFIG_GUIDANCE,
      error: '配置根节点必须为 JSON 对象',
      config: {},
    };
  }

  const workspaceRoot =
    typeof parsedRaw.workspaceRoot === 'string' && parsedRaw.workspaceRoot.trim()
      ? parsedRaw.workspaceRoot.trim()
      : undefined;

  const overrides: WorkspaceConfig['overrides'] = {};
  if (isPlainObject(parsedRaw.overrides)) {
    for (const [slugKey, rawMap] of Object.entries(parsedRaw.overrides)) {
      if (!isPlainObject(rawMap)) continue;
      const entry: Partial<Record<WorkspaceTarget, string>> = {};
      for (const target of ['root', 'video', 'demo'] as const) {
        const val = rawMap[target];
        if (typeof val === 'string' && val.trim()) {
          entry[target] = val.trim();
        }
      }
      if (Object.keys(entry).length > 0) {
        overrides[slugKey] = entry;
      }
    }
  }

  const hasValidWorkspaceRoot = Boolean(
    workspaceRoot && isSafeAbsoluteConfigRoot(workspaceRoot) && directoryExistsSafe(workspaceRoot)
  );
  const hasAnyOverride = Object.values(overrides).some((entry) =>
    Object.values(entry).some(
      (p) => typeof p === 'string' && isSafeAbsoluteConfigRoot(p) && directoryExistsSafe(p)
    )
  );

  if (!hasValidWorkspaceRoot && !hasAnyOverride) {
    const error = workspaceRoot
      ? !isSafeAbsoluteConfigRoot(workspaceRoot)
        ? 'workspaceRoot 必须为合法绝对路径'
        : 'workspaceRoot 指向的目录不存在，请检查磁盘挂载或修正 .kb/studio-config.local.json'
      : '未配置有效 workspaceRoot 或 overrides';
    return {
      status: 'unmounted',
      configPath: STUDIO_LOCAL_CONFIG_REL_PATH,
      guidance: CONFIG_GUIDANCE,
      error,
      config: { workspaceRoot, overrides },
    };
  }

  return {
    status: 'loaded',
    configPath: STUDIO_LOCAL_CONFIG_REL_PATH,
    guidance: CONFIG_GUIDANCE,
    config: {
      ...(workspaceRoot ? { workspaceRoot } : {}),
      ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
    },
  };
}

export type WorkspacePacketRef = Pick<StudioPacketSummary, 'slug' | 'workspace'> & {
  briefSlug?: string;
};

export interface ResolveSafeWorkspacePathOptions {
  allowMissingLeaf?: boolean;
  requireExistingRoot?: boolean;
}

export type WorkspacePathErrorCode =
  | 'unmounted'
  | 'invalid_subpath'
  | 'invalid_rel_path'
  | 'sandbox_escape'
  | 'not_found'
  | 'not_directory'
  | 'forbidden_media_dir'
  | 'forbidden_media_ext'
  | 'not_file';

export const ALLOWED_MEDIA_DIR_PREFIXES = ['video/out/'] as const;

export const ALLOWED_MEDIA_EXTENSIONS = [
  '.mp4',
  '.webm',
  '.wav',
  '.mp3',
  '.png',
  '.jpg',
] as const;

export type AllowedMediaExtension = (typeof ALLOWED_MEDIA_EXTENSIONS)[number];

export const MEDIA_MIME_TYPES: Record<AllowedMediaExtension, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

export type MediaAssetResolution =
  | {
      ok: true;
      resolvedPath: string;
      logicalPath: string;
      relPath: string;
      ext: AllowedMediaExtension;
      contentType: string;
      size: number;
      mtimeMs: number;
    }
  | {
      ok: false;
      status: 403 | 404;
      code: WorkspacePathErrorCode;
      logicalPath: string;
      error: string;
    };

export type ParsedByteRange =
  | {
      ok: true;
      start: number;
      end: number;
      length: number;
      contentRange: string;
    }
  | {
      ok: false;
      status: 416;
      reason: 'empty_resource' | 'invalid_syntax' | 'multi_range' | 'unsatisfiable';
      contentRange: string;
    };

export type WorkspacePathResolution =
  | {
      ok: true;
      resolvedPath: string;
      authorizedRoot: string;
      track: WorkspaceTarget;
      overridden: boolean;
      existed: boolean;
      logicalPath: string;
    }
  | {
      ok: false;
      status: 403 | 404;
      code: WorkspacePathErrorCode;
      track: WorkspaceTarget;
      overridden: boolean;
      logicalPath: string;
      error: string;
    };

function normalizeConfigInput(configOrLoaded: LoadedWorkspaceConfig | WorkspaceConfig): {
  status: WorkspaceConfigStatus;
  config: WorkspaceConfig;
  error?: string;
} {
  if ('status' in configOrLoaded && 'config' in configOrLoaded) {
    return {
      status: configOrLoaded.status,
      config: configOrLoaded.config,
      error: configOrLoaded.error,
    };
  }
  return {
    status: 'loaded',
    config: configOrLoaded,
  };
}

function parseSafeSubRelPath(
  subRelPath: string
): { ok: true; segments: string[] } | { ok: false; error: string } {
  if (typeof subRelPath !== 'string') {
    return { ok: false, error: '非法的工作区相对路径类型' };
  }
  if (subRelPath.includes('\0') || subRelPath.includes('\\')) {
    return { ok: false, error: '拒绝访问：工作区相对路径包含空字节或反斜杠' };
  }
  const trimmed = subRelPath.trim();
  if (!trimmed || trimmed === '.') {
    return { ok: true, segments: [] };
  }
  if (
    path.isAbsolute(trimmed) ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('~') ||
    /^[A-Za-z]:/.test(trimmed)
  ) {
    return { ok: false, error: '拒绝访问：外部工作区接口禁止传递绝对路径' };
  }
  const segments = trimmed.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return { ok: false, error: '拒绝访问：检测到非法的相对路径片段或目录穿越 (..)' };
  }
  return { ok: true, segments };
}

function isContainedInsideRealRoot(candidateRealPath: string, realAuthRoot: string): boolean {
  return (
    candidateRealPath === realAuthRoot ||
    candidateRealPath.startsWith(realAuthRoot + path.sep)
  );
}

/**
 * Symmetric external sandbox path guard:
 * - Strictly validates `packet.workspace.subpath` and `subRelPath` (no `..`, null bytes, absolute prefix, backslashes).
 * - Resolves target track precedence: `overrides[slug][track] -> overrides[slug].root -> join(workspaceRoot, subpath, track)`.
 * - Verifies authorized root exists and resolves via `fs.realpathSync`.
 * - Walks every existing path component via `lstatSync` + `realpathSync` to block symlinks (including dangling symlinks)
 *   that escape the authorized root.
 */
export function resolveSafeWorkspacePath(
  configOrLoaded: LoadedWorkspaceConfig | WorkspaceConfig,
  packet: WorkspacePacketRef,
  subRelPath: string,
  opts?: ResolveSafeWorkspacePathOptions
): WorkspacePathResolution {
  const { status: cfgStatus, config, error: cfgError } = normalizeConfigInput(configOrLoaded);

  const parsedRel = parseSafeSubRelPath(subRelPath);
  const tentativeTrack: WorkspaceTarget =
    parsedRel.ok && parsedRel.segments[0] === 'video'
      ? 'video'
      : parsedRel.ok && parsedRel.segments[0] === 'demo'
        ? 'demo'
        : 'root';

  if (!isValidWorkspaceSubpath(packet.workspace.subpath)) {
    return {
      ok: false,
      status: 403,
      code: 'invalid_subpath',
      track: tentativeTrack,
      overridden: false,
      logicalPath: packet.workspace.subpath || packet.slug,
      error: '拒绝访问：00-brief.md 中的 workspace.subpath 包含非法路径字符或目录穿越',
    };
  }

  if (!parsedRel.ok) {
    return {
      ok: false,
      status: 403,
      code: 'invalid_rel_path',
      track: tentativeTrack,
      overridden: false,
      logicalPath: packet.workspace.subpath,
      error: parsedRel.error,
    };
  }

  const segments = parsedRel.segments;
  const track = tentativeTrack;
  const subpath = packet.workspace.subpath.trim();
  const logicalPath = segments.length > 0 ? `${subpath}/${segments.join('/')}` : subpath;

  const slugOverrides =
    config.overrides?.[packet.slug] ??
    (packet.briefSlug && packet.briefSlug !== packet.slug
      ? config.overrides?.[packet.briefSlug]
      : undefined);

  let authorizedRootRaw: string | undefined;
  let candidateRawPath: string;
  let overridden = false;

  if (track !== 'root' && slugOverrides?.[track]) {
    const ov = slugOverrides[track]!;
    if (!isSafeAbsoluteConfigRoot(ov)) {
      return {
        ok: false,
        status: 403,
        code: 'sandbox_escape',
        track,
        overridden: true,
        logicalPath,
        error: `拒绝访问：overrides[${packet.slug}].${track} 配置路径非法`,
      };
    }
    authorizedRootRaw = path.resolve(ov);
    candidateRawPath = path.join(authorizedRootRaw, ...segments.slice(1));
    overridden = true;
  } else if (slugOverrides?.root) {
    const ovRoot = slugOverrides.root;
    if (!isSafeAbsoluteConfigRoot(ovRoot)) {
      return {
        ok: false,
        status: 403,
        code: 'sandbox_escape',
        track,
        overridden: true,
        logicalPath,
        error: `拒绝访问：overrides[${packet.slug}].root 配置路径非法`,
      };
    }
    authorizedRootRaw = path.resolve(ovRoot);
    candidateRawPath = path.join(authorizedRootRaw, ...segments);
    overridden = true;
  } else {
    if (cfgStatus === 'missing') {
      return {
        ok: false,
        status: 404,
        code: 'unmounted',
        track,
        overridden: false,
        logicalPath,
        error: '本机未挂载外部工作区（缺少 .kb/studio-config.local.json）',
      };
    }
    if (cfgStatus === 'invalid') {
      return {
        ok: false,
        status: 404,
        code: 'unmounted',
        track,
        overridden: false,
        logicalPath,
        error: `本机未挂载外部工作区（${cfgError ?? '.kb/studio-config.local.json 无效'}）`,
      };
    }
    if (!config.workspaceRoot || !isSafeAbsoluteConfigRoot(config.workspaceRoot)) {
      return {
        ok: false,
        status: 404,
        code: 'unmounted',
        track,
        overridden: false,
        logicalPath,
        error: `本机未挂载外部工作区（${cfgError ?? '缺少有效 workspaceRoot'}）`,
      };
    }
    authorizedRootRaw = path.resolve(config.workspaceRoot);
    candidateRawPath = path.join(authorizedRootRaw, subpath, ...segments);
  }

  const requireExistingRoot = opts?.requireExistingRoot ?? true;
  let realAuthRoot: string;
  try {
    realAuthRoot = fs.realpathSync(authorizedRootRaw);
    const rootStat = fs.statSync(realAuthRoot);
    if (!rootStat.isDirectory()) {
      return {
        ok: false,
        status: 404,
        code: 'unmounted',
        track,
        overridden,
        logicalPath,
        error: '外部工作区授权根目录不是有效文件夹',
      };
    }
  } catch {
    if (!requireExistingRoot) {
      realAuthRoot = authorizedRootRaw;
    } else {
      return {
        ok: false,
        status: 404,
        code: 'unmounted',
        track,
        overridden,
        logicalPath,
        error: overridden
          ? `未找到 overrides[${packet.slug}].${track} 指定的外部目录`
          : '本机未挂载外部工作区（workspaceRoot 目录不存在）',
      };
    }
  }

  const relFromAuth = path.relative(authorizedRootRaw, candidateRawPath);
  if (relFromAuth.startsWith('..') || path.isAbsolute(relFromAuth)) {
    return {
      ok: false,
      status: 403,
      code: 'sandbox_escape',
      track,
      overridden,
      logicalPath,
      error: '拒绝访问：目标路径越出外部工作区授权根目录',
    };
  }

  const relSegments = relFromAuth === '' ? [] : relFromAuth.split(path.sep).filter(Boolean);

  let stepPath = authorizedRootRaw;
  let deepestExistingRaw = authorizedRootRaw;
  let remainingSegments: string[] = [];

  for (let i = 0; i < relSegments.length; i++) {
    stepPath = path.join(stepPath, relSegments[i]);
    let lstat: fs.Stats;
    try {
      lstat = fs.lstatSync(stepPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        if (!opts?.allowMissingLeaf) {
          return {
            ok: false,
            status: 404,
            code: 'not_found',
            track,
            overridden,
            logicalPath,
            error: `外部工作区目标尚未初始化：${logicalPath}`,
          };
        }
        remainingSegments = relSegments.slice(i);
        break;
      }
      return {
        ok: false,
        status: 403,
        code: 'sandbox_escape',
        track,
        overridden,
        logicalPath,
        error: '拒绝访问：无法校验外部工作区路径权限',
      };
    }

    if (lstat.isSymbolicLink()) {
      let realStep: string;
      try {
        realStep = fs.realpathSync(stepPath);
      } catch {
        return {
          ok: false,
          status: 403,
          code: 'sandbox_escape',
          track,
          overridden,
          logicalPath,
          error: '拒绝访问：检测到悬空外部软链接',
        };
      }
      if (!isContainedInsideRealRoot(realStep, realAuthRoot)) {
        return {
          ok: false,
          status: 403,
          code: 'sandbox_escape',
          track,
          overridden,
          logicalPath,
          error: '拒绝访问：软链接逃逸外部工作区授权根目录',
        };
      }
    }

    if (i < relSegments.length - 1) {
      try {
        if (!fs.statSync(stepPath).isDirectory()) {
          return {
            ok: false,
            status: 403,
            code: 'not_directory',
            track,
            overridden,
            logicalPath,
            error: '外部工作区路径冲突：中间节点不是目录',
          };
        }
      } catch {
        return {
          ok: false,
          status: 403,
          code: 'sandbox_escape',
          track,
          overridden,
          logicalPath,
          error: '拒绝访问：无法校验外部工作区中间目录',
        };
      }
    }

    deepestExistingRaw = stepPath;
  }

  let realDeepest: string;
  try {
    realDeepest = fs.realpathSync(deepestExistingRaw);
  } catch {
    return {
      ok: false,
      status: 403,
      code: 'sandbox_escape',
      track,
      overridden,
      logicalPath,
      error: '拒绝访问：无法解析外部工作区真实路径',
    };
  }

  if (!isContainedInsideRealRoot(realDeepest, realAuthRoot)) {
    return {
      ok: false,
      status: 403,
      code: 'sandbox_escape',
      track,
      overridden,
      logicalPath,
      error: '拒绝访问：目标路径越出外部工作区授权根目录',
    };
  }

  const finalResolved =
    remainingSegments.length > 0
      ? path.resolve(realDeepest, ...remainingSegments)
      : realDeepest;

  if (!isContainedInsideRealRoot(finalResolved, realAuthRoot)) {
    return {
      ok: false,
      status: 403,
      code: 'sandbox_escape',
      track,
      overridden,
      logicalPath,
      error: '拒绝访问：目标路径越出外部工作区授权根目录',
    };
  }

  return {
    ok: true,
    resolvedPath: finalResolved,
    authorizedRoot: realAuthRoot,
    track,
    overridden,
    existed: remainingSegments.length === 0,
    logicalPath,
  };
}

/**
 * Resolves a media asset path strictly inside whitelisted external output directories
 * (`video/out/`) and allowed media extensions (`.mp4`, `.webm`, `.wav`, `.mp3`, `.png`, `.jpg`),
 * while enforcing external workspace dual-sandbox `realpath` containment.
 */
export function resolveSafeMediaAssetWithConfig(
  configOrLoaded: LoadedWorkspaceConfig | WorkspaceConfig,
  packet: WorkspacePacketRef & { workspacePathValid?: boolean },
  assetRelPath: string
): MediaAssetResolution {
  const subpath = packet.workspace?.subpath?.trim() || packet.slug;
  if (packet.workspacePathValid === false || !isValidWorkspaceSubpath(packet.workspace.subpath)) {
    return {
      ok: false,
      status: 403,
      code: 'invalid_subpath',
      logicalPath: subpath,
      error: '拒绝访问：00-brief.md 中的 workspace.subpath 包含非法路径或目录穿越',
    };
  }

  if (typeof assetRelPath !== 'string' || !assetRelPath.trim()) {
    return {
      ok: false,
      status: 403,
      code: 'invalid_rel_path',
      logicalPath: subpath,
      error: '拒绝访问：缺少合法的媒体相对路径',
    };
  }

  // Block URL-encoded traversal tricks even if passed un-decoded directly to the helper
  if (/%(2e|2f|5c)/i.test(assetRelPath)) {
    return {
      ok: false,
      status: 403,
      code: 'invalid_rel_path',
      logicalPath: subpath,
      error: '拒绝访问：检测到编码形式的路径穿越字符',
    };
  }

  const parsedRel = parseSafeSubRelPath(assetRelPath);
  if (!parsedRel.ok || parsedRel.segments.length === 0) {
    return {
      ok: false,
      status: 403,
      code: 'invalid_rel_path',
      logicalPath: subpath,
      error: parsedRel.ok
        ? '拒绝访问：媒体相对路径不能为空'
        : parsedRel.error,
    };
  }

  const normalizedRelPath = parsedRel.segments.join('/');
  const logicalPath = `${subpath}/${normalizedRelPath}`;

  const matchedPrefix = ALLOWED_MEDIA_DIR_PREFIXES.find(
    (prefix) => normalizedRelPath.startsWith(prefix) && normalizedRelPath.length > prefix.length
  );
  if (!matchedPrefix) {
    return {
      ok: false,
      status: 403,
      code: 'forbidden_media_dir',
      logicalPath,
      error: '拒绝访问：受控审片接口仅允许读取白名单输出目录（video/out/）下的文件',
    };
  }

  const ext = path.posix.extname(normalizedRelPath).toLowerCase() as AllowedMediaExtension;
  if (!ALLOWED_MEDIA_EXTENSIONS.includes(ext)) {
    return {
      ok: false,
      status: 403,
      code: 'forbidden_media_ext',
      logicalPath,
      error: '拒绝访问：非白名单媒体扩展名（仅允许 .mp4 / .webm / .wav / .mp3 / .png / .jpg）',
    };
  }

  const fileRes = resolveSafeWorkspacePath(configOrLoaded, packet, normalizedRelPath, {
    allowMissingLeaf: false,
    requireExistingRoot: true,
  });
  if (!fileRes.ok) {
    return {
      ok: false,
      status: fileRes.status,
      code: fileRes.code,
      logicalPath: fileRes.logicalPath,
      error: fileRes.error,
    };
  }

  // Also ensure symlinks inside video/out/ cannot escape out of video/out/ into video/src/ or .studio-handoff/
  const prefixDirRel = matchedPrefix.slice(0, -1);
  const prefixDirRes = resolveSafeWorkspacePath(configOrLoaded, packet, prefixDirRel, {
    allowMissingLeaf: false,
    requireExistingRoot: true,
  });
  if (!prefixDirRes.ok) {
    return {
      ok: false,
      status: prefixDirRes.status,
      code: prefixDirRes.code,
      logicalPath: fileRes.logicalPath,
      error: prefixDirRes.error,
    };
  }

  if (!isContainedInsideRealRoot(fileRes.resolvedPath, prefixDirRes.resolvedPath)) {
    return {
      ok: false,
      status: 403,
      code: 'sandbox_escape',
      logicalPath: fileRes.logicalPath,
      error: '拒绝访问：软链接逃逸出白名单媒体输出目录（video/out/）',
    };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(fileRes.resolvedPath);
  } catch {
    return {
      ok: false,
      status: 404,
      code: 'not_found',
      logicalPath: fileRes.logicalPath,
      error: `未找到媒体文件：${fileRes.logicalPath}`,
    };
  }

  if (!stat.isFile()) {
    return {
      ok: false,
      status: 403,
      code: 'not_file',
      logicalPath: fileRes.logicalPath,
      error: '拒绝访问：目标媒体路径不是普通文件',
    };
  }

  return {
    ok: true,
    resolvedPath: fileRes.resolvedPath,
    logicalPath: fileRes.logicalPath,
    relPath: normalizedRelPath,
    ext,
    contentType: MEDIA_MIME_TYPES[ext],
    size: stat.size,
    mtimeMs: stat.mtimeMs,
  };
}

export function resolveSafeMediaAsset(
  kbRoot: string,
  packet: WorkspacePacketRef & { workspacePathValid?: boolean },
  assetRelPath: string
): MediaAssetResolution {
  const loadedConfig = loadWorkspaceConfig(kbRoot);
  return resolveSafeMediaAssetWithConfig(loadedConfig, packet, assetRelPath);
}

/**
 * Parses a single HTTP `Range` request header (`bytes=start-end`, `bytes=start-`, `bytes=-suffixLength`).
 * Rejects multi-range, malformed syntax, and unsatisfiable ranges with HTTP 416 metadata.
 */
export function parseByteRangeHeader(rangeHeader: string, totalSize: number): ParsedByteRange {
  const safeTotal = Number.isFinite(totalSize) && totalSize >= 0 ? Math.floor(totalSize) : 0;
  const unsatisfiableRange = `bytes */${safeTotal}`;

  if (safeTotal <= 0) {
    return {
      ok: false,
      status: 416,
      reason: 'empty_resource',
      contentRange: unsatisfiableRange,
    };
  }

  const trimmed = rangeHeader.trim();
  const unitMatch = /^bytes=(.+)$/i.exec(trimmed);
  if (!unitMatch) {
    return {
      ok: false,
      status: 416,
      reason: 'invalid_syntax',
      contentRange: unsatisfiableRange,
    };
  }

  const spec = unitMatch[1].trim();
  if (spec.includes(',')) {
    return {
      ok: false,
      status: 416,
      reason: 'multi_range',
      contentRange: unsatisfiableRange,
    };
  }

  const rangeMatch = /^(\d*)-(\d*)$/.exec(spec);
  if (!rangeMatch) {
    return {
      ok: false,
      status: 416,
      reason: 'invalid_syntax',
      contentRange: unsatisfiableRange,
    };
  }

  const [, rawStart, rawEnd] = rangeMatch;
  if (!rawStart && !rawEnd) {
    return {
      ok: false,
      status: 416,
      reason: 'invalid_syntax',
      contentRange: unsatisfiableRange,
    };
  }

  let start: number;
  let end: number;

  if (!rawStart) {
    const suffixLength = Number.parseInt(rawEnd, 10);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return {
        ok: false,
        status: 416,
        reason: 'unsatisfiable',
        contentRange: unsatisfiableRange,
      };
    }
    start = Math.max(0, safeTotal - suffixLength);
    end = safeTotal - 1;
  } else {
    start = Number.parseInt(rawStart, 10);
    if (!Number.isSafeInteger(start) || start < 0 || start >= safeTotal) {
      return {
        ok: false,
        status: 416,
        reason: 'unsatisfiable',
        contentRange: unsatisfiableRange,
      };
    }
    if (!rawEnd) {
      end = safeTotal - 1;
    } else {
      const parsedEnd = Number.parseInt(rawEnd, 10);
      if (!Number.isSafeInteger(parsedEnd) || parsedEnd < start) {
        return {
          ok: false,
          status: 416,
          reason: 'unsatisfiable',
          contentRange: unsatisfiableRange,
        };
      }
      end = Math.min(parsedEnd, safeTotal - 1);
    }
  }

  return {
    ok: true,
    start,
    end,
    length: end - start + 1,
    contentRange: `bytes ${start}-${end}/${safeTotal}`,
  };
}

function probeTrackStatus(
  loadedConfig: LoadedWorkspaceConfig,
  packet: StudioPacketSummary,
  track: WorkspaceTarget
): WorkspaceTrackStatus {
  const subRel = track === 'root' ? '' : track;
  const res = resolveSafeWorkspacePath(loadedConfig, packet, subRel, {
    allowMissingLeaf: false,
    requireExistingRoot: true,
  });

  if (res.ok) {
    const isDir = directoryExistsSafe(res.resolvedPath);
    return {
      track,
      overridden: res.overridden,
      logicalPath: res.logicalPath,
      exists: isDir,
      ...(!isDir ? { sandboxError: '目标路径存在但不是目录' } : {}),
    };
  }

  return {
    track,
    overridden: res.overridden,
    logicalPath: res.logicalPath,
    exists: false,
    ...(res.status === 403 ? { sandboxError: res.error } : {}),
  };
}

function sanitizeManifestMediaRelPath(
  loadedConfig: LoadedWorkspaceConfig,
  packet: StudioPacketSummary,
  rawPath: unknown
): string | null {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return null;
  const resolved = resolveSafeMediaAssetWithConfig(loadedConfig, packet, rawPath.trim());
  return resolved.ok ? resolved.relPath : null;
}

function readOptionalRenderManifest(
  loadedConfig: LoadedWorkspaceConfig,
  packet: StudioPacketSummary
): {
  exists: boolean;
  consumedSourceHash: string | null;
  previewVideoAvailable: boolean;
  previewVideoRelPath: string | null;
  summary?: WorkspaceRenderManifestSummary;
} {
  const manifestRes = resolveSafeWorkspacePath(
    loadedConfig,
    packet,
    '.studio-handoff/render-manifest.json',
    { allowMissingLeaf: false, requireExistingRoot: true }
  );

  if (!manifestRes.ok) {
    return {
      exists: false,
      consumedSourceHash: null,
      previewVideoAvailable: false,
      previewVideoRelPath: null,
    };
  }

  try {
    if (!fs.statSync(manifestRes.resolvedPath).isFile()) {
      return {
        exists: false,
        consumedSourceHash: null,
        previewVideoAvailable: false,
        previewVideoRelPath: null,
      };
    }

    const parsed = JSON.parse(fs.readFileSync(manifestRes.resolvedPath, 'utf8')) as unknown;
    if (!isPlainObject(parsed)) {
      return {
        exists: false,
        consumedSourceHash: null,
        previewVideoAvailable: false,
        previewVideoRelPath: null,
      };
    }

    const manifest = parsed as RenderManifest;
    const consumedSourceHash =
      typeof manifest.consumedSourceHash === 'string' && manifest.consumedSourceHash.trim()
        ? manifest.consumedSourceHash.trim()
        : null;
    const generatedAt =
      typeof manifest.generatedAt === 'string' && manifest.generatedAt.trim()
        ? manifest.generatedAt.trim()
        : undefined;

    const rawPreviewVideo =
      (typeof manifest.previewVideoRelPath === 'string' && manifest.previewVideoRelPath.trim()) ||
      (typeof manifest.previewVideo === 'string' && manifest.previewVideo.trim()) ||
      null;
    const previewVideoRelPath = sanitizeManifestMediaRelPath(
      loadedConfig,
      packet,
      rawPreviewVideo
    );
    const previewVideoAvailable = previewVideoRelPath !== null;

    const rawPreviewAudio =
      (typeof manifest.previewAudioRelPath === 'string' && manifest.previewAudioRelPath.trim()) ||
      (typeof manifest.previewAudio === 'string' && manifest.previewAudio.trim()) ||
      null;
    const previewAudioRelPath = sanitizeManifestMediaRelPath(
      loadedConfig,
      packet,
      rawPreviewAudio
    );

    const scenes: Record<string, RenderManifestSceneSummary> = {};
    const addSceneEntry = (idRaw: unknown, rawItem: unknown) => {
      if (typeof idRaw !== 'string' || !idRaw.trim() || !isPlainObject(rawItem)) return;
      const id = idRaw.trim();
      const entry: RenderManifestSceneSummary = {};
      if (
        typeof rawItem.actualSec === 'number' &&
        Number.isFinite(rawItem.actualSec) &&
        rawItem.actualSec >= 0
      ) {
        entry.actualSec = rawItem.actualSec;
      }
      if ('audioPath' in rawItem) {
        entry.audioPath = sanitizeManifestMediaRelPath(loadedConfig, packet, rawItem.audioPath);
      }
      if ('thumbnailPath' in rawItem) {
        entry.thumbnailPath = sanitizeManifestMediaRelPath(
          loadedConfig,
          packet,
          rawItem.thumbnailPath
        );
      }
      scenes[id] = entry;
    };

    if (Array.isArray(manifest.scenes)) {
      for (const item of manifest.scenes) {
        if (isPlainObject(item)) {
          addSceneEntry(item.id, item);
        }
      }
    } else if (isPlainObject(manifest.scenes)) {
      for (const [sceneId, item] of Object.entries(manifest.scenes as Record<string, unknown>)) {
        addSceneEntry(sceneId, item);
      }
    }

    const summary: WorkspaceRenderManifestSummary = {
      ...(generatedAt ? { generatedAt } : {}),
      ...(consumedSourceHash ? { consumedSourceHash } : {}),
      previewAudioRelPath,
      scenes,
    };

    return {
      exists: true,
      consumedSourceHash,
      previewVideoAvailable,
      previewVideoRelPath,
      summary,
    };
  } catch {
    return {
      exists: false,
      consumedSourceHash: null,
      previewVideoAvailable: false,
      previewVideoRelPath: null,
    };
  }
}

/**
 * On-demand probe using lightweight `fs.statSync` + reading `.studio-handoff/storyboard.json`
 * (and optional `render-manifest.json`). Never sets up recursive watchers on external directories.
 */
export function probeWorkspaceStatusWithConfig(
  loadedConfig: LoadedWorkspaceConfig,
  packet: StudioPacketSummary
): WorkspaceStatus {
  const scriptSourceHash = packet.storyboard?.scriptSourceHash ?? '';

  const rootTrack = probeTrackStatus(loadedConfig, packet, 'root');
  const videoTrack = probeTrackStatus(loadedConfig, packet, 'video');
  const demoTrack = probeTrackStatus(loadedConfig, packet, 'demo');
  const tracks: Record<WorkspaceTarget, WorkspaceTrackStatus> = {
    root: rootTrack,
    video: videoTrack,
    demo: demoTrack,
  };

  const availableOpenTargets = (['root', 'video', 'demo'] as const).filter(
    (t) => tracks[t].exists && !tracks[t].sandboxError
  );

  const handoffFileRes = resolveSafeWorkspacePath(
    loadedConfig,
    packet,
    '.studio-handoff/storyboard.json',
    { allowMissingLeaf: false, requireExistingRoot: true }
  );

  let sandboxSafe =
    packet.workspacePathValid &&
    !rootTrack.sandboxError &&
    !videoTrack.sandboxError &&
    !demoTrack.sandboxError;
  let sandboxError =
    rootTrack.sandboxError || videoTrack.sandboxError || demoTrack.sandboxError;

  let mounted = false;
  let initialized = false;
  let driftState: DriftState = 'unmounted';
  let exportedSourceHash: string | null = null;
  let exportedGeneratedAt: string | null = null;
  let consumedSourceHash: string | null = null;
  let previewVideoAvailable = false;
  let previewVideoRelPath: string | null = null;
  let renderManifest: WorkspaceRenderManifestSummary | undefined;

  if (!packet.workspacePathValid) {
    sandboxSafe = false;
    sandboxError = '00-brief.md 中的 workspace.subpath 非法，已阻止外部工作区解析';
    driftState = 'unmounted';
  } else if (!handoffFileRes.ok) {
    if (handoffFileRes.status === 403) {
      sandboxSafe = false;
      sandboxError = handoffFileRes.error;
      driftState = 'unmounted';
    } else if (handoffFileRes.code === 'not_found') {
      mounted = true;
      initialized = false;
      driftState = 'uninitialized';
    } else {
      mounted = false;
      initialized = false;
      driftState = 'unmounted';
    }
  } else {
    mounted = true;
    try {
      const stat = fs.statSync(handoffFileRes.resolvedPath);
      if (stat.isFile()) {
        const parsed = JSON.parse(
          fs.readFileSync(handoffFileRes.resolvedPath, 'utf8')
        ) as { sourceHash?: unknown; generatedAt?: unknown };
        initialized = true;
        exportedSourceHash =
          typeof parsed.sourceHash === 'string' ? parsed.sourceHash : null;
        exportedGeneratedAt =
          typeof parsed.generatedAt === 'string' ? parsed.generatedAt : null;
      }
    } catch {
      initialized = false;
    }

    const manifestProbe = readOptionalRenderManifest(loadedConfig, packet);
    consumedSourceHash = manifestProbe.consumedSourceHash;
    previewVideoAvailable = manifestProbe.previewVideoAvailable;
    previewVideoRelPath = manifestProbe.previewVideoRelPath;
    renderManifest = manifestProbe.summary;

    if (!initialized) {
      driftState = 'uninitialized';
    } else if (!exportedSourceHash || exportedSourceHash !== scriptSourceHash) {
      driftState = 'script-drifted';
    } else if (manifestProbe.exists) {
      driftState =
        consumedSourceHash && consumedSourceHash === exportedSourceHash
          ? 'up-to-date'
          : 'render-stale';
    } else {
      driftState = 'synced';
    }
  }

  return {
    configStatus: loadedConfig.status,
    configPath: loadedConfig.configPath,
    configGuidance: loadedConfig.guidance,
    ...(loadedConfig.error ? { configError: loadedConfig.error } : {}),
    mounted,
    initialized,
    driftState,
    sandboxSafe,
    ...(sandboxError ? { sandboxError } : {}),
    scriptSourceHash,
    exportedSourceHash,
    exportedGeneratedAt,
    consumedSourceHash,
    previewVideoAvailable,
    previewVideoRelPath,
    ...(renderManifest ? { renderManifest } : {}),
    tracks,
    availableOpenTargets,
  };
}

export function probeWorkspaceStatus(
  kbRoot: string,
  packet: StudioPacketSummary
): WorkspaceStatus {
  const loadedConfig = loadWorkspaceConfig(kbRoot);
  return probeWorkspaceStatusWithConfig(loadedConfig, packet);
}
