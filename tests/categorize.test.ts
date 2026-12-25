import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { classifyAll, decide, listRules, removeRule, setCategory } from '../src/lib/categorize/classify';
import { directoryCategory, hintCategory } from '../src/lib/categorize/directory';
import { merchantKey, merchantName } from '../src/lib/categorize/normalize';
import type { Transaction } from '../src/lib/ingest/sync';
import { LedgerDB } from '../src/lib/store/db';
import { Vault } from '../src/lib/store/vault';

describe('merchant key', () => {
  const cases: Array<[string, string]> = [
    ['DOLAN UYGH* DOLAN UYGH', 'dolan uygh'],
    ['Target', 'target'],
    ['PRIME VIDEO TVOD', 'prime video tvod'],
    ['H MART FAIRFAX LLC', 'h mart fairfax'],
    ['SQ *BLUE BOTTLE COFFEE #1234', 'blue bottle coffee'],
    ['TST* TILLY KITCHEN', 'tilly kitchen'],
    ['AMAZON MKTPL*AB12CD3EF', 'amazon mktpl'],
    ['PAYPAL *SPOTIFY', 'spotify'],
    ['NETFLIX.COM', 'netflix'],
    ['NETFLIX* NETFLIX.COM', 'netflix'],
    ['UBER *EATS', 'uber eats'],
    ['UBER *TRIP HELP.UBER.COM', 'uber trip uber'],
    ['TARGET T-1341 FAIRFAX VA', 'target t fairfax'],
    ['H MART FAIRFAX LLC FAIRFAX VA', 'h mart fairfax'],
    ['10011 CAVA KAMP WSHGTN FAIRFAX VA', 'cava kamp wshgtn fairfax'],
    ['7-ELEVEN 40392 FAIRFAX VA', '7 eleven fairfax'],
    ['AMAZON MKTPL*KE8643N73 AMZN.COM/BILL WA', 'amazon mktpl'],
    ['DD *KUNGFUTEA 6506819470 CA', 'kungfutea'],
    ['SP YOUNGLA 8182068764 CA', 'youngla'],
    ['TARGET.COM 800-591-3869 MN', 'target'],
    ['Prime Video *541Pg1Ai 888-802-3080 WA', 'prime video'],
    ['PANERA BREAD #600723 K FAIRFAX VA', 'panera bread k fairfax'],
    ['PANERA BREAD #601234 703-555-1212', 'panera bread'],
    ["TRADER JOE'S #654", 'trader joes'],
    ['COSTCO WHSE #0204', 'costco whse'],
    ['AT&T *PAYMENT', 'at&t payment'],
    ['   ', ''],
  ];
  for (const [raw, key] of cases) it(`${JSON.stringify(raw)} -> ${key}`, () => expect(merchantKey(raw)).toBe(key));
  it('is stable when applied to its own output', () => {
    for (const [raw] of cases.slice(0, -1)) expect(merchantKey(merchantKey(raw))).toBe(merchantKey(raw));
  });
  it('makes a readable name', () => expect(merchantName('h mart fairfax')).toBe('H Mart Fairfax'));
});

describe('bundled list and hints', () => {
  it('matches whole leading words, longest first', () => {
    expect(directoryCategory('target')).toBe('shopping');
    expect(directoryCategory('target t 1234 fairfax')).toBe('shopping');
    expect(directoryCategory('h mart fairfax')).toBe('groceries');
    expect(directoryCategory('uber eats')).toBe('dining');
    expect(directoryCategory('uber trip uber')).toBe('transport');
    expect(directoryCategory('targeted ads')).toBeNull();
    expect(directoryCategory('dolan uygh')).toBeNull();
  });
  it('uses give-away words', () => {
    expect(hintCategory('tilly kitchen')).toBe('dining');
    expect(hintCategory('fairfax family dental')).toBe('health');
    expect(hintCategory('dolan uygh')).toBeNull();
  });
});

describe('decision order', () => {
  it('rule, then the list, then a hint, then nothing', () => {
    const none = new Map<string, string>();
    expect(decide('target', new Map([['target', 'home']]))).toEqual({ category: 'home', source: 'rule' });
    expect(decide('target', none)).toEqual({ category: 'shopping', source: 'directory' });
    expect(decide('corner cafe', none)).toEqual({ category: 'dining', source: 'hint' });
    expect(decide('dolan uygh', none)).toEqual({ category: null, source: null });
  });
});

