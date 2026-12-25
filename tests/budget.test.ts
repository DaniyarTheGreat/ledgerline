import { describe, expect, it } from 'vitest';
import { billsForMonth, suggestBills, unpaidTotal } from '../src/lib/budget/bills';
import { budgetFor, monthBudget, safeToSpend, spentByCategory, withAmount } from '../src/lib/budget/calc';
import { addMonths, daysInMonth, type Bill, type BudgetPlan, type Row } from '../src/lib/budget/model';
import { monthReview, weekReview, weekStart } from '../src/lib/budget/review';
import type { Transaction } from '../src/lib/ingest/sync';

let seq = 0;
function txn(date: string, cents: number, category: string | null, extra: Partial<Transaction> = {}): Row {
  const key = extra.merchantKey ?? `m${seq}`;
  return { id: `t${++seq}`, value: { sourceIds: [], issuer: 'X', last4: '0000', amountCents: cents, date, rawMerchant: key, merchantKey: key, merchantName: key, status: 'confirmed', flow: 'spending', category, categorySource: category ? 'user' : null, createdAt: 0, ...extra } };
}
const line = (b: ReturnType<typeof monthBudget>, c: string) => b.lines.find((l) => l.category === c)!;

// Three months. Groceries is overspent in October and November; dining is underspent.
const plan = (style: BudgetPlan['style']): BudgetPlan => ({ style, startMonth: '2026-10', amounts: { groceries: [{ from: '2026-10', cents: 40000 }], dining: [{ from: '2026-10', cents: 20000 }] } });
const history: Row[] = [
  txn('2026-10-05', 45000, 'groceries'),
  txn('2026-10-09', 15000, 'dining'),
  txn('2026-11-03', 43000, 'groceries'),
  txn('2026-11-20', 5000, 'dining'),
  txn('2026-11-21', 2500, 'dining', { flow: 'refund' }),
  txn('2026-12-02', 10000, 'groceries'),
  txn('2026-12-03', 6000, 'shopping'),
  // Paying the card must not count as spending again, and neither must a transfer, income or a removed alert.
  txn('2026-11-12', 110577, null, { flow: 'payment' }),
  txn('2026-12-01', 120000, null, { flow: 'transfer' }),
  txn('2026-12-01', 90000, null, { flow: 'income' }),
  txn('2026-12-04', 5000, 'dining', { status: 'dropped' }),
  txn('2026-09-28', 99900, 'groceries'), // before the plan starts
];

describe('month helpers', () => {
  it('steps months across a year end and knows month lengths', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-10', 3)).toBe('2027-01');
    expect([daysInMonth('2026-02'), daysInMonth('2028-02'), daysInMonth('2026-12')]).toEqual([28, 29, 31]);
  });
});

describe('spending', () => {
  it('counts purchases, nets refunds, and ignores card payments, transfers, income and removed alerts', () => {
    expect(Object.fromEntries(spentByCategory(history, '2026-11'))).toEqual({ groceries: 43000, dining: 2500 });
    expect(Object.fromEntries(spentByCategory(history, '2026-12'))).toEqual({ groceries: 10000, shopping: 6000 });
  });
});

describe('limits style', () => {
  it('starts every month fresh', () => {
    const dec = monthBudget(plan('limits'), history, '2026-12');
    expect(line(dec, 'groceries')).toEqual({ category: 'groceries', budget: 40000, carryIn: 0, spent: 10000, left: 30000 });
    expect(line(dec, 'dining').left).toBe(20000);
    expect([dec.budget, dec.carryIn, dec.spent, dec.left, dec.unbudgetedSpent]).toEqual([60000, 0, 16000, 44000, 6000]);
  });
});

describe('envelope style over three months', () => {
  const p = plan('envelopes');
  it('October has nothing carried in, even with spending before the plan began', () => {
    const oct = monthBudget(p, history, '2026-10');
    expect(line(oct, 'groceries')).toMatchObject({ carryIn: 0, spent: 45000, left: -5000 });
    expect(line(oct, 'dining')).toMatchObject({ carryIn: 0, left: 5000 });
  });
  it('November starts with the October overspend taken off and the leftover added', () => {
    const nov = monthBudget(p, history, '2026-11');
    expect(line(nov, 'groceries')).toMatchObject({ budget: 40000, carryIn: -5000, spent: 43000, left: -8000 });
    expect(line(nov, 'dining')).toMatchObject({ carryIn: 5000, spent: 2500, left: 22500 });
  });
  it('December carries the running total from both earlier months', () => {
    const dec = monthBudget(p, history, '2026-12');
    expect(line(dec, 'groceries')).toMatchObject({ carryIn: -8000, spent: 10000, left: 22000 });
    expect(line(dec, 'dining')).toMatchObject({ carryIn: 22500, spent: 0, left: 42500 });
    expect(line(dec, 'shopping')).toMatchObject({ budget: 0, carryIn: 0, spent: 6000, left: -6000 });
    expect([dec.budget, dec.carryIn, dec.spent, dec.left]).toEqual([60000, 14500, 16000, 58500]);
  });
  it('a month with no purchases still carries forward', () => {
    expect(line(monthBudget(p, history, '2027-02'), 'dining')).toMatchObject({ carryIn: 22500 + 20000 + 20000 });
  });
});

