/**
 * Shared Orca handoff vocabulary and pure UI decisions.
 *
 * This module must stay free of Node built-ins so client components can import
 * it. Command detection and process execution live in `orca-bridge.ts`.
 */

/** An Orca bot as exposed to the capture dialog and revision-queue drawer. */
export interface OrcaBot {
  name: string;
  id?: string;
  specialty?: string;
}

/** Browser-only memory of the last selected bot; never written to `.kb/`. */
export const ORCA_HANDOFF_BOT_STORAGE_KEY = 'synova.orcaHandoffBot';

/** Subjects stay short and single-line so they never smuggle the body in. */
export const ORCA_HANDOFF_TITLE_MAX = 72;

export type OrcaHandoffKind = 'revision' | 'study';

/** Keep the stored selection only while that exact bot is still reachable. */
export function resolveSelectedOrcaBot(
  stored: string | null,
  bots: Pick<OrcaBot, 'name'>[]
): string | null {
  if (!stored) return null;
  return bots.some((bot) => bot.name === stored) ? stored : null;
}

/** Whether the send controls may be pressed right now. */
export function canSendToOrca(input: {
  available: boolean;
  selected: string | null;
  count: number;
  busy?: boolean;
  /** When provided, the selection must still be in this current list. */
  bots?: Pick<OrcaBot, 'name'>[];
}): boolean {
  if (!input.available || !input.selected || input.count <= 0 || input.busy === true) {
    return false;
  }
  if (
    input.bots &&
    !input.bots.some((bot) => bot.name === input.selected)
  ) {
    return false;
  }
  return true;
}

/**
 * Server-side subject for one handoff batch: a single document by relative
 * path, otherwise the item count. `revision` and `study` share the scope.
 */
export function buildOrcaHandoffTitle(
  kind: OrcaHandoffKind,
  relPaths: string[]
): string {
  const prefix = kind === 'study' ? 'Synova 伴学' : 'Synova 备注';
  const paths = relPaths.map((relPath) => relPath.trim()).filter(Boolean);
  const scope = paths.length === 1 ? paths[0] : `${paths.length} 篇`;
  const singleLine = `${prefix} · ${scope}`
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (singleLine.length <= ORCA_HANDOFF_TITLE_MAX) return singleLine;
  return `${singleLine.slice(0, ORCA_HANDOFF_TITLE_MAX - 1)}…`;
}