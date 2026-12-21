import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../src/lib/ingest/sync';
import { checksPass, parseStatement } from '../src/lib/statements';
import { alertsNotOnStatements, dropTransaction, importStatement, listStatements, setCountsAsSpending } from '../src/lib/statements/import';
import { groupRows } from '../src/lib/statements/pdf';
import { isoFromMonthDay, parseAmount } from '../src/lib/statements/util';
import { LedgerDB } from '../src/lib/store/db';
import { Vault } from '../src/lib/store/vault';
import { capitalOneRows, chaseRows } from './fixtures/statements/build';

const brief = (s: ReturnType<typeof parseStatement>) => s.lines.map((l) => `${l.date} ${l.flow} ${l.amountCents} ${l.description}`);

describe('Capital One / Discover card statement', () => {
  const s = parseStatement(capitalOneRows());
  it('reads the card, the period and every line, across pages and a wrapped description', () => {
    expect([s.parserId, s.product, s.kind, s.last4, s.periodStart, s.periodEnd]).toEqual(['capitalone-card-statement', 'Discover it Card', 'card', '4242', '2026-12-08', '2027-01-08']);
    expect(brief(s)).toEqual([
      '2026-12-20 payment 10000 CAPITAL ONE MOBILE PYMT',
      '2026-12-22 refund 1250 CORNER BOOKS RETURN ANYTOWN VA',
      '2026-12-07 spending 2000 GREEN GROCER 0745 ANYTOWN VA',
      '2026-12-16 spending 2299 DOLAN UYGH FAIRFAX VA',
      '2026-12-17 spending 1865 TARGET T-1341 FAIRFAX VA',
      '2026-12-17 spending 1865 TARGET T-1341 FAIRFAX VA',
      '2026-12-18 spending 120000 AMAZON MKTPL*AB12CD3EF AMZN.COM/BILL WA',
      '2026-12-31 spending 995 TST* CORNER CAFE ANYTOWN VA',
      '2027-01-02 spending 1300 SQ *NEW YEAR NOODLES ANYTOWN VA',
    ]);
  });
  it('agrees with the totals printed on the statement', () => {
    expect(s.checks.map((c) => c.ok)).toEqual([true, true]);
    expect(checksPass(s)).toBe(true);
  });
  it('fails its check when a line is missing', () => {
    const rows = capitalOneRows().filter((r) => !r.cells.some((c) => c.text.includes('GREEN GROCER')));
    const broken = parseStatement(rows);
    expect(broken.checks[0].ok).toBe(false);
    expect(checksPass(broken)).toBe(false);
  });
});

describe('Chase checking statement', () => {
  const s = parseStatement(chaseRows());
  it('reads the account, the period and each line with the right kind of money movement', () => {
    expect([s.parserId, s.product, s.kind, s.last4, s.periodStart, s.periodEnd]).toEqual(['chase-checking-statement', 'Chase Total Checking', 'checking', '9876', '2026-12-17', '2027-01-15']);
    expect(brief(s)).toEqual([
      '2026-12-16 spending 499 Prime Video *Ab12Cd3Ef 888-802-3080 WA',
      '2026-12-18 transfer 30000 Zelle Payment To Sam',
      '2026-12-20 spending 5785 City Power Billpay',
      '2026-12-22 payment 10000 Capital One Mobile Pymt',
      '2026-12-31 income 90000 Payroll Acme Corp',
      '2026-12-31 spending 4500 Gym Club 800-555-0100 TX',
      '2027-01-03 spending 1865 Corner Cafe Anytown VA',
      '2027-01-15 income 1 Interest Payment',
    ]);
    expect(s.lines[0].postDate).toBe('2026-12-17');
    expect(s.lines[5].postDate).toBe('2027-01-02');
  });
  it('verifies every line against the running balance', () => {
    expect(s.checks.map((c) => [c.name, c.ok])).toEqual([['Running balance', true], ['Ending balance', true]]);
    const rows = chaseRows();
    rows.find((r) => r.cells.some((c) => c.text === '-57.85'))!.cells.find((c) => c.text === '-57.85')!.text = '-57.58';
    const broken = parseStatement(rows);
    expect(broken.checks[0].ok).toBe(false);
    expect(broken.checks[0].detail).toContain('City Power');
  });
});

describe('recognizing files', () => {
  it('rejects a PDF with no text and one from an unknown bank', () => {
    expect(() => parseStatement([])).toThrow('no readable text');
    const other = Array.from({ length: 10 }, (_, i) => ({ page: 1, y: 700 - i * 12, cells: [{ x: 30, text: `Some Other Bank line ${i}` }] }));
    expect(() => parseStatement(other)).toThrow('does not recognize');
  });
});

describe('helpers', () => {
  it('amounts', () => {
    expect(parseAmount('$1,234.56')).toBe(123456);
    expect(parseAmount('- $1,105.77')).toBe(-110577);
    expect(parseAmount('-4.99')).toBe(-499);
    expect(parseAmount('+ $0.00')).toBe(0);
    expect(parseAmount('12/16')).toBeNull();
    expect(parseAmount('0.01%')).toBeNull();
  });
  it('picks the year for month/day dates, including across New Year', () => {
    expect(isoFromMonthDay('11/06', '2026-12-08')).toBe('2026-11-06');
    expect(isoFromMonthDay('12/31', '2027-01-08')).toBe('2026-12-31');
    expect(isoFromMonthDay('01/02', '2027-01-08')).toBe('2027-01-02');
  });
  it('groups PDF text into rows by baseline, left to right', () => {
    const item = (x: number, y: number, str: string) => ({ str, transform: [1, 0, 0, 1, x, y] });
    const r = groupRows([item(373, 558.2, '$11.33'), item(38, 558, '11/06'), item(74, 557, 'TESLA'), item(38, 545, '11/07'), item(10, 545, ' ')], 3);
    expect(r.map((x) => x.cells.map((c) => c.text))).toEqual([['11/06', 'TESLA', '$11.33'], ['11/07']]);
  });
});

