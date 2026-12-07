import fs from 'node:fs';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { CliError } from './errors.js';

export function collectSyncSources({ templateDir, manifest }) {
  const sources = [
    { rel: 'AGENTS.md', sourcePath: path.join(templateDir, 'AGENTS.md') },
  ];
  for (const skill of manifest.skills) {
    for (const file of skill.files) {
      if (file.isSymlink) continue;
      sources.push({
        rel: `.agents/skills/${skill.name}/${file.rel}`,
        sourcePath: file.abs,
      });
    }
  }
  return sources;
}

function readSourceText(sourcePath) {
  return fs.readFileSync(sourcePath, 'utf8');
}

function isInside(realPath, realRoot) {
  return realPath === realRoot || realPath.startsWith(realRoot + path.sep);
}

/**
 * Resolves a managed relative path under the real KB root, rejecting symlinked
 * or non-directory parent segments and any parent that resolves outside the KB.
 * With `createDirs`, missing parents are created and re-validated.
 */
function resolveSafeTarget(kbRoot, rel, { createDirs = false } = {}) {
  let realRoot;
  try {
    realRoot = fs.realpathSync(kbRoot);
  } catch {
    return { ok: false, reason: '知识库根目录不存在或不可读' };
  }

  const segments = rel.split('/').filter(Boolean);
  if (
    segments.length === 0 ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    return { ok: false, reason: '非法目标路径' };
  }

  let current = realRoot;
  for (const segment of segments.slice(0, -1)) {
    const next = path.join(current, segment);
    let stat = null;
    try {
      stat = fs.lstatSync(next);
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        return { ok: false, reason: `无法检查父目录：${err.message}` };
      }
    }

    if (!stat) {
      if (!createDirs) {
        return {
          ok: true,
          targetPath: path.join(realRoot, ...segments),
          realRoot,
        };
      }
      try {
        fs.mkdirSync(next);
      } catch (err) {
        return { ok: false, reason: `无法创建父目录：${err.message}` };
      }
      stat = fs.lstatSync(next);
    }

    if (stat.isSymbolicLink()) {
      return { ok: false, reason: '父目录是符号链接，拒绝写入' };
    }
    if (!stat.isDirectory()) {
      return { ok: false, reason: '父路径不是目录，拒绝写入' };
    }

    let real;
    try {
      real = fs.realpathSync(next);
    } catch (err) {
      return { ok: false, reason: `无法解析父目录：${err.message}` };
    }
    if (!isInside(real, realRoot)) {
      return { ok: false, reason: '父目录越出知识库根目录' };
    }
    current = real;
  }

  return {
    ok: true,
    targetPath: path.join(current, segments[segments.length - 1]),
    realRoot,
  };
}

function inspectTarget(targetPath) {
  try {
    const stat = fs.lstatSync(targetPath);
    if (stat.isSymbolicLink()) return { kind: 'symlink' };
    if (!stat.isFile()) return { kind: 'other' };
    return { kind: 'file' };
  } catch (err) {
    if (err?.code === 'ENOENT') return { kind: 'missing' };
    return { kind: 'unreadable', error: err };
  }
}

export function planSync({ kbRoot, templateDir, manifest }) {
  const entries = [];
  for (const source of collectSyncSources({ templateDir, manifest })) {
    const content = readSourceText(source.sourcePath);
    const safe = resolveSafeTarget(kbRoot, source.rel, { createDirs: false });
    if (!safe.ok) {
      entries.push({
        rel: source.rel,
        status: 'blocked',
        sourcePath: source.sourcePath,
        targetPath: null,
        reason: safe.reason,
      });
      continue;
    }

    const targetPath = safe.targetPath;
    const target = inspectTarget(targetPath);

    if (target.kind === 'missing') {
      entries.push({
        rel: source.rel,
        status: 'add',
        sourcePath: source.sourcePath,
        targetPath,
        content,
      });
      continue;
    }
    if (target.kind !== 'file') {
      entries.push({
        rel: source.rel,
        status: 'blocked',
        sourcePath: source.sourcePath,
        targetPath,
        reason:
          target.kind === 'symlink'
            ? '目标是符号链接，拒绝写入'
            : target.kind === 'other'
              ? '目标不是普通文件，拒绝写入'
              : `无法读取目标：${target.error?.message ?? '未知错误'}`,
      });
      continue;
    }

    const current = fs.readFileSync(targetPath, 'utf8');
    if (current === content) {
      entries.push({
        rel: source.rel,
        status: 'same',
        sourcePath: source.sourcePath,
        targetPath,
      });
      continue;
    }
    entries.push({
      rel: source.rel,
      status: 'update',
      sourcePath: source.sourcePath,
      targetPath,
      content,
      diff: createTwoFilesPatch(source.rel, source.rel, current, content, '', '', {
        context: 3,
      }),
    });
  }

  return {
    kbRoot,
    entries,
    additions: entries.filter((entry) => entry.status === 'add').length,
    updates: entries.filter((entry) => entry.status === 'update').length,
    blocked: entries.filter((entry) => entry.status === 'blocked').length,
    unchanged: entries.filter((entry) => entry.status === 'same').length,
  };
}

