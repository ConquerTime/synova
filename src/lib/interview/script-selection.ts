import type { OralScript } from './types';

/**
 * 默认打开首个项目的两分钟稿；没有两分钟稿时退回 60 秒稿，
 * 再退回该项目的第一条脚本。避免默认落在专题深挖稿上。
 */
export function pickDefaultScriptId(scripts: OralScript[]): string {
  if (scripts.length === 0) return '';
  const firstProjectSlug = scripts[0].projectSlug;
  const projectScripts = scripts.filter((s) => s.projectSlug === firstProjectSlug);
  return (
    projectScripts.find((s) => s.variant === '2min') ??
    projectScripts.find((s) => s.variant === '60s') ??
    projectScripts[0] ??
    scripts[0]
  ).id;
}
