/** The numbers behind the weekly and monthly reviews. */
import { monthBudget, totalSpent, type CategoryLine } from './calc';
import { addMonths, counts, isoDay, monthOf, signed, type BudgetPlan, type Row } from './model';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
/** Monday of the week containing the date. */
export function weekStart(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return addDays(iso, -((d.getDay() + 6) % 7));
}

function topBy<T>(rows: Row[], keyOf: (r: Row) => T, n: number): Array<{ key: T; cents: number }> {
  const sums = new Map<T, number>();
  for (const r of rows) sums.set(keyOf(r), (sums.get(keyOf(r)) ?? 0) + signed(r.value));
  return [...sums.entries()].map(([key, cents]) => ({ key, cents })).sort((a, b) => b.cents - a.cents).slice(0, n);
}

export interface WeekReview {
  start: string;
  end: string;
  total: number;
  count: number;
  /** The whole of the week before, for comparison. */
  previousTotal: number;
  topCategories: Array<{ key: string; cents: number }>;
  largest: Row[];
  /** Purchases from any time still waiting for a category. */
  uncategorized: number;
}

export function weekReview(txns: Row[], today: string): WeekReview {
  const start = weekStart(today);
  const end = addDays(start, 6);
  const prevStart = addDays(start, -7);
  const live = txns.filter((t) => counts(t.value));
  const week = live.filter((t) => t.value.date >= start && t.value.date <= end);
  const prev = live.filter((t) => t.value.date >= prevStart && t.value.date < start);
  return {
    start,
    end,
    total: week.reduce((a, t) => a + signed(t.value), 0),
    count: week.length,
    previousTotal: prev.reduce((a, t) => a + signed(t.value), 0),
    topCategories: topBy(week, (r) => r.value.category ?? '', 3),
    largest: [...week].filter((t) => t.value.flow === 'spending').sort((a, b) => b.value.amountCents - a.value.amountCents).slice(0, 3),
    uncategorized: live.filter((t) => !t.value.category).length,
  };
}

export interface MonthReview {
  month: string;
  total: number;
  count: number;
  previousTotal: number;
  budget: number;
  over: CategoryLine[];
  topMerchants: Array<{ key: string; cents: number }>;
  uncategorized: number;
}

export function monthReview(plan: BudgetPlan | null, txns: Row[], month: string): MonthReview {
  const rows = txns.filter((t) => counts(t.value) && monthOf(t.value.date) === month);
  const b = plan ? monthBudget(plan, txns, month) : null;
  return {
    month,
    total: totalSpent(txns, month),
    count: rows.length,
    previousTotal: totalSpent(txns, addMonths(month, -1)),
    budget: b ? b.budget + b.carryIn : 0,
    over: b ? b.lines.filter((l) => l.budget + l.carryIn !== 0 && l.left < 0).sort((x, y) => x.left - y.left) : [],
    topMerchants: topBy(rows, (r) => r.value.merchantName ?? r.value.rawMerchant, 5),
    uncategorized: rows.filter((t) => !t.value.category).length,
  };
}
