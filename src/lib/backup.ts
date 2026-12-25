/**
 * The export file: every record in the vault, encrypted under a passphrase chosen for the file.
 * It is how data moves to a new phone, a new browser or a new address, and the only backup.
 * The file is self-contained: restoring it needs the file and its passphrase, nothing else.
 */
import { DEFAULT_KDF, type KdfParams } from './crypto/keys';
import { getSodium } from './crypto/sodium';
import type { Vault } from './store/vault';

const FORMAT = 'ledgerline-export';
const AD = new TextEncoder().encode('ll1|export');
/** Tables that describe this device only and must not travel. */
const DEVICE_ONLY = new Set(['sync_state']);
const MAX_FILE_CHARS = 200_000_000;

interface ExportFile {
  format: typeof FORMAT;
  version: 1;
  exportedAt: string;
  kdf: { alg: 'argon2id'; salt: string; ops: number; mem: number };
  nonce: string;
  data: string;
}

export interface ImportSummary {
  exportedAt: string;
  records: number;
  byTable: Record<string, number>;
}

export async function exportVault(vault: Vault, passphrase: string, kdf: KdfParams = DEFAULT_KDF, now: Date = new Date()): Promise<string> {
  const s = await getSodium();
  const records = (await vault.everything())
    .filter((r) => !DEVICE_ONLY.has(r.table))
    // The AI key is a credential that costs money if leaked. It stays on this device and is re-entered on a new one.
    .map((r) => (r.table === 'settings' && r.value && typeof r.value === 'object' ? { ...r, value: { ...(r.value as object), aiApiKey: '', aiEnabled: false } } : r));
  const salt = s.randombytes_buf(s.crypto_pwhash_SALTBYTES);
  const key = s.crypto_pwhash(32, new TextEncoder().encode(passphrase.normalize('NFKC')), salt, kdf.ops, kdf.mem, s.crypto_pwhash_ALG_ARGON2ID13);
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(new TextEncoder().encode(JSON.stringify({ records })), AD, null, nonce, key);
  s.memzero(key);
  const b64 = (u: Uint8Array) => s.to_base64(u, s.base64_variants.ORIGINAL);
  const file: ExportFile = {
    format: FORMAT,
    version: 1,
    exportedAt: now.toISOString(),
    kdf: { alg: 'argon2id', salt: b64(salt), ops: kdf.ops, mem: kdf.mem },
    nonce: b64(nonce),
    data: b64(ct),
  };
  return JSON.stringify(file);
}

export class ImportError extends Error {}

/**
 * Reads an export file into the unlocked vault. Records with the same table and id are replaced;
 * everything else already in the vault is kept. Nothing is written unless the whole file decrypts.
 */
export async function importVault(vault: Vault, fileText: string, passphrase: string): Promise<ImportSummary> {
  if (fileText.length > MAX_FILE_CHARS) throw new ImportError('That file is too large to be a Ledgerline export.');
  let file: ExportFile;
  try {
    file = JSON.parse(fileText) as ExportFile;
  } catch {
    throw new ImportError('That is not a Ledgerline export file.');
  }
  if (file?.format !== FORMAT || typeof file.data !== 'string' || !file.kdf) throw new ImportError('That is not a Ledgerline export file.');
  if (file.version !== 1) throw new ImportError('This export was made by a newer version of Ledgerline. Update the app first.');
  // Refuse absurd settings so a crafted file cannot exhaust the phone's memory.
  if (file.kdf.alg !== 'argon2id' || !(file.kdf.mem > 0 && file.kdf.mem <= 1024 * 1024 * 1024) || !(file.kdf.ops > 0 && file.kdf.ops <= 20)) throw new ImportError('That export file has settings Ledgerline does not accept.');

  const s = await getSodium();
  let records: Array<{ table: string; id: string; value: unknown }>;
  try {
    const un = (t: string) => s.from_base64(t, s.base64_variants.ORIGINAL);
    const key = s.crypto_pwhash(32, new TextEncoder().encode(passphrase.normalize('NFKC')), un(file.kdf.salt), file.kdf.ops, file.kdf.mem, s.crypto_pwhash_ALG_ARGON2ID13);
    const pt = s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, un(file.data), AD, un(file.nonce), key);
    s.memzero(key);
    records = (JSON.parse(new TextDecoder().decode(pt)) as { records: typeof records }).records;
  } catch {
    throw new ImportError('Wrong passphrase for this file, or the file is damaged.');
  }
  if (!Array.isArray(records) || records.some((r) => typeof r?.table !== 'string' || typeof r?.id !== 'string')) throw new ImportError('That export file is damaged.');

  const byTable: Record<string, number> = {};
  for (const r of records) {
    if (DEVICE_ONLY.has(r.table)) continue;
    await vault.put(r.table, r.id, r.value);
    byTable[r.table] = (byTable[r.table] ?? 0) + 1;
  }
  return { exportedAt: file.exportedAt, records: Object.values(byTable).reduce((a, b) => a + b, 0), byTable };
}
