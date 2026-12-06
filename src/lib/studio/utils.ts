/**
 * Checks whether an unknown value is a non-null, non-array plain object record.
 */
export function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

/**
 * Extracts the first top-level `# H1` heading outside fenced code blocks, stripping `**` emphasis.
 */
export function extractH1Title(markdown: string): string | null {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) {
      const m = line.match(/^#\s+(.+)$/);
      if (m) return m[1].replace(/\*\*/g, '').trim();
    }
  }
  return null;
}

/**
 * Formats non-negative seconds as compact `Xs` or `XmYYs` duration labels.
 */
export function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m${String(rem).padStart(2, '0')}s`;
}