describe('changing a budget', () => {
  it('applies from that month on and leaves earlier months alone', () => {
    const p = withAmount(plan('envelopes'), 'groceries', '2026-12', 50000);
    expect([budgetFor(p, 'groceries', '2026-11'), budgetFor(p, 'groceries', '2026-12'), budgetFor(p, 'groceries', '2027-03')]).toEqual([40000, 50000, 50000]);
    expect(budgetFor(p, 'groceries', '2026-09')).toBe(0);
    expect(line(monthBudget(p, history, '2026-12'), 'groceries')).toMatchObject({ budget: 50000, carryIn: -8000, left: 32000 });
    const again = withAmount(p, 'groceries', '2026-12', 45000);
    expect(again.amounts.groceries.length).toBe(2);
    expect(budgetFor(again, 'groceries', '2026-12')).toBe(45000);
  });
  it('a category added later starts its envelope that month, not at the start of the plan', () => {
    const p = withAmount(plan('envelopes'), 'shopping', '2026-12', 10000);
    expect(line(monthBudget(p, history, '2026-12'), 'shopping')).toMatchObject({ budget: 10000, carryIn: 0, left: 4000 });
    expect(line(monthBudget(p, history, '2027-01'), 'shopping')).toMatchObject({ carryIn: 4000 });
  });
});

const bill = (name: string, cents: number, day: number): { id: string; value: Bill } => ({ id: name, value: { name, merchantKey: name, amountCents: cents, dayOfMonth: day, createdAt: 0 } });

describe('bills', () => {
  const bills = [bill('power', 6000, 25), bill('gym', 4500, 31), bill('insurance', 8900, 3)];
  const txns = [txn('2026-11-24', 5785, 'bills', { merchantKey: 'power billpay' }), txn('2026-11-10', 300, 'bills', { merchantKey: 'power' })];
  it('marks a bill paid by a similar charge from that merchant, and the rest upcoming or overdue', () => {
    const s = billsForMonth(bills, txns, '2026-11', '2026-11-26');
    expect(s.map((x) => [x.bill.name, x.due, !!x.paid, x.overdue])).toEqual([
      ['insurance', '2026-11-03', false, true],
      ['power', '2026-11-25', true, false],
      ['gym', '2026-11-30', false, false],
    ]);
    expect(unpaidTotal(s)).toBe(8900 + 4500);
  });
  it('suggests steady monthly charges and bill-like categories, but not everyday merchants or bills already added', () => {
    const h = [
      txn('2026-10-21', 699, 'subscriptions', { merchantKey: 'music' }), txn('2026-11-21', 699, 'subscriptions', { merchantKey: 'music' }),
      txn('2026-10-02', 383, 'transport', { merchantKey: 'corner store' }), txn('2026-10-03', 383, 'transport', { merchantKey: 'corner store' }), txn('2026-11-03', 383, 'transport', { merchantKey: 'corner store' }),
      txn('2026-10-05', 4000, 'groceries', { merchantKey: 'grocer' }), txn('2026-11-06', 9000, 'groceries', { merchantKey: 'grocer' }),
      txn('2026-11-25', 5785, 'bills', { merchantKey: 'power billpay' }),
      txn('2026-11-03', 8905, 'bills', { merchantKey: 'insurance co' }),
    ];
    const s = suggestBills(h, [bill('insurance', 8900, 3).value]);
    expect(s.map((x) => [x.merchantKey, x.amountCents, x.dayOfMonth, x.reason])).toEqual([
      ['power billpay', 5785, 25, 'Categorized as a bill'],
      ['music', 699, 21, 'Charged in 2 different months'],
    ]);
  });
});

describe('safe to spend', () => {
  it('is the budget left this month, less bills still to come, spread over the days remaining', () => {
    const s = safeToSpend(plan('limits'), history, '2026-12-22', 14000);
    expect(s).toEqual({ left: 30000, perDay: 3000, daysLeft: 10, upcomingBills: 14000 });
  });
  it('is zero per day once the month is overspent', () => {
    expect(safeToSpend(plan('limits'), history, '2026-12-31', 50000)).toMatchObject({ left: -6000, perDay: 0, daysLeft: 1 });
  });
});

describe('reviews', () => {
  it('weeks run Monday to Sunday', () => {
    expect([weekStart('2026-12-24'), weekStart('2026-12-21'), weekStart('2026-12-27')]).toEqual(['2026-12-21', '2026-12-21', '2026-12-21']);
  });
  it('weekly review totals this week, compares with last week, and lists the biggest items', () => {
    const t = [txn('2026-12-21', 1000, 'dining'), txn('2026-12-23', 5000, 'shopping'), txn('2026-12-24', 700, null), txn('2026-12-22', 9999, null, { flow: 'payment' }), txn('2026-12-15', 2000, 'dining'), txn('2026-12-13', 4000, 'dining')];
    const w = weekReview(t, '2026-12-24');
    expect([w.start, w.end, w.total, w.count, w.previousTotal, w.uncategorized]).toEqual(['2026-12-21', '2026-12-27', 6700, 3, 2000, 1]);
    expect(w.topCategories).toEqual([{ key: 'shopping', cents: 5000 }, { key: 'dining', cents: 1000 }, { key: '', cents: 700 }]);
    expect(w.largest.map((r) => r.value.amountCents)).toEqual([5000, 1000, 700]);
  });
  it('monthly review compares with the month before and names the categories over budget', () => {
    const r = monthReview(plan('envelopes'), history, '2026-11');
    expect([r.total, r.count, r.previousTotal, r.budget, r.uncategorized]).toEqual([45500, 3, 60000, 60000, 0]);
    expect(r.over.map((l) => [l.category, l.left])).toEqual([['groceries', -8000]]);
    expect(monthReview(null, history, '2026-11')).toMatchObject({ total: 45500, budget: 0, over: [] });
  });
});
