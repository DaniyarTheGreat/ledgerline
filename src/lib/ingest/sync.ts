/**
 * Turns alert emails into stored records.
 *
 * Two layers, as in the plan: a source record is one thing that arrived and is never
 * changed; a transaction is what the user sees and links to its source records.
 */
import type { Vault } from '../store/vault';
import { classifyAll } from '../categorize/classify';
import { parseAlert } from './parse';
import type { Flow } from '../statements/types';
import type { ParsedAlert, RawEmail } from './types';

export interface SourceRecord {
  source: 'email' | 'statement';
  externalId: string;
  receivedAt: number;
  status: 'parsed' | 'failed' | 'ignored';
  parserId?: string;
  reason?: string;
  subject?: string;
  alert?: ParsedAlert;
}

export interface Transaction {
  sourceIds: string[];
  issuer: string;
  product?: string;
  last4: string;
  amountCents: number;
  date: string;
  time?: string;
  timeSource?: 'email_body' | 'email_received';
  rawMerchant: string;
  /** Stable key for recognizing the same merchant again, and a readable name. Filled in after import. */
  merchantKey?: string;
  merchantName?: string;
  /**
   * provisional: seen in an alert only. confirmed: on a statement. dropped: an alert the user
   * removed because it never appeared on a statement.
   */
  status: 'provisional' | 'confirmed' | 'reconciled' | 'dropped';
  /** Only 'spending' and 'refund' count toward spending totals. */
  flow: Flow;
  /** The statement that confirmed this, and the day it posted, when known. */
  statementId?: string;
  postDate?: string;
  category: string | null;
  categorySource: string | null;
  createdAt: number;
}

export interface SyncState {
  /** Arrival time of the newest email seen. The next sync asks for mail after this, minus a margin. */
  lastReceivedAt: number;
  lastRunAt: number;
}

export interface SyncResult {
  checked: number;
  added: number;
  failed: number;
  ignored: number;
}

/** How Gmail is reached. Passed in so the pipeline can be tested without Google. */
export interface MailSource {
  listMessageIds(query: string, afterMs: number): Promise<string[]>;
  fetchEmail(id: string): Promise<RawEmail>;
}

export const DEFAULT_QUERY = 'label:txn-alerts';
const FIRST_SYNC_DAYS = 60;
const OVERLAP_MS = 2 * 24 * 3600 * 1000;
const sourceId = (gmailId: string) => `gmail:${gmailId}`;

/** A transaction born from an email takes its id from that email, so importing it twice cannot make two. */
const transactionId = (gmailId: string) => `e:${gmailId}`;

const running = new WeakMap<Vault, Promise<SyncResult>>();

/** Imports new alert emails. If a sync is already under way for this vault, joins it instead of starting another. */
export function syncAlerts(vault: Vault, mail: MailSource, timeZone: string, query: string = DEFAULT_QUERY, now: number = Date.now()): Promise<SyncResult> {
  const active = running.get(vault);
  if (active) return active;
  const run = runSync(vault, mail, timeZone, query, now).finally(() => running.delete(vault));
  running.set(vault, run);
  return run;
}

async function runSync(vault: Vault, mail: MailSource, timeZone: string, query: string, now: number): Promise<SyncResult> {
  const state = (await vault.get<SyncState>('sync_state', 'gmail')) ?? { lastReceivedAt: 0, lastRunAt: 0 };
  const after = state.lastReceivedAt ? state.lastReceivedAt - OVERLAP_MS : now - FIRST_SYNC_DAYS * 24 * 3600 * 1000;

  const ids = await mail.listMessageIds(query, after);
  const seen = new Set((await vault.all<SourceRecord>('source_record')).map((r) => r.id));
  const fresh = ids.filter((id) => !seen.has(sourceId(id)));

  const result: SyncResult = { checked: ids.length, added: 0, failed: 0, ignored: 0 };
  let newest = state.lastReceivedAt;

  for (const id of fresh) {
    const email = await mail.fetchEmail(id);
    const parsed = parseAlert(email, timeZone);
    const base = { source: 'email' as const, externalId: id, receivedAt: email.receivedAt };
    newest = Math.max(newest, email.receivedAt);

    if (parsed.status === 'parsed') {
      const a = parsed.alert;
      // The transaction is written first, so a crash between the two writes cannot leave a
      // source record that blocks the email from ever being imported again.
      await vault.put<Transaction>('transaction', transactionId(id), {
        sourceIds: [sourceId(id)],
        issuer: a.issuer,
        product: a.product,
        last4: a.last4,
        amountCents: a.amountCents,
        date: a.date,
        time: a.time,
        timeSource: a.timeSource,
        rawMerchant: a.rawMerchant,
        status: 'provisional',
        flow: 'spending',
        category: null,
        categorySource: null,
        createdAt: now,
      });
      await vault.put<SourceRecord>('source_record', sourceId(id), { ...base, status: 'parsed', parserId: a.parserId, alert: a });
      result.added++;
    } else if (parsed.status === 'failed') {
      await vault.put<SourceRecord>('source_record', sourceId(id), { ...base, status: 'failed', parserId: parsed.parserId, reason: parsed.reason, subject: email.subject.slice(0, 200) });
      result.failed++;
    } else {
      await vault.put<SourceRecord>('source_record', sourceId(id), { ...base, status: 'ignored' });
      result.ignored++;
    }
  }

  await vault.put<SyncState>('sync_state', 'gmail', { lastReceivedAt: newest, lastRunAt: now });
  await classifyAll(vault);
  return result;
}

export async function listTransactions(vault: Vault): Promise<Array<{ id: string; value: Transaction }>> {
  const all = await vault.all<Transaction>('transaction');
  return all.sort((a, b) => (b.value.date + (b.value.time ?? '')).localeCompare(a.value.date + (a.value.time ?? '')));
}

export async function countFailedAlerts(vault: Vault): Promise<number> {
  return (await vault.all<SourceRecord>('source_record')).filter((r) => r.value.status === 'failed').length;
}
