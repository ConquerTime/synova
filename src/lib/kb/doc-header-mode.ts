export type DocHeaderMode = 'plan' | 'route' | 'standalone' | 'none';

/**
 * 阅读页顶栏互斥优先级：`plan` > `route` > `standalone` > `none`。
 *
 * 计划与路线各自携带上下文导航，孤点栏只是轻量快学入口；三栏绝不叠放，
 * 由这一纯函数统一裁决，`DocReaderView` 只负责按结果渲染。
 */
export function resolveDocHeaderMode(input: {
  hasActivePlan?: boolean | null;
  hasActiveRoute?: boolean | null;
  isStandaloneEligible?: boolean | null;
}): DocHeaderMode {
  if (input?.hasActivePlan) return 'plan';
  if (input?.hasActiveRoute) return 'route';
  if (input?.isStandaloneEligible) return 'standalone';
  return 'none';
}