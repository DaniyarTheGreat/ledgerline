/**
 * Key hierarchy.
 *
 * One random 32-byte data key encrypts every record. The data key is never stored
 * as is. It is stored "wrapped" (encrypted) under up to three other secrets:
 *   - the passphrase, stretched with Argon2id
 *   - a random recovery key shown once at setup
 *   - a key derived from a passkey's PRF output (optional, per device)
 * Any one of them can unwrap the data key.
 */
import { getSodium, type Sodium } from './sodium';

export interface KdfParams {
  /** Argon2id passes. */
  ops: number;
  /** Argon2id memory in bytes. */
  mem: number;
}

/** 64 MiB and 3 passes: about a second on a recent phone, and it fits in iOS Safari's memory. */
export const DEFAULT_KDF: KdfParams = { ops: 3, mem: 64 * 1024 * 1024 };

export interface Wrap {
  nonce: Uint8Array;
  ct: Uint8Array;
}
export interface PassphraseWrap extends Wrap {
  salt: Uint8Array;
  ops: number;
  mem: number;
}

const enc = new TextEncoder();
const LABEL = {
  passphrase: 'll1|wrap|passphrase',
  recovery: 'll1|wrap|recovery',
  passkey: 'll1|wrap|passkey',
} as const;

function seal(s: Sodium, dataKey: Uint8Array, wrappingKey: Uint8Array, label: string): Wrap {
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(dataKey, enc.encode(label), null, nonce, wrappingKey);
  return { nonce, ct };
}

/** Returns null when the wrapping key is wrong or the wrap was tampered with. */
function open(s: Sodium, wrap: Wrap, wrappingKey: Uint8Array, label: string): Uint8Array | null {
  try {
    return s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, wrap.ct, enc.encode(label), wrap.nonce, wrappingKey);
  } catch {
    return null;
  }
}

export async function generateDataKey(): Promise<Uint8Array> {
  const s = await getSodium();
  return s.crypto_aead_xchacha20poly1305_ietf_keygen();
}

function stretch(s: Sodium, passphrase: string, salt: Uint8Array, kdf: KdfParams): Uint8Array {
  return s.crypto_pwhash(
    s.crypto_aead_xchacha20poly1305_ietf_KEYBYTES,
    enc.encode(passphrase.normalize('NFKC')),
    salt,
    kdf.ops,
    kdf.mem,
    s.crypto_pwhash_ALG_ARGON2ID13,
  );
}

export async function wrapWithPassphrase(
  dataKey: Uint8Array,
  passphrase: string,
  kdf: KdfParams = DEFAULT_KDF,
): Promise<PassphraseWrap> {
  const s = await getSodium();
  const salt = s.randombytes_buf(s.crypto_pwhash_SALTBYTES);
  const k = stretch(s, passphrase, salt, kdf);
  try {
    return { ...seal(s, dataKey, k, LABEL.passphrase), salt, ops: kdf.ops, mem: kdf.mem };
  } finally {
    s.memzero(k);
  }
}

export async function unwrapWithPassphrase(wrap: PassphraseWrap, passphrase: string): Promise<Uint8Array | null> {
  const s = await getSodium();
  const k = stretch(s, passphrase, wrap.salt, { ops: wrap.ops, mem: wrap.mem });
  try {
    return open(s, wrap, k, LABEL.passphrase);
  } finally {
    s.memzero(k);
  }
}

export async function generateRecoveryKey(): Promise<Uint8Array> {
  const s = await getSodium();
  return s.randombytes_buf(32);
}

export async function wrapWithRecoveryKey(dataKey: Uint8Array, recoveryKey: Uint8Array): Promise<Wrap> {
  return seal(await getSodium(), dataKey, recoveryKey, LABEL.recovery);
}

export async function unwrapWithRecoveryKey(wrap: Wrap, recoveryKey: Uint8Array): Promise<Uint8Array | null> {
  if (recoveryKey.length !== 32) return null;
  return open(await getSodium(), wrap, recoveryKey, LABEL.recovery);
}

/** The passkey's PRF output is hashed with a fixed context before use as a wrapping key. */
function prfKey(s: Sodium, prfOutput: Uint8Array): Uint8Array {
  return s.crypto_generichash(32, prfOutput, enc.encode('ledgerline-prf-wrap-v1'));
}

export async function wrapWithPrf(dataKey: Uint8Array, prfOutput: Uint8Array): Promise<Wrap> {
  const s = await getSodium();
  const k = prfKey(s, prfOutput);
  try {
    return seal(s, dataKey, k, LABEL.passkey);
  } finally {
    s.memzero(k);
  }
}

export async function unwrapWithPrf(wrap: Wrap, prfOutput: Uint8Array): Promise<Uint8Array | null> {
  const s = await getSodium();
  const k = prfKey(s, prfOutput);
  try {
    return open(s, wrap, k, LABEL.passkey);
  } finally {
    s.memzero(k);
  }
}

export async function randomBytes(n: number): Promise<Uint8Array> {
  return (await getSodium()).randombytes_buf(n);
}

export async function wipeBytes(b: Uint8Array): Promise<void> {
  (await getSodium()).memzero(b);
}
