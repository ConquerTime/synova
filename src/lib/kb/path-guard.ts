import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolves a user-supplied relative path inside kbRoot and enforces strict boundary containment:
 * - rejects empty paths, null bytes, and absolute paths outside kbRoot
 * - rejects path traversal (../)
 * - resolves symlinks via fs.realpathSync so symlinks escaping kbRoot are blocked
 */
export function resolveSafeKbFile(kbRoot: string, relPath: string): string | null {
  if (!relPath || typeof relPath !== 'string' || relPath.includes('\0')) {
    return null;
  }

  const trimmed = relPath.trim();
  if (!trimmed || path.isAbsolute(trimmed)) {
    return null;
  }

  let realRoot: string;
  try {
    realRoot = fs.realpathSync(path.resolve(kbRoot));
  } catch {
    return null;
  }

  const candidate = path.resolve(realRoot, trimmed);
  if (candidate !== realRoot && !candidate.startsWith(realRoot + path.sep)) {
    return null;
  }

  if (!fs.existsSync(candidate)) {
    return null;
  }

  let realCandidate: string;
  try {
    realCandidate = fs.realpathSync(candidate);
  } catch {
    return null;
  }

  if (realCandidate !== realRoot && !realCandidate.startsWith(realRoot + path.sep)) {
    return null;
  }

  const stat = fs.statSync(realCandidate);
  if (!stat.isFile()) {
    return null;
  }

  return realCandidate;
}