let n = 0;
async function vaultWithAlerts(alerts: Array<[string, string, number, string, string]>) {
  const v = new Vault(new LedgerDB(`st-${++n}`), { ops: 1, mem: 8 * 1024 * 1024 });
  await v.init();
  await v.create('correct horse battery staple');
  for (const [id, raw, cents, date, last4] of alerts) {
    await v.put<Transaction>('transaction', id, { sourceIds: [`gmail:${id}`], issuer: 'X', last4, amountCents: cents, date, rawMerchant: raw, status: 'provisional', flow: 'spending', category: null, categorySource: null, createdAt: 0 });
  }
  const all = async () => (await v.all<Transaction>('transaction')).map((t) => ({ id: t.id, ...t.value }));
  return { v, all };
}

describe('importing a statement', () => {
  const alerts: Array<[string, string, number, string, string]> = [
    ['a1', 'DOLAN UYGH* DOLAN UYGH', 2299, '2026-12-16', '4242'],
    ['a2', 'Target', 1865, '2026-12-17', '4242'],
    ['a3', 'Target', 1865, '2026-12-17', '4242'],
    ['a4', 'HOTEL HOLD', 5000, '2026-12-20', '4242'], // never posted
    ['a5', 'LATE PURCHASE', 700, '2027-01-07', '4242'], // too close to the end to judge
    ['a6', 'Target', 1865, '2026-12-17', '9999'], // another card
    ['a7', 'CORNER CAFE', 995, '2026-12-29', '4242'], // posted two days later
  ];

  it('links lines to the alerts already imported and adds the rest, counting nothing twice', async () => {
    const { v, all } = await vaultWithAlerts(alerts);
    const r = await importStatement(v, parseStatement(capitalOneRows()), 1000);
    expect([r.lines, r.matched, r.added, r.notSpending, r.alreadyImported]).toEqual([9, 4, 4, 1, false]);
    const t = await all();
    expect(t.length).toBe(7 + 5);
    const byId = Object.fromEntries(t.map((x) => [x.id, x]));
    for (const id of ['a1', 'a2', 'a3', 'a7']) {
      expect(byId[id].status).toBe('confirmed');
      expect(byId[id].sourceIds.length).toBe(2);
    }
    expect(byId.a1.rawMerchant).toBe('DOLAN UYGH* DOLAN UYGH');
    expect(byId.a7.date).toBe('2026-12-29');
    expect(byId.a6.status).toBe('provisional');
    const spending = t.filter((x) => x.flow === 'spending' && x.status === 'confirmed').reduce((a, x) => a + x.amountCents, 0);
    expect(spending).toBe(130324);
    expect(t.filter((x) => x.flow === 'payment').length).toBe(1);
    expect(t.filter((x) => x.flow === 'refund').map((x) => x.amountCents)).toEqual([1250]);
  });

  it('importing the same statement again changes nothing', async () => {
    const { v, all } = await vaultWithAlerts(alerts);
    await importStatement(v, parseStatement(capitalOneRows()), 1000);
    const before = JSON.stringify(await all());
    const again = await importStatement(v, parseStatement(capitalOneRows()), 2000);
    expect(again.alreadyImported).toBe(true);
    expect(again.matched).toBe(4);
    expect(JSON.stringify(await all())).toBe(before);
    expect((await listStatements(v)).length).toBe(1);
  });

  it('flags alerts the statement does not contain, except near the end of the period, and can drop them', async () => {
    const { v, all } = await vaultWithAlerts(alerts);
    await importStatement(v, parseStatement(capitalOneRows()), 1000);
    expect((await alertsNotOnStatements(v)).map((t) => t.id)).toEqual(['a4']);
    await dropTransaction(v, 'a4');
    expect(await alertsNotOnStatements(v)).toEqual([]);
    expect((await all()).find((t) => t.id === 'a4')!.status).toBe('dropped');
  });

  it('new lines get merchant names and categories', async () => {
    const { v, all } = await vaultWithAlerts([]);
    await importStatement(v, parseStatement(capitalOneRows()), 1000);
    const t = await all();
    const cafe = t.find((x) => x.rawMerchant.includes('CORNER CAFE'))!;
    expect([cafe.merchantName, cafe.category, cafe.status]).toEqual(['Corner Cafe Anytown', 'dining', 'confirmed']);
    expect(t.find((x) => x.rawMerchant.includes('AMAZON'))!.category).toBe('shopping');
  });

  it('a checking statement matches by account, and transfers can be counted as spending', async () => {
    const { v, all } = await vaultWithAlerts([['c1', 'PRIME VIDEO TVOD', 499, '2026-12-16', '9876']]);
    const r = await importStatement(v, parseStatement(chaseRows()), 1000);
    expect([r.matched, r.added, r.notSpending]).toEqual([1, 3, 4]);
    const zelle = (await all()).find((t) => t.rawMerchant.startsWith('Zelle'))!;
    expect(zelle.flow).toBe('transfer');
    await setCountsAsSpending(v, zelle.id, true);
    expect((await all()).find((t) => t.id === zelle.id)!.flow).toBe('spending');
  });

  it('refuses a statement whose totals do not add up', async () => {
    const { v, all } = await vaultWithAlerts([]);
    const rows = capitalOneRows().filter((r) => !r.cells.some((c) => c.text.includes('GREEN GROCER')));
    await expect(importStatement(v, parseStatement(rows))).rejects.toThrow('totals check');
    expect(await all()).toEqual([]);
  });
});
