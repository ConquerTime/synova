import fs from 'node:fs';
import path from 'node:path';
import { walkFiles } from './paths.js';

export function ensureSafeParent(root, relDir) {
  const segments = relDir ? relDir.split('/').filter(Boolean) : [];
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch {
      stat = null;
    }
    if (stat) {
      if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
    } else {
      fs.mkdirSync(current);
    }
  }
  return true;
}

/**
 * Copies files only when the destination is missing or empty.
 * Existing non-empty files and symlinks are never overwritten.
 */
export function copyFilesSafely({ sources, targetRoot, prefix = '' }) {
  const summary = { copied: 0, skippedExisting: 0, skippedSymlink: 0, blocked: [] };

  for (const source of sources) {
    const filePrefix = source.prefix ?? prefix;
    const sourceRel = filePrefix ? `${filePrefix}/${source.rel}` : source.rel;
    const rel = source.targetRel ?? sourceRel;
    const segments = rel.split('/');
    const relDir = segments.slice(0, -1).join('/');
    const dest = path.join(targetRoot, ...segments);

    if (source.isSymlink) {
      summary.skippedSymlink += 1;
      continue;
    }
    if (!ensureSafeParent(targetRoot, relDir)) {
      summary.blocked.push(rel);
      continue;
    }

    let destStat = null;
    try {
      destStat = fs.lstatSync(dest);
    } catch {
      destStat = null;
    }

    if (destStat) {
      if (destStat.isSymbolicLink()) {
        summary.skippedSymlink += 1;
        continue;
      }
      if (!destStat.isFile() || destStat.size > 0) {
        summary.skippedExisting += 1;
        continue;
      }
    }

    fs.copyFileSync(source.abs, dest);
    summary.copied += 1;
  }

  return summary;
}

export function templateSources(templateDir) {
  return walkFiles(templateDir).map((file) => {
    if (file.rel === 'gitignore.template') {
      return { ...file, targetRel: '.gitignore' };
    }
    return file;
  });
}

export function skillSources(manifest) {
  const sources = [];
  for (const skill of manifest.skills) {
    for (const file of skill.files) {
      if (file.isSymlink) continue;
      sources.push({
        rel: file.rel,
        abs: file.abs,
        isSymlink: false,
        prefix: `.agents/skills/${skill.name}`,
      });
    }
  }
  return sources;
}
