import Dexie, { type Table } from 'dexie';
import type { PassphraseWrap, Wrap } from '../crypto/keys';

/** A stored record. Only the table name and id are readable; the content is ciphertext. */
export interface StoredRecord {
  table: string;
  id: string;
  nonce: Uint8Array;
  ct: Uint8Array;
}

export interface PasskeyWrap extends Wrap {
  credId: Uint8Array;
  label: string;
  createdAt: number;
}

/** The one plaintext row: wrapped copies of the data key. Useless without one of the secrets. */
export interface VaultMeta {
  key: 'vault';
  version: 1;
  createdAt: number;
  passphrase: PassphraseWrap;
  recovery: Wrap;
  /** Salt given to every passkey's PRF. Not secret. */
  prfSalt: Uint8Array;
  passkeys: PasskeyWrap[];
}

export const DB_NAME = 'ledgerline';

export class LedgerDB extends Dexie {
  meta!: Table<VaultMeta, string>;
  records!: Table<StoredRecord, [string, string]>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(1).stores({
      meta: 'key',
      records: '[table+id], table',
    });
  }
}
