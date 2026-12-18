/**
 * Passkey quick unlock. The WebAuthn PRF extension makes the passkey return the same
 * 32 secret bytes every time for a given salt; the vault uses them to unwrap the data key.
 * The passkey is only ever used on this device. Nothing is sent to a server.
 */
export interface PasskeyResult {
  credId: Uint8Array;
  prfOutput: Uint8Array;
}

export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
}

const buf = (u: Uint8Array) => u as unknown as BufferSource;
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));

function prfFirst(cred: PublicKeyCredential): Uint8Array | null {
  const first = cred.getClientExtensionResults().prf?.results?.first;
  if (!first) return null;
  return first instanceof ArrayBuffer ? new Uint8Array(first) : new Uint8Array((first as ArrayBufferView).buffer.slice(0));
}

/** Asks the device for the PRF output of one of the given passkeys. */
export async function getPasskeyPrf(credIds: Uint8Array[], prfSalt: Uint8Array): Promise<PasskeyResult> {
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: buf(rand(32)),
      rpId: location.hostname,
      allowCredentials: credIds.map((id) => ({ type: 'public-key' as const, id: buf(id) })),
      userVerification: 'required',
      extensions: { prf: { eval: { first: buf(prfSalt) } } },
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('No passkey was returned.');
  const prfOutput = prfFirst(cred);
  if (!prfOutput) throw new Error('This passkey did not return an unlock key on this device.');
  return { credId: new Uint8Array(cred.rawId), prfOutput };
}

/** Creates a passkey for this site and returns its PRF output. */
export async function createPasskey(prfSalt: Uint8Array): Promise<PasskeyResult> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: buf(rand(32)),
      rp: { name: 'Ledgerline', id: location.hostname },
      user: { id: buf(rand(16)), name: 'Ledgerline', displayName: 'Ledgerline' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: { prf: { eval: { first: buf(prfSalt) } } },
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('No passkey was created.');
  const credId = new Uint8Array(cred.rawId);
  const prf = cred.getClientExtensionResults().prf;
  const atCreate = prfFirst(cred);
  if (atCreate) return { credId, prfOutput: atCreate };
  if (prf && prf.enabled === false) throw new Error('This device made a passkey, but it cannot be used to unlock. Use your passphrase.');
  // Some devices only hand out the key on sign-in, so ask once more.
  return getPasskeyPrf([credId], prfSalt);
}

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'This device';
  const browser = /CriOS|Chrome\//.test(ua) && !/Edg\//.test(ua) ? 'Chrome' : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return browser ? `${device}, ${browser}` : device;
}
