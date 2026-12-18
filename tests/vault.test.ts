import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { LedgerDB } from '../src/lib/store/db';
import { Vault, VaultLockedError } from '../src/lib/store/vault';

const FAST = { ops: 1, mem: 8 * 1024 * 1024 };
const PASS = 'correct horse battery staple';
let n = 0;
let dbName = '';
const open = () => new Vault(new LedgerDB(dbName), FAST);

beforeEach(() => {
  dbName = `test-${++n}`;
});

describe('vault', () => {
  it('starts empty, then is unlocked after create', async () => {
    const v = open();
    await v.init();
    expect(v.status).toBe('empty');
    const recovery = await v.create(PASS);
    expect(v.status).toBe('unlocked');
    expect(recovery.length).toBe(64);
  });

  it('data survives a lock and a fresh open, and needs the passphrase', async () => {
    const v = open();
    await v.init();
    await v.create(PASS);
    await v.put('transaction', 't1', { amountCents: 500 });
    v.lock();
    expect(v.status).toBe('locked');
    await expect(v.get('transaction', 't1')).rejects.toBeInstanceOf(VaultLockedError);
    await expect(v.put('transaction', 't2', {})).rejects.toBeInstanceOf(VaultLockedError);

    const v2 = open();
    await v2.init();
    expect(v2.status).toBe('locked');
    expect(await v2.unlockWithPassphrase('wrong passphrase here')).toBe(false);
    expect(v2.status).toBe('locked');
    expect(await v2.unlockWithPassphrase(PASS)).toBe(true);
    expect(await v2.get('transaction', 't1')).toEqual({ amountCents: 500 });
  });

  it('the recovery key unlocks, and a new passphrase can then be set', async () => {
    const v = open();
    await v.init();
    const recovery = await v.create(PASS);
    v.lock();
    expect(await v.unlockWithRecoveryKey('AAAA-BBBB')).toBe(false);
    expect(await v.unlockWithRecoveryKey(recovery)).toBe(true);
    await v.changePassphrase('a brand new passphrase');
    v.lock();
    expect(await v.unlockWithPassphrase(PASS)).toBe(false);
    expect(await v.unlockWithPassphrase('a brand new passphrase')).toBe(true);
  });

  it('replacing the recovery key retires the old one', async () => {
    const v = open();
    await v.init();
    const old = await v.create(PASS);
    const fresh = await v.newRecoveryKey();
    v.lock();
    expect(await v.unlockWithRecoveryKey(old)).toBe(false);
    expect(await v.unlockWithRecoveryKey(fresh)).toBe(true);
  });

  it('a passkey unlocks only with its own PRF output, and can be removed', async () => {
    const v = open();
    await v.init();
    await v.create(PASS);
    const cred = new Uint8Array([1, 2, 3]);
    const prf = new Uint8Array(32).fill(7);
    await v.addPasskey(cred, prf, 'This iPhone');
    expect(v.listPasskeys().map((p) => p.label)).toEqual(['This iPhone']);
    v.lock();
    expect(await v.unlockWithPasskey(cred, new Uint8Array(32).fill(8))).toBe(false);
    expect(await v.unlockWithPasskey(new Uint8Array([9]), prf)).toBe(false);
    expect(await v.unlockWithPasskey(cred, prf)).toBe(true);
    await v.removePasskey(cred);
    v.lock();
    expect(await v.unlockWithPasskey(cred, prf)).toBe(false);
  });

  it('lists and removes records per table', async () => {
    const v = open();
    await v.init();
    await v.create(PASS);
    await v.put('rule', 'a', { x: 1 });
    await v.put('rule', 'b', { x: 2 });
    await v.put('category', 'a', { name: 'Food' });
    expect((await v.all<{ x: number }>('rule')).map((r) => r.value.x).sort()).toEqual([1, 2]);
    await v.remove('rule', 'a');
    expect((await v.all('rule')).length).toBe(1);
    expect(await v.get('category', 'a')).toEqual({ name: 'Food' });
  });

  it('stores nothing readable: the database holds only ciphertext and wrapped keys', async () => {
    const db = new LedgerDB(dbName);
    const v = new Vault(db, FAST);
    await v.init();
    await v.create(PASS);
    await v.put('transaction', 't1', { merchant: 'TILLY KITCHEN', amountCents: 2450 });
    const dump = JSON.stringify([await db.records.toArray(), await db.meta.toArray()], (_k, val) =>
      val instanceof Uint8Array ? new TextDecoder().decode(val) : val);
    expect(dump).not.toContain('TILLY');
    expect(dump).not.toContain('2450');
    expect(dump).not.toContain(PASS);
  });

  it('wipe removes everything', async () => {
    const v = open();
    await v.init();
    await v.create(PASS);
    await v.put('rule', 'a', {});
    await v.wipe();
    expect(v.status).toBe('empty');
    const v2 = open();
    await v2.init();
    expect(v2.status).toBe('empty');
  });
});
