import fs from 'node:fs';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';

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
    const targetPath = path.join(kbRoot, ...source.rel.split('/'));
    const content = readSourceText(source.sourcePath);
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
    entries,
    additions: entries.filter((entry) => entry.status === 'add').length,
    updates: entries.filter((entry) => entry.status === 'update').length,
    blocked: entries.filter((entry) => entry.status === 'blocked').length,
    unchanged: entries.filter((entry) => entry.status === 'same').length,
  };
}

function writeFileAtomic(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.synova-tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, targetPath);
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // best effort cleanup
    }
  }
}

export function applySync(plan) {
  const written = [];
  for (const entry of plan.entries) {
    if (entry.status !== 'add' && entry.status !== 'update') continue;
    writeFileAtomic(entry.targetPath, entry.content);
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