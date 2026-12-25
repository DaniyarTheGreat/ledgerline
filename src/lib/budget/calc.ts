/** Budget arithmetic. Pure functions over the stored purchases, so every number can be tested. */
import { addMonths, counts, daysInMonth, monthOf, signed, type BudgetPlan, type Row } from './model';

/** Spending per category in one month. Uncategorized purchases are under the empty string. */
export function spentByCategory(txns: Row[], month: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const { value: t } of txns) {
    if (!counts(t) || monthOf(t.date) !== month) continue;
    const c = t.category ?? '';
    out.set(c, (out.get(c) ?? 0) + signed(t));
  }
  return out;
}

export function totalSpent(txns: Row[], month: string): number {
  let sum = 0;
  for (const v of spentByCategory(txns, month).values()) sum += v;
  return sum;
}

/** The amount set for a category in a given month: the latest change at or before that month. */
export function budgetFor(plan: BudgetPlan, category: string, month: string): number {
  if (month < plan.startMonth) return 0;
  let cents = 0;
  let best = '';
  for (const a of plan.amounts[category] ?? []) {
    if (a.from <= month && a.from >= best) {
      best = a.from;
      cents = a.cents;
    }
  }
  return cents;
}

/** Sets a category's amount from `month` on, leaving earlier months as they were. */
export function withAmount(plan: BudgetPlan, category: string, month: string, cents: number): BudgetPlan {
  const kept = (plan.amounts[category] ?? []).filter((a) => a.from < month);
  return { ...plan, amounts: { ...plan.amounts, [category]: [...kept, { from: month, cents }] } };
}

export interface CategoryLine {
  category: string;
  budget: number;
  /** Envelopes only: what earlier months left over (positive) or overspent (negative). */
  carryIn: number;
  spent: number;
  /** budget + carryIn - spent. Negative means over. */
  left: number;
}

export interface MonthBudget {
  month: string;
  lines: CategoryLine[];
  budget: number;
  carryIn: number;
  spent: number;
  left: number;
  /** Spending in categories that have no budget, included in `spent`. */
  unbudgetedSpent: number;
}

export function monthBudget(plan: BudgetPlan, txns: Row[], month: string): MonthBudget {
  const spentNow = spentByCategory(txns, month);
  const categories = new Set<string>([...Object.keys(plan.amounts), ...spentNow.keys()]);

  // Envelopes: add up what every earlier month of the plan left in each category.
  const carry = new Map<string, number>();
  if (plan.style === 'envelopes') {
    for (let m = plan.startMonth; m < month; m = addMonths(m, 1)) {
      const spentThen = spentByCategory(txns, m);
      for (const c of Object.keys(plan.amounts)) {
        const b = budgetFor(plan, c, m);
        if (b === 0 && !carry.has(c)) continue; // the envelope did not exist yet
        carry.set(c, (carry.get(c) ?? 0) + b - (spentThen.get(c) ?? 0));
      }
    }
  }

  const lines: CategoryLine[] = [];
  let unbudgetedSpent = 0;
  for (const category of categories) {
    const budget = budgetFor(plan, category, month);
    const carryIn = carry.get(category) ?? 0;
    const spent = spentNow.get(category) ?? 0;
    if (budget === 0 && carryIn === 0) {
      unbudgetedSpent += spent;
      if (spent === 0) continue;
    }
    lines.push({ category, budget, carryIn, spent, left: budget + carryIn - spent });
  }
  // Budgeted categories first, biggest budget first; then the unbudgeted ones by spending.
  lines.sort((a, b) => Number(b.budget + b.carryIn !== 0) - Number(a.budget + a.carryIn !== 0) || b.budget - a.budget || b.spent - a.spent);

  const sum = (f: (l: CategoryLine) => number) => lines.reduce((a, l) => a + f(l), 0);
  const budget = sum((l) => l.budget);
  const carryIn = sum((l) => l.carryIn);
  const spent = sum((l) => l.spent);
  return { month, lines, budget, carryIn, spent, left: budget + carryIn - spent, unbudgetedSpent };
}

export interface SafeToSpend {
  /** What is left this month after spending so far and after the bills still to come. */
  left: number;
  perDay: number;
  daysLeft: number;
  upcomingBills: number;
}

/** `today` is a local date, YYYY-MM-DD. `upcomingBills` is the total of this month's bills not yet paid. */
export function safeToSpend(plan: BudgetPlan, txns: Row[], today: string, upcomingBills: number): SafeToSpend {
  const month = monthOf(today);
  const b = monthBudget(plan, txns, month);
  const daysLeft = daysInMonth(month) - Number(today.slice(8, 10)) + 1;
  const left = b.left - upcomingBills;
  return { left, perDay: left > 0 ? Math.floor(left / daysLeft) : 0, daysLeft, upcomingBills };
}
