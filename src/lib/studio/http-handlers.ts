import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ProviderConfigSchema } from '@/lib/interview/ai-stream';
import { getKbRoot } from '@/lib/kb/index-manager';
import { buildWorkspaceOpenCommand } from '@/lib/kb/platform-open';
import {
  createStudioL3AuditSseResponse,
  type StudioAiTextStreamer,
} from './ai-audit';
import {
  getStudioCorpusManager,
  isValidWorkspaceSubpath,
  type StudioCorpusManager,
} from './corpus';
import { buildStoryboardHandoff, syncWorkspaceHandoff } from './handoff-exporter';
import {
  isValidStudioSlug,
  packStudioContext,
  StudioPackError,
} from './redaction-engine';
import { isValidHttpUrl } from './types';
import type { StudioStore } from './store';
import {
  defaultWorkspaceLauncher,
  loadWorkspaceConfig,
  parseByteRangeHeader,
  probeWorkspaceStatus,
  resolveSafeMediaAsset,
  resolveSafeWorkspacePath,
  type WorkspaceLauncher,
} from './workspace-bridge';

export interface StudioCorpusHandlerDeps {
  getCorpusManager?: () => StudioCorpusManager;
  getStore?: () => StudioStore;
  aiStreamer?: StudioAiTextStreamer;
}

export interface StudioStateHandlerDeps {
  getCorpusManager?: () => StudioCorpusManager;
  getStore?: () => StudioStore;
}

const RecordRehearsalSchema = z.object({
  action: z.literal('record_rehearsal'),
  slug: z.string().trim().min(1),
  durationSec: z.number().finite().nonnegative(),
  targetTotalSec: z.number().finite().nonnegative(),
  stumbleSceneIds: z.array(z.string().min(1)),
  stumbleNotes: z
    .union([
      z.record(z.string().min(1), z.string().max(1000)),
      z.string().max(2000),
    ])
    .optional(),
  perSceneActualSec: z.record(z.string().min(1), z.number().finite().nonnegative()).optional(),
});

const AckAssetDriftSchema = z.object({
  action: z.literal('ack_asset_drift'),
  slug: z.string().trim().min(1),
  assetHashes: z.record(z.string().min(1), z.string().trim().min(1)),
});

const PublishChannelKeySchema = z
  .string()
  .trim()
  .min(1, '缺少发布渠道标识')
  .max(64, '发布渠道标识过长')
  .regex(/^[a-zA-Z0-9_-]+$/, '发布渠道标识仅允许字母、数字、下划线或连字符');

const PublishChannelUrlSchema = z
  .string()
  .trim()
  .max(2048, '外链 URL 过长')
  .refine(
    (val) => val === '' || isValidHttpUrl(val),
    '外部渠道 URL 必须以 http:// 或 https:// 开头且为合法公开链接，禁止写入本地文件路径'
  );

