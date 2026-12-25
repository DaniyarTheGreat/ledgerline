import type { Transaction } from '../ingest/sync';

/**
 * limits: each category has a monthly limit; every month starts fresh.
 * envelopes: what is left in a category carries into the next month, and so does overspending.
 */
export type BudgetStyle = 'limits' | 'envelopes';

export interface BudgetPlan {
  style: BudgetStyle;
  /** First month the plan applies to, YYYY-MM. Nothing carries in from before it. */
  startMonth: string;
  /** Per category, the amounts over time. A change applies from its month on; earlier months keep theirs. */
  amounts: Record<string, Array<{ from: string; cents: number }>>;
}

export interface Bill {
  name: string;
  /** Matches purchases whose merchant key is this or starts with it. */
  merchantKey: string;
  amountCents: number;
  /** Usual day of the month, 1 to 31. */
  dayOfMonth: number;
  createdAt: number;
}

export interface MonthClose {
  month: string;
  closedAt: number;
  spentCents: number;
  budgetCents: number;
}

export type Row = { id: string; value: Transaction };

/** Purchases and refunds count; card payments, transfers, money in and removed alerts do not. */
export const counts = (t: Transaction) => t.status !== 'dropped' && (t.flow === 'spending' || t.flow === 'refund');
export const signed = (t: Transaction) => (t.flow === 'refund' ? -t.amountCents : t.amountCents);

export const monthOf = (isoDate: string) => isoDate.slice(0, 7);
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
/** Local calendar date as YYYY-MM-DD. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