let n = 0;
async function vaultWith(txns: Array<[string, string, Partial<Transaction>?]>) {
  const v = new Vault(new LedgerDB(`cat-${++n}`), { ops: 1, mem: 8 * 1024 * 1024 });
  await v.init();
  await v.create('correct horse battery staple');
  for (const [id, raw, extra] of txns) {
    await v.put<Transaction>('transaction', id, { sourceIds: [], issuer: 'X', last4: '0000', amountCents: 100, date: '2026-12-01', rawMerchant: raw, status: 'provisional', flow: 'spending', category: null, categorySource: null, createdAt: 0, ...extra });
  }
  const cat = async (id: string) => { const t = (await v.get<Transaction>('transaction', id))!; return [t.category, t.categorySource]; };
  return { v, cat };
}

describe('classifying stored purchases', () => {
  it('fills in key, name and category, and leaves unknown merchants for review', async () => {
    const { v, cat } = await vaultWith([['a', 'Target'], ['b', 'DOLAN UYGH* DOLAN UYGH'], ['c', 'PRIME VIDEO TVOD']]);
    expect(await classifyAll(v)).toBe(3);
    expect(await cat('a')).toEqual(['shopping', 'directory']);
    expect(await cat('b')).toEqual([null, null]);
    expect(await cat('c')).toEqual(['subscriptions', 'directory']);
    expect((await v.get<Transaction>('transaction', 'b'))!.merchantName).toBe('Dolan Uygh');
    expect(await classifyAll(v)).toBe(0);
  });

  it('remembering a choice makes a rule and applies it to the same merchant, past and future', async () => {
    const { v, cat } = await vaultWith([['a', 'DOLAN UYGH* DOLAN UYGH'], ['b', 'DOLAN UYGH* DOLAN UYGH'], ['c', 'Target']]);
    await classifyAll(v);
    await setCategory(v, 'a', 'dining', true);
    expect(await cat('a')).toEqual(['dining', 'user']);
    expect(await cat('b')).toEqual(['dining', 'rule']);
    expect(await cat('c')).toEqual(['shopping', 'directory']);
    expect((await listRules(v)).map((r) => [r.merchantKey, r.category])).toEqual([['dolan uygh', 'dining']]);
    await v.put<Transaction>('transaction', 'd', { ...(await v.get<Transaction>('transaction', 'b'))!, category: null, categorySource: null });
    await classifyAll(v);
    expect(await cat('d')).toEqual(['dining', 'rule']);
  });

  it('a one-off choice changes only that purchase', async () => {
    const { v, cat } = await vaultWith([['a', 'Target'], ['b', 'Target']]);
    await classifyAll(v);
    await setCategory(v, 'a', 'gifts', false);
    expect(await cat('a')).toEqual(['gifts', 'user']);
    expect(await cat('b')).toEqual(['shopping', 'directory']);
    expect(await listRules(v)).toEqual([]);
    await classifyAll(v);
    expect(await cat('b')).toEqual(['shopping', 'directory']);
  });

  it('never overrides a choice made by hand, and a rule overrides the bundled list', async () => {
    const { v, cat } = await vaultWith([['a', 'Target'], ['b', 'Target'], ['c', 'Target']]);
    await classifyAll(v);
    await setCategory(v, 'a', 'gifts', false);
    await setCategory(v, 'b', 'home', true);
    expect(await cat('a')).toEqual(['gifts', 'user']);
    expect(await cat('c')).toEqual(['home', 'rule']);
    await removeRule(v, 'target');
    await classifyAll(v);
    expect(await cat('a')).toEqual(['gifts', 'user']);
  });

  it('a rule made from an alert also covers the longer statement wording of the same merchant', async () => {
    const { v, cat } = await vaultWith([['a', 'DOLAN UYGH* DOLAN UYGH'], ['b', 'DOLAN UYGH FAIRFAX VA']]);
    await classifyAll(v);
    expect(await cat('b')).toEqual([null, null]);
    await setCategory(v, 'a', 'dining', true);
    expect(await cat('b')).toEqual(['dining', 'rule']);
    await v.put<Transaction>('transaction', 'c', { ...(await v.get<Transaction>('transaction', 'b'))!, category: null, categorySource: null });
    await classifyAll(v);
    expect(await cat('c')).toEqual(['dining', 'rule']);
  });

  it('rejects a category that does not exist', async () => {
    const { v } = await vaultWith([['a', 'Target']]);
    await expect(setCategory(v, 'a', 'nonsense', true)).rejects.toThrow();
  });
});
