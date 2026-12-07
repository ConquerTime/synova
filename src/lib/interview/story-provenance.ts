import type { ProvenanceTier } from './types';

/** STAR 故事 `**Provenance:**` 标记到 A/B/C/D 的展示文案。纯常量，可安全用于客户端。 */
export const STORY_PROVENANCE_META: Record<
  ProvenanceTier,
  { label: string; rule: string }
> = {
  A: {
    label: '已核实',
    rule: '带 source: 相对路径或 user-stated 日期标记，可直接口述。',
  },
  B: {
    label: '语境支持',
    rule: '由 self/profile.md 或 self/projects/*.md 的语境支持，口述时保留限定。',
  },
  C: {
    label: '待核实',
    rule: '未标注或标为 derived-unverified，口述前必须人工核对。',
  },
  D: {
    label: '不可确认',
    rule: '标为 user-cannot-confirm，禁止在口述中编造或断言数字。',
  },
};

/**
 * 把故事块的 `**Provenance:**` 原文映射到 ProvenanceTier：
 * - `user-cannot-confirm` → D（硬覆盖）
 * - `supported-by-ground-truth` → B
 * - `source: ...` / `user-stated YYYY-MM-DD` → A
 * - 缺失或 `derived-unverified` → C
 */
export function classifyStoryProvenance(raw: string | undefined): ProvenanceTier {
  const text = (raw ?? '').trim();
  if (!text) return 'C';
  if (/user-cannot-confirm/i.test(text)) return 'D';
  if (/supported-by-ground-truth/i.test(text)) return 'B';
  if (/derived-unverified/i.test(text)) return 'C';
  if (/source\s*[:：]\s*\S+/i.test(text)) return 'A';
  if (/user-stated\s+\d{4}-\d{2}-\d{2}/i.test(text)) return 'A';
  return 'C';
}