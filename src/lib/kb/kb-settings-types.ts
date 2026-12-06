export type KbRootSource = 'env' | 'config' | 'default';

export type KbSettingsErrorCode =
  | 'not_found'
  | 'not_dir'
  | 'no_permission'
  | 'not_kb'
  | 'busy'
  | 'env_locked';

export interface KbLayerStatus {
  sources: boolean;
  wiki: boolean;
  self: boolean;
  spaces: boolean;
}

export interface KbSettingsPayload {
  configured: boolean;
  kbRoot: string;
  source: KbRootSource;
  valid: boolean;
  layers: KbLayerStatus;
  lockReason?: string;
  kbHash: string;
}

export interface KbSettingsError {
  error: KbSettingsErrorCode;
  message: string;
}

export interface KbSettingsSuccess {
  settings: KbSettingsPayload;
}

export type KbSettingsResponse = KbSettingsSuccess | KbSettingsError;

export interface KbSettingsRequest {
  path: string;
  mode: 'use' | 'create';
  name?: string;
  gitInit?: boolean;
}

export function isKbSettingsError(
  value: KbSettingsResponse
): value is KbSettingsError {
  return 'error' in value;
}

/** Stable 32-bit FNV-1a hash used only for client-side storage namespacing. */
export function hashKbRoot(kbRoot: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < kbRoot.length; i += 1) {
    hash ^= kbRoot.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function readingRouteStorageKey(kbRoot: string | null | undefined): string {
  return kbRoot ? `second-brain-reading-route-v1:${hashKbRoot(kbRoot)}` : 'second-brain-reading-route-v1';
}
