/**
 * Record encryption. Each record is JSON, encrypted with XChaCha20-Poly1305 under
 * the data key. The table name and record id are bound in as associated data, so a
 * ciphertext copied to another table or id fails to decrypt.
 */
import { getSodium } from './sodium';

export interface SealedRecord {
  nonce: Uint8Array;
  ct: Uint8Array;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const ad = (table: string, id: string) => enc.encode(`ll1|rec|${table}|${id}`);

export async function sealRecord(dataKey: Uint8Array, table: string, id: string, value: unknown): Promise<SealedRecord> {
  const s = await getSodium();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(enc.encode(JSON.stringify(value)), ad(table, id), null, nonce, dataKey);
  return { nonce, ct };
}

/** Throws if the key is wrong or the record was altered or moved. */
export async function openRecord<T>(dataKey: Uint8Array, table: string, id: string, rec: SealedRecord): Promise<T> {
  const s = await getSodium();
  const pt = s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, rec.ct, ad(table, id), rec.nonce, dataKey);
  return JSON.parse(dec.decode(pt)) as T;
}
