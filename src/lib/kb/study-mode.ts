import { docHref } from './ui-meta';
import type { KbDocDetail, StudyMode } from './types';

/**
 * 阅读模式的唯一真相源。
 *
 * 工具栏的可见性、工作台切换文档后的回退、/doc 深链的解析与回写
 * 都消费这里的能力判断和 URL 词汇表，避免同一规则在多个 shell 中漂移。
 */

const STUDY_MODES: readonly StudyMode[] = ['read', 'outline', 'mermaid', 'oral'];

export type StudyModeDoc = Pick<KbDocDetail, 'mermaidBlocks' | 'oralSegments'>;

function isStudyMode(value: unknown): value is StudyMode {
  return (
    typeof value === 'string' &&
    (STUDY_MODES as readonly string[]).includes(value)
  );
}

/** 解析 `?mode=`；缺失或非法值回退到原文阅读。 */
export function parseStudyMode(raw: string | null | undefined): StudyMode {
  return isStudyMode(raw) ? raw : 'read';
}

/** 原文与大纲盲讲始终可用；图表/口述模式依赖对应内容存在。 */
export function supportsStudyMode(doc: StudyModeDoc, mode: StudyMode): boolean {
  switch (mode) {
    case 'mermaid':
      return doc.mermaidBlocks.length > 0;
    case 'oral':
      return doc.oralSegments.length > 0;
    case 'read':
    case 'outline':
      return true;
  }
}

/** 当前文档不支持所选模式时回退到原文阅读。 */
export function normalizeStudyMode(
  doc: StudyModeDoc,
  mode: StudyMode
): StudyMode {
  return supportsStudyMode(doc, mode) ? mode : 'read';
}

/** 生成带模式的 /doc 链接；原文模式保持干净 URL。 */
export function buildStudyHref(docId: string, mode: StudyMode): string {
  const href = docHref(docId);
  return mode === 'read' ? href : `${href}?mode=${mode}`;
}