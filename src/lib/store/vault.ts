/**
 * The vault owns the data key. While locked, the key is not in memory and nothing
 * can be read. All reads and writes of user data go through put/get/all/remove,
 * which encrypt and decrypt on the way.
 */
import {
  DEFAULT_KDF, generateDataKey, generateRecoveryKey, randomBytes, unwrapWithPassphrase, unwrapWithPrf,
  unwrapWithRecoveryKey, wipeBytes, wrapWithPassphrase, wrapWithPrf, wrapWithRecoveryKey, type KdfParams,
} from '../crypto/keys';
import { openRecord, sealRecord } from '../crypto/records';
import { decodeRecoveryKey, encodeRecoveryKey } from '../crypto/recoveryCode';
import { LedgerDB, type VaultMeta } from './db';

export type VaultStatus = 'loading' | 'empty' | 'locked' | 'unlocked';

export interface PasskeyInfo {
  credId: Uint8Array;
  label: string;
  createdAt: number;
}

export class VaultLockedError extends Error {
  constructor() {
    super('The vault is locked.');
    this.name = 'VaultLockedError';
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export class Vault {
  private dataKey: Uint8Array | null = null;
  private meta: VaultMeta | null = null;
  private _status: VaultStatus = 'loading';
  private listeners = new Set<() => void>();

  constructor(private db: LedgerDB = new LedgerDB(), private kdf: KdfParams = DEFAULT_KDF) {}

  get status(): VaultStatus {
    return this._status;
  }
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getStatus = (): VaultStatus => this._status;

  private setStatus(s: VaultStatus) {
    this._status = s;
    for (const fn of this.listeners) fn();
  }

  /** Reads the wrapped keys from the device. Call once at startup. */
  async init(): Promise<void> {
    this.meta = (await this.db.meta.get('vault')) ?? null;
    this.setStatus(this.meta ? 'locked' : 'empty');
  }

  /** Creates the vault and leaves it unlocked. Returns the recovery key text, which is not stored anywhere. */
  async create(passphrase: string): Promise<string> {
    if (this.meta) throw new Error('A vault already exists on this device.');
    const dataKey = await generateDataKey();
    const recoveryKey = await generateRecoveryKey();
    const meta: VaultMeta = {
      key: 'vault',
      version: 1,
      createdAt: Date.now(),
      passphrase: await wrapWithPassphrase(dataKey, passphrase, this.kdf),
      recovery: await wrapWithRecoveryKey(dataKey, recoveryKey),
      prfSalt: await randomBytes(32),
      passkeys: [],
    };
    await this.db.meta.put(meta);
    const text = encodeRecoveryKey(recoveryKey);
    await wipeBytes(recoveryKey);
    this.meta = meta;
    this.dataKey = dataKey;
    this.setStatus('unlocked');
    return text;
  }

  private accept(dataKey: Uint8Array | null): boolean {
    if (!dataKey) return false;
    this.dataKey = dataKey;
    this.setStatus('unlocked');
    return true;
  }

  async unlockWithPassphrase(passphrase: string): Promise<boolean> {
    if (!this.meta) return false;
    return this.accept(await unwrapWithPassphrase(this.meta.passphrase, passphrase));
  }

  async unlockWithRecoveryKey(text: string): Promise<boolean> {
    if (!this.meta) return false;
    const key = decodeRecoveryKey(text);
    if (!key) return false;
    const dataKey = await unwrapWithRecoveryKey(this.meta.recovery, key);
    await wipeBytes(key);
    return this.accept(dataKey);
  }

  async unlockWithPasskey(credId: Uint8Array, prfOutput: Uint8Array): Promise<boolean> {
    const wrap = this.meta?.passkeys.find((p) => sameBytes(p.credId, credId));
    if (!wrap) return false;
    return this.accept(await unwrapWithPrf(wrap, prfOutput));
  }

  /** Drops the data key from memory. */
  lock(): void {
    if (this.dataKey) {
      this.dataKey.fill(0);
      this.dataKey = null;
    }
    if (this.meta) this.setStatus('locked');
  }

  private key(): Uint8Array {
    if (!this.dataKey) throw new VaultLockedError();
    return this.dataKey;
  }
  private requireMeta(): VaultMeta {
    if (!this.meta) throw new Error('No vault on this device.');
    return this.meta;
  }

  /** The salt to hand to a passkey's PRF. */
  get prfSalt(): Uint8Array | null {
    return this.meta?.prfSalt ?? null;
  }

  listPasskeys(): PasskeyInfo[] {
    return (this.meta?.passkeys ?? []).map(({ credId, label, createdAt }) => ({ credId, label, createdAt }));
  }

  async addPasskey(credId: Uint8Array, prfOutput: Uint8Array, label: string): Promise<void> {
    const meta = this.requireMeta();
    const wrap = await wrapWithPrf(this.key(), prfOutput);
    const next: VaultMeta = {
      ...meta,
      passkeys: [...meta.passkeys.filter((p) => !sameBytes(p.credId, credId)), { ...wrap, credId, label, createdAt: Date.now() }],
    };
    await this.db.meta.put(next);
    this.meta = next;
    this.setStatus(this._status);
  }

  async removePasskey(credId: Uint8Array): Promise<void> {
    const meta = this.requireMeta();
    this.key();
    const next: VaultMeta = { ...meta, passkeys: meta.passkeys.filter((p) => !sameBytes(p.credId, credId)) };
    await this.db.meta.put(next);
    this.meta = next;
    this.setStatus(this._status);
  }

  async changePassphrase(newPassphrase: string): Promise<void> {
    const meta = this.requireMeta();
    const next: VaultMeta = { ...meta, passphrase: await wrapWithPassphrase(this.key(), newPassphrase, this.kdf) };
    await this.db.meta.put(next);
    this.meta = next;
  }

  /** Replaces the recovery key and returns the new one as text. The old one stops working. */
  async newRecoveryKey(): Promise<string> {
    const meta = this.requireMeta();
    const recoveryKey = await generateRecoveryKey();
    const next: VaultMeta = { ...meta, recovery: await wrapWithRecoveryKey(this.key(), recoveryKey) };
    await this.db.meta.put(next);
    this.meta = next;
    const text = encodeRecoveryKey(recoveryKey);
    await wipeBytes(recoveryKey);
    return text;
  }

  async put<T>(table: string, id: string, value: T): Promise<void> {
    const sealed = await sealRecord(this.key(), table, id, value);
    await this.db.records.put({ table, id, ...sealed });
  }

  async get<T>(table: string, id: string): Promise<T | undefined> {
    const key = this.key();
    const row = await this.db.records.get([table, id]);
    return row ? openRecord<T>(key, table, id, row) : undefined;
  }

  async all<T>(table: string): Promise<Array<{ id: string; value: T }>> {
    const key = this.key();
    const rows = await this.db.records.where('table').equals(table).toArray();
    return Promise.all(rows.map(async (r) => ({ id: r.id, value: await openRecord<T>(key, table, r.id, r) })));
  }

  /** Every record in the vault, decrypted. Used by the export file. */
  async everything(): Promise<Array<{ table: string; id: string; value: unknown }>> {
    const key = this.key();
    const rows = await this.db.records.toArray();
    return Promise.all(rows.map(async (r) => ({ table: r.table, id: r.id, value: await openRecord<unknown>(key, r.table, r.id, r) })));
  }

  async remove(table: string, id: string): Promise<void> {
    this.key();
    await this.db.records.delete([table, id]);
  }

  /** Deletes the database, including the wrapped keys. Nothing can be recovered afterwards. */
  async wipe(): Promise<void> {
    this.lock();
    this.meta = null;
    await this.db.delete();
    await this.db.open();
    this.setStatus('empty');
  }
}