const UpdatePublishChannelSchema = z.object({
  action: z.literal('update_publish_channel'),
  slug: z.string().trim().min(1),
  channel: PublishChannelKeySchema,
  status: z.enum(['planned', 'drafting', 'ready', 'published', 'skipped']),
  url: PublishChannelUrlSchema.optional(),
  publishedAt: z.string().trim().max(64).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const FlywheelKindSchema = z.enum(['question', 'challenge', 'empirical-finding']);

const SafeTargetDocIdSchema = z
  .string()
  .trim()
  .max(300, '目标文档 ID 过长')
  .refine(
    (s) => s === '' || (!s.startsWith('/') && !s.includes('..') && !s.includes('\\') && !s.includes('\0')),
    '目标文档 ID 不能包含绝对路径、反斜杠或 ..'
  );

const AddFlywheelItemSchema = z.object({
  action: z.literal('add_flywheel_item'),
  slug: z.string().trim().min(1),
  question: z.string().trim().min(1, '回流问题或结论不能为空').max(2000),
  kind: FlywheelKindSchema.optional(),
  targetDocId: SafeTargetDocIdSchema.optional(),
  notes: z.string().trim().max(2000).optional(),
});

const UpdateFlywheelItemSchema = z.object({
  action: z.literal('update_flywheel_item'),
  slug: z.string().trim().min(1),
  id: z.string().trim().min(1, '缺少回流条目 ID'),
  status: z.enum(['open', 'resolved']).optional(),
  question: z.string().trim().min(1, '回流问题或结论不能为空').max(2000).optional(),
  kind: FlywheelKindSchema.optional(),
  targetDocId: SafeTargetDocIdSchema.optional(),
  notes: z.string().trim().max(2000).optional(),
});

const DeleteFlywheelItemSchema = z.object({
  action: z.literal('delete_flywheel_item'),
  slug: z.string().trim().min(1),
  id: z.string().trim().min(1, '缺少回流条目 ID'),
});

const StudioStateMutationSchema = z.discriminatedUnion('action', [
  RecordRehearsalSchema,
  AckAssetDriftSchema,
  UpdatePublishChannelSchema,
  AddFlywheelItemSchema,
  UpdateFlywheelItemSchema,
  DeleteFlywheelItemSchema,
]);

const StudioSlugSchema = z
  .string()
  .trim()
  .min(1, '缺少制作包 slug')
  .refine(
    (s) => isValidWorkspaceSubpath(s) && !s.includes('/') && !s.includes('\\'),
    '非法的制作包 slug'
  );

const StudioAuditBodySchema = z.object({
  slug: StudioSlugSchema,
  mode: z.enum(['l1_l2', 'l3']).optional().default('l1_l2'),
  providerConfig: ProviderConfigSchema,
});

export function createStudioCorpusGetHandler(deps?: StudioCorpusHandlerDeps) {
  return async function GET() {
    try {
      const manager = (deps?.getCorpusManager ?? getStudioCorpusManager)();
      return NextResponse.json(manager.getPayload(), {
        headers: { 'Cache-Control': 'no-store' },
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '加载 Studio 语料失败' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  };
}

export function createStudioStatePostHandler(deps?: StudioStateHandlerDeps) {
  return async function POST(req: Request) {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: '无效的 JSON 请求体' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const parsed = StudioStateMutationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Studio 状态参数校验失败',
          issues: parsed.error.issues,
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    try {
      const manager = (deps?.getCorpusManager ?? getStudioCorpusManager)();
      const store = deps?.getStore ? deps.getStore() : manager.store;
      const currentPayload = manager.getPayload();
      const existingPacket = currentPayload.packets.find((p) => p.slug === parsed.data.slug);
      if (!existingPacket) {
        return NextResponse.json(
          { error: `未找到制作包: ${parsed.data.slug}` },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (parsed.data.action === 'record_rehearsal') {
        store.recordRehearsal({
          slug: parsed.data.slug,
          durationSec: parsed.data.durationSec,
          targetTotalSec: parsed.data.targetTotalSec,
          stumbleSceneIds: parsed.data.stumbleSceneIds,
          stumbleNotes: parsed.data.stumbleNotes,
          perSceneActualSec: parsed.data.perSceneActualSec,
        });
      } else if (parsed.data.action === 'ack_asset_drift') {
        store.ackAssetDrift(parsed.data.slug, parsed.data.assetHashes);
      } else if (parsed.data.action === 'update_publish_channel') {
        store.updatePublishChannel({
          slug: parsed.data.slug,
          channel: parsed.data.channel,
          status: parsed.data.status,
          url: parsed.data.url,
          publishedAt: parsed.data.publishedAt,
          notes: parsed.data.notes,
        });
      } else if (parsed.data.action === 'add_flywheel_item') {
        store.addFlywheelItem({
          slug: parsed.data.slug,
          question: parsed.data.question,
          kind: parsed.data.kind,
          targetDocId: parsed.data.targetDocId,
          notes: parsed.data.notes,
        });
      } else if (parsed.data.action === 'update_flywheel_item') {
        const updatedState = store.updateFlywheelItem({
          slug: parsed.data.slug,
          id: parsed.data.id,
          status: parsed.data.status,
          question: parsed.data.question,
          kind: parsed.data.kind,
          targetDocId: parsed.data.targetDocId,
          notes: parsed.data.notes,
        });
        if (!updatedState) {
          return NextResponse.json(
            { error: `未找到回流条目: ${parsed.data.id}` },
            { status: 404, headers: { 'Cache-Control': 'no-store' } }
          );
        }
      } else if (parsed.data.action === 'delete_flywheel_item') {
        const deletedState = store.deleteFlywheelItem({
          slug: parsed.data.slug,
          id: parsed.data.id,
        });
        if (!deletedState) {
          return NextResponse.json(
            { error: `未找到回流条目: ${parsed.data.id}` },
            { status: 404, headers: { 'Cache-Control': 'no-store' } }
          );
        }
      }

      manager.invalidateCache();
      const nextPayload = manager.getPayload();
      const updatedPacket =
        nextPayload.packets.find((p) => p.slug === parsed.data.slug) ?? existingPacket;

      return NextResponse.json(
        {
          state: nextPayload.state,
          packet: updatedPacket,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '更新 Studio 状态失败' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  };
}

export function createStudioAuditPostHandler(deps?: StudioCorpusHandlerDeps) {
  return async function POST(req: Request) {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: '无效的 JSON 请求体' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const parsed = StudioAuditBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || '非法的安检请求参数',
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    try {
      const manager = (deps?.getCorpusManager ?? getStudioCorpusManager)();
      if (parsed.data.mode === 'l3') {
        const payload = manager.getPayload();
        const packet = payload.packets.find((p) => p.slug === parsed.data.slug);
        if (!packet) {
          return NextResponse.json(
            { error: `未找到制作包：${parsed.data.slug}` },
            { status: 404, headers: { 'Cache-Control': 'no-store' } }
          );
        }
        const store = deps?.getStore ? deps.getStore() : manager.store;
        const kbDocsMap = new Map(payload.kbDocs.map((d) => [d.id, d]));
        return createStudioL3AuditSseResponse({
          manager,
          store,
          packet,
          kbDocsMap,
          providerConfig: parsed.data.providerConfig,
          aiStreamer: deps?.aiStreamer,
        });
      }

      const result = manager.auditPacket(parsed.data.slug);
      if (!result) {
        return NextResponse.json(
          { error: `未找到制作包：${parsed.data.slug}` },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '执行脱敏与口径安检失败' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  };
}

const StudioHandoffBodySchema = z.object({
  slug: StudioSlugSchema,
  action: z.enum(['init_and_sync', 'refresh']).optional().default('init_and_sync'),
});

export function createStudioHandoffPostHandler(deps?: StudioCorpusHandlerDeps) {
  return async function POST(req: Request) {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: '无效的 JSON 请求体' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const parsed = StudioHandoffBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || '非法的交接导出参数' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    try {
      const manager = (deps?.getCorpusManager ?? getStudioCorpusManager)();
      const payload = manager.getPayload();
      const packet = payload.packets.find((p) => p.slug === parsed.data.slug);
      if (!packet) {
        return NextResponse.json(
          { error: `未找到制作包：${parsed.data.slug}` },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (parsed.data.action === 'refresh') {
        if (!packet.workspacePathValid || !isValidWorkspaceSubpath(packet.workspace.subpath)) {
          return NextResponse.json(
            { error: '拒绝访问：00-brief.md 中的 workspace.subpath 非法' },
            { status: 403, headers: { 'Cache-Control': 'no-store' } }
          );
        }
        const workspaceStatus = probeWorkspaceStatus(manager.kbRoot, packet);
        packet.workspaceStatus = workspaceStatus;
        if (!workspaceStatus.sandboxSafe) {
          return NextResponse.json(
            {
              error: workspaceStatus.sandboxError || '外部工作区路径沙箱校验失败',
              workspaceStatus,
            },
            { status: 403, headers: { 'Cache-Control': 'no-store' } }
          );
        }
        return NextResponse.json(
          {
            ok: true,
            action: 'refresh',
            storyboard: buildStoryboardHandoff(packet),
            workspaceStatus,
          },
          { status: 200, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const result = syncWorkspaceHandoff(manager.kbRoot, packet);

      if (result.status === 409) {
        return NextResponse.json(
          {
            blocked: true,
            error: result.error,
            gate: result.gate,
          },
          { status: 409, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (result.status === 403) {
        return NextResponse.json(
          { error: result.error },
          { status: 403, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (result.status === 404) {
        packet.workspaceStatus = result.workspaceStatus;
        return NextResponse.json(
          {
            unmounted: true,
            error: result.error,
            storyboard: result.storyboard,
            workspaceStatus: result.workspaceStatus,
          },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      packet.workspaceStatus = result.workspaceStatus;
      return NextResponse.json(
        {
          ok: true,
          action: 'init_and_sync',
          storyboard: result.storyboard,
          workspaceStatus: result.workspaceStatus,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '执行外部工作区交接导出失败' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  };
}

export interface StudioOpenWorkspaceHandlerDeps extends StudioCorpusHandlerDeps {
  launchApp?: WorkspaceLauncher;
  platform?: NodeJS.Platform;
}

const StudioOpenWorkspaceBodySchema = z
  .object({
    slug: StudioSlugSchema,
    target: z.enum(['root', 'video', 'demo']),
    app: z.enum(['finder', 'cursor', 'vscode', 'orca']),
  })
  .strict();

export function createStudioOpenWorkspacePostHandler(deps?: StudioOpenWorkspaceHandlerDeps) {
  return async function POST(req: Request) {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: '无效的 JSON 请求体' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const parsed = StudioOpenWorkspaceBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || '非法的工作区唤起参数（仅允许 slug、target、app）' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    try {
      const manager = (deps?.getCorpusManager ?? getStudioCorpusManager)();
      const payload = manager.getPayload();
      const packet = payload.packets.find((p) => p.slug === parsed.data.slug);
      if (!packet) {
        return NextResponse.json(
          { error: `未找到制作包：${parsed.data.slug}` },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const loadedConfig = loadWorkspaceConfig(manager.kbRoot);
      const subRelPath = parsed.data.target === 'root' ? '' : parsed.data.target;
      const resolution = resolveSafeWorkspacePath(loadedConfig, packet, subRelPath, {
        allowMissingLeaf: false,
        requireExistingRoot: true,
      });

      if (!resolution.ok) {
        return NextResponse.json(
          { error: resolution.error },
          { status: resolution.status, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      let isDir = false;
      try {
        isDir = fs.statSync(resolution.resolvedPath).isDirectory();
      } catch {
        isDir = false;
      }
      if (!isDir) {
        return NextResponse.json(
          { error: '目标工作区路径不是有效文件夹' },
          { status: 403, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const launcher = deps?.launchApp ?? defaultWorkspaceLauncher;
      const launch = buildWorkspaceOpenCommand(
        deps?.platform ?? process.platform,
        parsed.data.app,
        resolution.resolvedPath
      );
      await launcher(launch);

      return NextResponse.json(
        {
          ok: true,
          target: parsed.data.target,
          app: parsed.data.app,
          resolvedLogicalPath: resolution.logicalPath,
          overridden: resolution.overridden,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '唤起外部工作区失败' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  };
}

export interface StudioPackHandlerDeps {
  kbRoot?: string;
  getCorpusManager?: () => StudioCorpusManager;
}

const StudioPackBodySchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1, '缺少制作包 slug')
    .refine((s) => isValidStudioSlug(s), {
      message:
        '非法的制作包 slug（仅允许小写字母、数字和连字符 -，且不能包含路径分隔符或 ..）',
    }),
  title: z.string().trim().max(200).optional(),
  docIds: z
    .array(z.string().trim().min(1, '文档 ID 不能为空'))
    .min(1, '请至少选择 1 篇知识库文档'),
  redactionProfile: z.enum(['strict', 'generalized', 'public']).default('strict'),
  tracks: z.array(z.enum(['video', 'demo'])).optional(),
  createPacket: z.boolean().optional().default(false),
  stripForbidden: z.boolean().optional().default(false),
  allowAbstractOnly: z.boolean().optional().default(true),
});

export function createStudioPackPostHandler(deps?: StudioPackHandlerDeps) {
  return async function POST(req: Request) {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: '无效的 JSON 请求体' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const parsed = StudioPackBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || '非法的 Gate 0 组包参数',
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let manager: StudioCorpusManager | undefined;
    let kbRoot: string;
    try {
      if (deps?.getCorpusManager) {
        manager = deps.getCorpusManager();
        kbRoot = deps.kbRoot ?? manager.kbRoot;
      } else if (deps?.kbRoot) {
        kbRoot = deps.kbRoot;
      } else {
        manager = getStudioCorpusManager();
        kbRoot = manager.kbRoot ?? getKbRoot();
      }

      const result = packStudioContext({
        kbRoot,
        slug: parsed.data.slug,
        title: parsed.data.title,
        docIds: parsed.data.docIds,
        redactionProfile: parsed.data.redactionProfile,
        tracks: parsed.data.tracks,
        createPacket: parsed.data.createPacket,
        stripForbidden: parsed.data.stripForbidden,
        allowAbstractOnly: parsed.data.allowAbstractOnly,
      });

      if (result.blocked) {
        const names = result.blockedDocs.map((d) => d.relPath).join('、');
        return NextResponse.json(
          {
            error: `所选素材包含禁止对外发布的受保护文档（${names}），Gate 0 已阻断导出`,
            ...result,
          },
          { status: 409, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (parsed.data.createPacket && result.createdRelPath) {
        manager?.invalidateCache();
      }

      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    } catch (err) {
      if (err instanceof StudioPackError) {
        return NextResponse.json(
          { error: err.message, code: err.code },
          { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '执行 Gate 0 预脱敏组包失败' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  };
}

function createSafeFileReadableStream(
  filePath: string,
  options?: { start?: number; end?: number }
): ReadableStream<Uint8Array> {
  const nodeStream = fs.createReadStream(filePath, options);
  let settled = false;

  const destroyStream = () => {
    if (!nodeStream.destroyed) {
      nodeStream.destroy();
    }
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on('data', (chunk) => {
        if (settled) return;
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
        if (controller.desiredSize !== null && controller.desiredSize <= 0) {
          nodeStream.pause();
        }
      });
      nodeStream.on('end', () => {
        if (settled) return;
        settled = true;
        controller.close();
        destroyStream();
      });
      nodeStream.on('error', (err) => {
        if (settled) return;
        settled = true;
        controller.error(err);
        destroyStream();
      });
    },
    pull() {
      if (!settled && nodeStream.isPaused()) {
        nodeStream.resume();
      }
    },
    cancel() {
      settled = true;
      destroyStream();
    },
  });
}

function isSafeMediaParamSegment(seg: string): boolean {
  if (!seg || typeof seg !== 'string') return false;
  if (seg === '.' || seg === '..') return false;
  if (seg.includes('/') || seg.includes('\\') || seg.includes('\0')) return false;
  if (/%(2e|2f|5c)/i.test(seg)) return false;
  return true;
}

export function createStudioMediaGetHandler(deps?: StudioCorpusHandlerDeps) {
  return async function GET(
    req: Request,
    context: { params: Promise<{ slug: string; assetPath: string[] }> }
  ) {
    try {
      const resolvedParams = await context.params;
      const rawSlug = typeof resolvedParams?.slug === 'string' ? resolvedParams.slug.trim() : '';
      const rawSegments = resolvedParams?.assetPath;

      if (
        !rawSlug ||
        !isValidWorkspaceSubpath(rawSlug) ||
        rawSlug.includes('/') ||
        rawSlug.includes('\\') ||
        /%(2e|2f|5c)/i.test(rawSlug)
      ) {
        return NextResponse.json(
          { error: '拒绝访问：非法的制作包 slug' },
          { status: 403, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (
        !Array.isArray(rawSegments) ||
        rawSegments.length === 0 ||
        rawSegments.some((seg) => !isSafeMediaParamSegment(seg))
      ) {
        return NextResponse.json(
          { error: '拒绝访问：非法的媒体资源路径参数' },
          { status: 403, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const manager = (deps?.getCorpusManager ?? getStudioCorpusManager)();
      const payload = manager.getPayload();
      const packet = payload.packets.find((p) => p.slug === rawSlug);
      if (!packet) {
        return NextResponse.json(
          { error: `未找到制作包：${rawSlug}` },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const assetRelPath = rawSegments.join('/');
      const resolved = resolveSafeMediaAsset(manager.kbRoot, packet, assetRelPath);
      if (!resolved.ok) {
        return NextResponse.json(
          { error: resolved.error },
          { status: resolved.status, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const rangeHeader = req.headers.get('range');
      if (rangeHeader !== null) {
        const parsedRange = parseByteRangeHeader(rangeHeader, resolved.size);
        if (!parsedRange.ok) {
          return new Response(null, {
            status: 416,
            headers: {
              'Accept-Ranges': 'bytes',
              'Content-Range': parsedRange.contentRange,
              'Cache-Control': 'no-store',
            },
          });
        }

        const stream = createSafeFileReadableStream(resolved.resolvedPath, {
          start: parsedRange.start,
          end: parsedRange.end,
        });
        return new Response(stream, {
          status: 206,
          headers: {
            'Content-Type': resolved.contentType,
            'Content-Length': String(parsedRange.length),
            'Content-Range': parsedRange.contentRange,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
          },
        });
      }

      const stream = createSafeFileReadableStream(resolved.resolvedPath);
      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': resolved.contentType,
          'Content-Length': String(resolved.size),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '流式读取媒体资产失败' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  };
}

const STUDIO_SESSION_ARCHIVE_PREFIX = '.kb/studio-sessions/';
const STUDIO_SESSION_ARCHIVE_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/;

function resolveStudioSessionArchivePath(
  kbRoot: string,
  rawRelPath: string
): { ok: true; absPath: string; relPath: string } | { ok: false; status: number; error: string } {
  const relPath = rawRelPath.trim();
  if (!relPath) {
    return { ok: false, status: 400, error: '缺少归档会话路径' };
  }
  if (relPath.includes('\\') || relPath.includes('\0') || relPath.includes('..')) {
    return { ok: false, status: 403, error: '拒绝访问：非法的归档会话路径' };
  }
  if (!relPath.startsWith(STUDIO_SESSION_ARCHIVE_PREFIX)) {
    return {
      ok: false,
      status: 403,
      error: '拒绝访问：仅允许读取 .kb/studio-sessions/ 下的归档会话',
    };
  }
  const fileName = relPath.slice(STUDIO_SESSION_ARCHIVE_PREFIX.length);
  if (!STUDIO_SESSION_ARCHIVE_FILE_RE.test(fileName)) {
    return { ok: false, status: 403, error: '拒绝访问：非法的归档会话文件名' };
  }
  const sessionsDir = path.resolve(kbRoot, '.kb', 'studio-sessions');
  const absPath = path.resolve(sessionsDir, fileName);
  if (path.dirname(absPath) !== sessionsDir) {
    return { ok: false, status: 403, error: '拒绝访问：路径越出归档会话目录' };
  }
  return { ok: true, absPath, relPath };
}

export function createStudioSessionGetHandler(deps?: StudioCorpusHandlerDeps) {
  return async function GET(req: Request) {
    try {
      const url = new URL(req.url);
      const manager = (deps?.getCorpusManager ?? getStudioCorpusManager)();
      const resolved = resolveStudioSessionArchivePath(
        manager.kbRoot,
        url.searchParams.get('relPath') ?? ''
      );
      if (!resolved.ok) {
        return NextResponse.json(
          { error: resolved.error },
          { status: resolved.status, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      let archiveStat: fs.Stats;
      try {
        archiveStat = fs.lstatSync(resolved.absPath);
      } catch {
        return NextResponse.json(
          { error: '归档会话文件不存在或已被清理' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      if (!archiveStat.isFile()) {
        return NextResponse.json(
          { error: '拒绝访问：归档会话必须为普通 JSON 文件' },
          { status: 403, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(
          fs.readFileSync(/*turbopackIgnore: true*/ resolved.absPath, 'utf8')
        );
      } catch {
        return NextResponse.json(
          { error: '归档会话文件不是合法 JSON' },
          { status: 422, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof (parsed as { rawMarkdown?: unknown }).rawMarkdown !== 'string'
      ) {
        return NextResponse.json(
          { error: '归档会话缺少 rawMarkdown 报告内容' },
          { status: 422, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const archive = parsed as {
        rawMarkdown: string;
        id?: unknown;
        slug?: unknown;
        timestamp?: unknown;
      };
      return NextResponse.json(
        {
          relPath: resolved.relPath,
          rawMarkdown: archive.rawMarkdown,
          id: typeof archive.id === 'string' ? archive.id : null,
          slug: typeof archive.slug === 'string' ? archive.slug : null,
          timestamp: typeof archive.timestamp === 'string' ? archive.timestamp : null,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '读取归档会话失败' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  };
}
