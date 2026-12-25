import type { Transaction } from '../ingest/sync';
import type { Vault } from '../store/vault';
import { monthBudget, totalSpent } from './calc';
import type { Bill, BudgetPlan, MonthClose, Row } from './model';

export const loadPlan = (vault: Vault) => vault.get<BudgetPlan>('budget', 'plan');
export const savePlan = (vault: Vault, plan: BudgetPlan) => vault.put<BudgetPlan>('budget', 'plan', plan);

export const loadBills = (vault: Vault) => vault.all<Bill>('bill');
export const saveBill = (vault: Vault, bill: Bill) => vault.put<Bill>('bill', bill.merchantKey, bill);
export const removeBill = (vault: Vault, id: string) => vault.remove('bill', id);

export const loadTransactions = (vault: Vault): Promise<Row[]> => vault.all<Transaction>('transaction');

export async function loadCloses(vault: Vault): Promise<Map<string, MonthClose>> {
  return new Map((await vault.all<MonthClose>('month_close')).map((c) => [c.id, c.value]));
}

/** Marks a month as reviewed and keeps its final numbers. */
export async function closeMonth(vault: Vault, plan: BudgetPlan | undefined, txns: Row[], month: string, now: number = Date.now()): Promise<MonthClose> {
  const b = plan ? monthBudget(plan, txns, month) : null;
  const close: MonthClose = { month, closedAt: now, spentCents: totalSpent(txns, month), budgetCents: b ? b.budget + b.carryIn : 0 };
  await vault.put<MonthClose>('month_close', month, close);
  return close;
}

export const reopenMonth = (vault: Vault, month: string) => vault.remove('month_close', month);