const DEFAULT_FILE_MODE = 0o644;

function resolveTargetMode(targetPath) {
  try {
    const stat = fs.lstatSync(targetPath);
    if (stat.isFile()) return stat.mode & 0o777;
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }
  return DEFAULT_FILE_MODE;
}

function writeFileAtomic(targetPath, content, realRoot) {
  const parent = path.dirname(targetPath);
  const tmp = path.join(parent, `.synova-tmp-${process.pid}-${Date.now()}`);
  const mode = resolveTargetMode(targetPath);
  try {
    const fd = fs.openSync(tmp, 'wx', mode);
    try {
      fs.writeFileSync(fd, content, 'utf8');
      // The open mode is masked by umask; set the resolved mode explicitly so
      // an overwritten file keeps its permissions (or a new file gets 0644).
      if (process.platform !== 'win32') fs.fchmodSync(fd, mode);
    } finally {
      fs.closeSync(fd);
    }
    // Re-validate the parent right before rename to narrow the TOCTOU window.
    const realParent = fs.realpathSync(parent);
    if (!isInside(realParent, realRoot)) {
      throw new CliError('拒绝写入：目标父目录在同步过程中越出知识库根目录');
    }
    fs.renameSync(tmp, targetPath);
    const realTarget = fs.realpathSync(targetPath);
    if (!isInside(realTarget, realRoot)) {
      throw new CliError('拒绝写入：目标文件在同步过程中越出知识库根目录');
    }
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // best effort cleanup
    }
  }
}

export function applySync(plan) {
  const pending = plan.entries.filter(
    (entry) => entry.status === 'add' || entry.status === 'update'
  );

  // Validate/create every parent before writing any file, so a blocked path
  // cannot leave a half-applied sync behind.
  const targets = [];
  for (const entry of pending) {
    const safe = resolveSafeTarget(plan.kbRoot, entry.rel, { createDirs: true });
    if (!safe.ok) {
      throw new CliError(`拒绝写入 ${entry.rel}：${safe.reason}`);
    }
    const stat = inspectTarget(safe.targetPath);
    if (stat.kind === 'symlink' || stat.kind === 'other' || stat.kind === 'unreadable') {
      throw new CliError(`拒绝写入 ${entry.rel}：目标不是可写的普通文件`);
    }
    targets.push({ entry, targetPath: safe.targetPath, realRoot: safe.realRoot });
  }

  const written = [];
  for (const { entry, targetPath, realRoot } of targets) {
    writeFileAtomic(targetPath, entry.content, realRoot);
    written.push(entry.rel);
  }
  return written;
}

export function formatSyncPlan(plan) {
  const lines = [];
  for (const entry of plan.entries) {
    if (entry.status === 'add') {
      lines.push(`  + ${entry.rel}`);
    } else if (entry.status === 'update') {
      lines.push(`  ~ ${entry.rel}`);
    } else if (entry.status === 'blocked') {
      lines.push(`  ! ${entry.rel}（${entry.reason}）`);
    }
  }
  for (const entry of plan.entries) {
    if (entry.status === 'update' && entry.diff) {
      lines.push('');
      lines.push(entry.diff.trimEnd());
    }
  }
  return lines.join('\n');
}
