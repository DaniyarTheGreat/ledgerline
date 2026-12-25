/** Recurring bills: which are paid this month, which are still to come, and suggestions from history. */
import { counts, daysInMonth, monthOf, type Bill, type Row } from './model';

const matchesBill = (key: string | undefined, bill: Bill) => !!key && (key === bill.merchantKey || key.startsWith(`${bill.merchantKey} `));

export interface BillStatus {
  id: string;
  bill: Bill;
  /** The date it falls due this month; a day past the month's end moves to its last day. */
  due: string;
  paid: { date: string; amountCents: number } | null;
  overdue: boolean;
}

/**
 * A bill counts as paid when the month has a purchase from that merchant for roughly the bill's
 * amount (within 30%), so a slightly different utility bill still matches but a small unrelated
 * charge from the same company does not.
 */
export function billsForMonth(bills: Array<{ id: string; value: Bill }>, txns: Row[], month: string, today: string): BillStatus[] {
  const inMonth = txns.filter((t) => counts(t.value) && t.value.flow === 'spending' && monthOf(t.value.date) === month);
  const used = new Set<string>();
  return bills
    .map(({ id, value: bill }) => {
      const day = Math.min(bill.dayOfMonth, daysInMonth(month));
      const due = `${month}-${String(day).padStart(2, '0')}`;
      const hit = inMonth.find((t) => !used.has(t.id) && matchesBill(t.value.merchantKey, bill) && Math.abs(t.value.amountCents - bill.amountCents) <= bill.amountCents * 0.3);
      if (hit) used.add(hit.id);
      return { id, bill, due, paid: hit ? { date: hit.value.date, amountCents: hit.value.amountCents } : null, overdue: !hit && due < today };
    })
    .sort((a, b) => a.due.localeCompare(b.due));
}

export const unpaidTotal = (statuses: BillStatus[]) => statuses.filter((s) => !s.paid).reduce((a, s) => a + s.bill.amountCents, 0);

export interface BillSuggestion {
  merchantKey: string;
  name: string;
  amountCents: number;
  dayOfMonth: number;
  /** Why it is suggested, for the user. */
  reason: string;
}

/**
 * Suggests bills the user has not added: merchants charged about the same amount once a month in
 * two or more months, and anything categorized as a bill or subscription. Suggestions only; a
 * bill exists once the user adds it.
 */
export function suggestBills(txns: Row[], existing: Bill[]): BillSuggestion[] {
  const groups = new Map<string, Row[]>();
  for (const t of txns) {
    const key = t.value.merchantKey;
    if (!key || !counts(t.value) || t.value.flow !== 'spending') continue;
    if (existing.some((b) => matchesBill(key, b))) continue;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(t);
  }
  const out: BillSuggestion[] = [];
  for (const [key, rows] of groups) {
    rows.sort((a, b) => a.value.date.localeCompare(b.value.date));
    const last = rows[rows.length - 1].value;
    const months = new Set(rows.map((r) => monthOf(r.value.date)));
    const amounts = rows.map((r) => r.value.amountCents).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    const steady = amounts.every((a) => Math.abs(a - median) <= median * 0.1);
    const monthly = months.size >= 2 && rows.length <= months.size && steady;
    const billLike = last.category === 'bills' || last.category === 'subscriptions';
    if (!monthly && !billLike) continue;
    out.push({
      merchantKey: key,
      name: last.merchantName ?? key,
      amountCents: last.amountCents,
      dayOfMonth: Number(last.date.slice(8, 10)),
      reason: monthly ? `Charged in ${months.size} different months` : last.category === 'bills' ? 'Categorized as a bill' : 'Categorized as a subscription',
    });
  }
  return out.sort((a, b) => b.amountCents - a.amountCents);
}
