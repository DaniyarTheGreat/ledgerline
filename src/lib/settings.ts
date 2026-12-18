import type { Vault } from './store/vault';

/** App settings live in the vault like everything else, so they are encrypted too. */
export interface Settings {
  autoLockMinutes: number;
  /** False until the user has proved they wrote the recovery key down. */
  recoveryConfirmed: boolean;
}

export const DEFAULT_SETTINGS: Settings = { autoLockMinutes: 5, recoveryConfirmed: false };
export const AUTO_LOCK_CHOICES = [1, 5, 15, 30];

export async function loadSettings(vault: Vault): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await vault.get<Partial<Settings>>('settings', 'app')) ?? {}) };
}

export async function saveSettings(vault: Vault, patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings(vault)), ...patch };
  await vault.put('settings', 'app', next);
  return next;
}
