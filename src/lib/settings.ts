import type { Vault } from './store/vault';

/** App settings live in the vault like everything else, so they are encrypted too. */
export interface Settings {
  autoLockMinutes: number;
  /** Lock as soon as the app is hidden: the phone screen locks, or you switch to another app. */
  lockOnBackground: boolean;
  /** False until the user has proved they wrote the recovery key down. */
  recoveryConfirmed: boolean;
  /** Google OAuth client ID used to read alert emails. Not a secret. */
  googleClientId: string;
  /** The Gmail address last signed in, used to skip the account chooser. */
  gmailAddress: string;
  /** Which emails to read. A Gmail search, normally a label. */
  gmailQuery: string;
  /** Optional AI categorization. Off by default; needs the user's own API key. */
  aiEnabled: boolean;
  aiApiKey: string;
}

export const DEFAULT_SETTINGS: Settings = {
  autoLockMinutes: 5,
  lockOnBackground: true,
  recoveryConfirmed: false,
  googleClientId: import.meta.env?.VITE_GOOGLE_CLIENT_ID ?? '',
  gmailAddress: '',
  gmailQuery: 'label:txn-alerts',
  aiEnabled: false,
  aiApiKey: '',
};
export const AUTO_LOCK_CHOICES = [1, 5, 15, 30];

export async function loadSettings(vault: Vault): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await vault.get<Partial<Settings>>('settings', 'app')) ?? {}) };
}

export async function saveSettings(vault: Vault, patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings(vault)), ...patch };
  await vault.put('settings', 'app', next);
  return next;
}
