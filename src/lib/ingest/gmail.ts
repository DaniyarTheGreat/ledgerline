/**
 * Gmail access. The browser talks to Google directly with a short-lived, read-only token
 * that is kept in memory only: it is never written to storage.
 */
import type { RawEmail } from './types';

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const MAX_PART_CHARS = 800_000;

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}
interface TokenClient {
  requestAccessToken(): void;
}
interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    prompt: string;
    login_hint?: string;
    callback: (r: TokenResponse) => void;
    error_callback: (e: { type?: string; message?: string }) => void;
  }): TokenClient;
}
declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

let gisLoading: Promise<GoogleOAuth2> | null = null;

function loadGis(): Promise<GoogleOAuth2> {
  if (!gisLoading) {
    gisLoading = new Promise<GoogleOAuth2>((resolve, reject) => {
      const ready = () => {
        const o = window.google?.accounts?.oauth2;
        if (o) resolve(o);
        else reject(new Error('Google sign-in did not load.'));
      };
      if (window.google?.accounts?.oauth2) return ready();
      const el = document.createElement('script');
      el.src = GIS_SRC;
      el.async = true;
      el.onload = ready;
      el.onerror = () => reject(new Error('Could not reach Google sign-in. Check your connection.'));
      document.head.appendChild(el);
    }).catch((e) => {
      gisLoading = null;
      throw e;
    });
  }
  return gisLoading;
}

let token: { value: string; expiresAt: number } | null = null;

export function hasToken(): boolean {
  return !!token && token.expiresAt - Date.now() > 60_000;
}
export function forgetToken(): void {
  token = null;
}

export type TokenMode = 'silent' | 'tap' | 'consent';

let signingIn = 0;
/**
 * True while a Google sign-in window may be open. On a phone that window covers the app,
 * which looks the same to the page as being sent to the background.
 */
export function isSigningIn(): boolean {
  return signingIn > 0;
}

/**
 * Gets a token. 'silent' never shows a prompt and fails quietly when the browser blocks it;
 * 'tap' must be called from a button press; 'consent' is the first-time sign-in.
 */
export async function requestToken(clientId: string, mode: TokenMode, loginHint?: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (hasToken()) return { ok: true };
  signingIn++;
  try {
    return await openTokenFlow(clientId, mode, loginHint);
  } finally {
    // The app becomes visible again a moment after the window closes; keep the flag up until then.
    setTimeout(() => signingIn--, 1500);
  }
}

async function openTokenFlow(clientId: string, mode: TokenMode, loginHint?: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  let oauth2: GoogleOAuth2;
  try {
    oauth2 = await loadGis();
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : 'Google sign-in did not load.' };
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: { ok: true } | { ok: false; reason: string }) => {
      if (!done) {
        done = true;
        resolve(r);
      }
    };
    try {
      oauth2
        .initTokenClient({
          client_id: clientId,
          scope: SCOPE,
          prompt: mode === 'silent' ? 'none' : mode === 'consent' ? 'consent' : '',
          login_hint: loginHint,
          callback: (r) => {
            if (r.access_token) {
              token = { value: r.access_token, expiresAt: Date.now() + Number(r.expires_in ?? 3600) * 1000 };
              finish({ ok: true });
            } else finish({ ok: false, reason: r.error ?? 'no token' });
          },
          error_callback: (e) => finish({ ok: false, reason: e.type ?? e.message ?? 'unknown' }),
        })
        .requestAccessToken();
    } catch (e) {
      finish({ ok: false, reason: e instanceof Error ? e.message : 'unknown' });
    }
    setTimeout(() => finish({ ok: false, reason: 'timeout' }), mode === 'silent' ? 8000 : 120_000);
  });
}

async function api<T>(path: string): Promise<T> {
  if (!token) throw new Error('Not signed in to Gmail.');
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token.value}` } });
  if (r.status === 401) {
    token = null;
    throw new Error('Gmail sign-in expired. Tap Refresh.');
  }
  if (!r.ok) throw new Error(`Gmail returned an error (${r.status}).`);
  return (await r.json()) as T;
}

export async function gmailAddress(): Promise<string> {
  return (await api<{ emailAddress: string }>('/profile')).emailAddress;
}

/** Ids of every message matching the query that arrived after `afterMs`, following all pages. */
export async function listMessageIds(query: string, afterMs: number): Promise<string[]> {
  const q = `${query} after:${Math.floor(afterMs / 1000)}`;
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const page = await api<{ messages?: Array<{ id: string }>; nextPageToken?: string }>(
      `/messages?maxResults=100&q=${encodeURIComponent(q)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
    );
    for (const m of page.messages ?? []) ids.push(m.id);
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < 5000);
  return ids;
}

export interface GmailPart {
  mimeType?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string };
  parts?: GmailPart[];
}
export interface GmailMessage {
  id: string;
  internalDate?: string;
  payload?: GmailPart;
}

function decodeBody(data: string): string {
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes).slice(0, MAX_PART_CHARS);
}

function findPart(part: GmailPart | undefined, mime: string, depth = 0): string | undefined {
  if (!part || depth > 8) return undefined;
  if (part.mimeType === mime && part.body?.data) return decodeBody(part.body.data);
  for (const p of part.parts ?? []) {
    const hit = findPart(p, mime, depth + 1);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/** Turns a Gmail API message into the plain fields the parsers need. */
export function toRawEmail(m: GmailMessage): RawEmail {
  const header = (name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? '';
  return {
    id: m.id,
    from: header('from'),
    subject: header('subject'),
    receivedAt: Number(m.internalDate ?? 0),
    text: findPart(m.payload, 'text/plain'),
    html: findPart(m.payload, 'text/html'),
  };
}

export async function fetchEmail(id: string): Promise<RawEmail> {
  return toRawEmail(await api<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`));
}
