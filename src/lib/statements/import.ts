/**
 * Brings a parsed statement into the vault.
 *
 * A statement line that is the same purchase as an alert already imported is linked to it
 * instead of being added again, so nothing is counted twice. Lines with no alert become new
 * transactions. Importing the same statement twice changes nothing.
 */
import { classifyAll } from '../categorize/classify';
import { merchantKey } from '../categorize/normalize';
import type { SourceRecord, Transaction } from '../ingest/sync';
import type { Vault } from '../store/vault';
import { checksPass } from './index';
import { StatementError, type ParsedStatement, type StatementCheck } from './types';

export interface StatementRecord {
  parserId: string;
  issuer: string;
  product?: string;
  kind: 'card' | 'checking';
  last4: string;
  periodStart: string;
  periodEnd: string;
  importedAt: number;
  lines: number;
  matched: number;
  added: number;
  /** Payments, transfers and income: recorded but not counted as spending. */
  notSpending: number;
  checks: StatementCheck[];
}

export interface ImportResult extends StatementRecord {
  id: string;
  alreadyImported: boolean;
}

/** An alert and a statement line are the same purchase if the amounts are equal and the dates are this close. */
const MATCH_DAYS = 3;
const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const firstWord = (key: string) => key.split(' ')[0];

export const statementId = (s: Pick<ParsedStatement, 'parserId' | 'last4' | 'periodEnd'>) => `${s.parserId}:${s.last4}:${s.periodEnd}`;

export async function importStatement(vault: Vault, st: ParsedStatement, now: number = Date.now()): Promise<ImportResult> {
  if (!checksPass(st)) throw new StatementError('This statement did not pass its own totals check, so it was not imported.');
  const id = statementId(st);
  const existing = await vault.get<StatementRecord>('statement', id);

  const txns = await vault.all<Transaction>('transaction');
  // Alerts for this account that no statement has confirmed yet.
  const open = txns.filter((t) => t.value.last4 === st.last4 && t.value.status === 'provisional' && t.value.flow === 'spending');
  const used = new Set<string>();
  const seenSources = new Set((await vault.all<SourceRecord>('source_record')).map((r) => r.id));

  let matched = 0;
  let added = 0;
  let notSpending = 0;

  for (let i = 0; i < st.lines.length; i++) {
    const line = st.lines[i];
    const sourceId = `stmt:${id}:${i}`;
    if (seenSources.has(sourceId)) continue;

    let target: (typeof open)[number] | undefined;
    if (line.flow === 'spending') {
      const key = merchantKey(line.description);
      const day = dayNumber(line.date);
      const candidates = open
        .filter((t) => !used.has(t.id) && t.value.amountCents === line.amountCents && Math.abs(dayNumber(t.value.date) - day) <= MATCH_DAYS)
        .map((t) => ({ t, gap: Math.abs(dayNumber(t.value.date) - day), sameName: firstWord(t.value.merchantKey ?? merchantKey(t.value.rawMerchant)) === firstWord(key) }))
        // Closest date wins; between equals, the one whose name agrees.
        .sort((a, b) => a.gap - b.gap || Number(b.sameName) - Number(a.sameName));
      target = candidates[0]?.t;
    }

    if (target) {
      used.add(target.id);
      await vault.put<Transaction>('transaction', target.id, { ...target.value, status: 'confirmed', statementId: id, postDate: line.postDate, sourceIds: [...target.value.sourceIds, sourceId] });
      matched++;
    } else {
      await vault.put<Transaction>('transaction', `s:${id}:${i}`, {
        sourceIds: [sourceId],
        issuer: st.issuer,
        product: st.product,
        last4: st.last4,
        amountCents: line.amountCents,
        date: line.date,
        postDate: line.postDate,
        rawMerchant: line.description,
        status: 'confirmed',
        flow: line.flow,
        statementId: id,
        category: null,
        categorySource: null,
        createdAt: now,
      });
      if (line.flow === 'spending' || line.flow === 'refund') added++;
      else notSpending++;
    }
    await vault.put<SourceRecord>('source_record', sourceId, { source: 'statement', externalId: sourceId, receivedAt: now, status: 'parsed', parserId: st.parserId });
  }

  const record: StatementRecord = existing ?? {
    parserId: st.parserId, issuer: st.issuer, product: st.product, kind: st.kind, last4: st.last4,
    periodStart: st.periodStart, periodEnd: st.periodEnd, importedAt: now, lines: st.lines.length,
    matched, added, notSpending, checks: st.checks,
  };
  if (!existing) await vault.put<StatementRecord>('statement', id, record);
  await classifyAll(vault);
  return { ...record, id, alreadyImported: !!existing };
}

export async function listStatements(vault: Vault): Promise<Array<{ id: string; value: StatementRecord }>> {
  return (await vault.all<StatementRecord>('statement')).sort((a, b) => b.value.periodEnd.localeCompare(a.value.periodEnd));
}

/**
 * Alerts dated inside an imported statement's period that the statement does not contain.
 * These are usually holds that were released or charges that were reversed before posting.
 * The last few days of a period are left out, since a late purchase can post on the next statement.
 */
export async function alertsNotOnStatements(vault: Vault): Promise<Array<{ id: string; value: Transaction }>> {
  const statements = await listStatements(vault);
  const txns = await vault.all<Transaction>('transaction');
  return txns
    .filter((t) => t.value.status === 'provisional' && t.value.flow === 'spending')
    .filter((t) => statements.some((s) => s.value.last4 === t.value.last4 && t.value.date >= s.value.periodStart && dayNumber(t.value.date) <= dayNumber(s.value.periodEnd) - MATCH_DAYS))
    .sort((a, b) => b.value.date.localeCompare(a.value.date));
}

export async function dropTransaction(vault: Vault, txnId: string): Promise<void> {
  const t = await vault.get<Transaction>('transaction', txnId);
  if (t) await vault.put<Transaction>('transaction', txnId, { ...t, status: 'dropped' });
}

/** Lets the user decide that a transfer was really spending (rent paid by Zelle), or the reverse. */
export async function setCountsAsSpending(vault: Vault, txnId: string, counts: boolean): Promise<void> {
  const t = await vault.get<Transaction>('transaction', txnId);
  if (t) await vault.put<Transaction>('transaction', txnId, { ...t, flow: counts ? 'spending' : 'transfer' });
}
