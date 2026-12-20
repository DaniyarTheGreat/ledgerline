import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { exportVault, importVault, ImportError } from '../src/lib/backup';
import { LedgerDB } from '../src/lib/store/db';
import { Vault } from '../src/lib/store/vault';

const FAST = { ops: 1, mem: 8 * 1024 * 1024 };
let n = 0;
async function fresh(pass = 'correct horse battery staple') {
  const v = new Vault(new LedgerDB(`bk-${++n}`), FAST);
  await v.init();
  await v.create(pass);
  return v;
}

describe('export file', () => {
  it('moves everything to a different vault with a different passphrase', async () => {
    const a = await fresh();
    await a.put('transaction', 't1', { rawMerchant: 'TILLY KITCHEN', amountCents: 2450 });
    await a.put('rule', 'tilly kitchen', { category: 'dining' });
    await a.put('settings', 'app', { autoLockMinutes: 15 });
    await a.put('sync_state', 'gmail', { lastReceivedAt: 5 });
    const file = await exportVault(a, 'export file passphrase', FAST);
    expect(file).not.toContain('TILLY');
    expect(file).not.toContain('2450');

    const b = await fresh('a completely different one');
    await b.put('transaction', 't0', { rawMerchant: 'KEPT' });
    const summary = await importVault(b, file, 'export file passphrase');
    expect(summary.records).toBe(3);
    expect(summary.byTable).toEqual({ transaction: 1, rule: 1, settings: 1 });
    expect(await b.get('transaction', 't1')).toEqual({ rawMerchant: 'TILLY KITCHEN', amountCents: 2450 });
    expect(await b.get('transaction', 't0')).toEqual({ rawMerchant: 'KEPT' });
    expect(await b.get('sync_state', 'gmail')).toBeUndefined();
  });

  it('a wrong passphrase or a damaged file changes nothing', async () => {
    const a = await fresh();
    await a.put('transaction', 't1', { x: 1 });
    const file = await exportVault(a, 'export file passphrase', FAST);
    const b = await fresh();
    await expect(importVault(b, file, 'not the passphrase')).rejects.toBeInstanceOf(ImportError);
    const damaged = JSON.parse(file);
    damaged.data = damaged.data.slice(0, 10) + (damaged.data[10] === 'A' ? 'B' : 'A') + damaged.data.slice(11);
    await expect(importVault(b, JSON.stringify(damaged), 'export file passphrase')).rejects.toBeInstanceOf(ImportError);
    expect(await b.everything()).toEqual([]);
  });

  it('rejects files that are not exports, newer versions and hostile settings', async () => {
    const b = await fresh();
    await expect(importVault(b, 'hello', 'x')).rejects.toThrow('not a Ledgerline export');
    await expect(importVault(b, '{"format":"other"}', 'x')).rejects.toThrow('not a Ledgerline export');
    const file = JSON.parse(await exportVault(b, 'export file passphrase', FAST));
    await expect(importVault(b, JSON.stringify({ ...file, version: 2 }), 'x')).rejects.toThrow('newer version');
    await expect(importVault(b, JSON.stringify({ ...file, kdf: { ...file.kdf, mem: 64 * 1024 ** 3 } }), 'x')).rejects.toThrow('does not accept');
  });

  it('cannot be made while locked', async () => {
    const a = await fresh();
    a.lock();
    await expect(exportVault(a, 'export file passphrase', FAST)).rejects.toThrow();
  });
});
