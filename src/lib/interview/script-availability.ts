export function getScriptAvailability(
  projectSlug: string,
  scriptIds: readonly string[]
): { has60: boolean; has2min: boolean } {
  const ids = new Set(scriptIds);
  return {
    has60: ids.has(`${projectSlug}-60s`),
    has2min: ids.has(`${projectSlug}-2min`),
  };
}
