/**
 * Decides a category for each purchase. The order is fixed, and it stops at the first answer:
 *   1. a rule you made for the merchant
 *   2. the bundled merchant list
 *   3. a give-away word in the name
 *   4. an answer the optional AI gave earlier for that merchant, if the user has turned it on
 * Anything left goes to the review queue. Nothing here uses the network.
 *
 * A category picked for one purchase with "Always use this" switched off stays with that one
 * purchase. It is not treated as a hint about the merchant, because you said it was a one-off.
 */
import type { Transaction } from '../ingest/sync';
import type { Vault } from '../store/vault';
import { isCategory } from './categories';
import { directoryCategory, hintCategory } from './directory';
import { merchantKey, merchantName } from './normalize';

export type CategorySource = 'user' | 'rule' | 'directory' | 'hint' | 'ai';

export interface Rule {
  merchantKey: string;
  category: string;
  createdAt: number;
}

export interface Decision {
  category: string | null;
  source: CategorySource | null;
}

export function decide(key: string, rules: Map<string, string>, aiAnswers?: Map<string, string | null>): Decision {
  // A rule covers its merchant and longer descriptions of it: "target" also covers "target t fairfax".
  const words = key.split(' ');
  for (let n = words.length; n >= 1; n--) {
    const rule = rules.get(words.slice(0, n).join(' '));
    if (rule) return { category: rule, source: 'rule' };
  }
  const listed = directoryCategory(key);
  if (listed) return { category: listed, source: 'directory' };
  const hinted = hintCategory(key);
  if (hinted) return { category: hinted, source: 'hint' };
  const ai = aiAnswers?.get(key);
  if (ai) return { category: ai, source: 'ai' };
  return { category: null, source: null };
}

async function load(vault: Vault) {
  const txns = await vault.all<Transaction>('transaction');
  const rules = new Map((await vault.all<Rule>('rule')).map((r) => [r.value.merchantKey, r.value.category]));
  const aiAnswers = new Map((await vault.all<{ category: string | null }>('ai_answer')).map((a) => [a.id, a.value.category]));
  return { txns, rules, aiAnswers };
}

/**
 * Fills in the merchant key, name and category on every purchase that lacks them.
 * A category you chose by hand is never changed. Returns how many purchases were updated.
 */
export async function classifyAll(vault: Vault): Promise<number> {
  const { txns, rules, aiAnswers } = await load(vault);
  let changed = 0;
  for (const t of txns) {
    const v = t.value;
    const key = v.merchantKey ?? merchantKey(v.rawMerchant);
    const next: Transaction = { ...v, merchantKey: key, merchantName: v.merchantName ?? merchantName(key) };
    if (v.categorySource !== 'user') {
      const d = decide(key, rules, aiAnswers);
      // Keep an earlier automatic answer unless something more specific now applies.
      if (d.category && (d.category !== v.category || d.source !== v.categorySource)) {
        next.category = d.category;
        next.categorySource = d.source;
      }
    }
    if (next.merchantKey !== v.merchantKey || next.merchantName !== v.merchantName || next.category !== v.category || next.categorySource !== v.categorySource) {
      await vault.put('transaction', t.id, next);
      changed++;
    }
  }
  return changed;
}

/**
 * Records your choice for one purchase. With `remember`, it also becomes the rule for that
 * merchant and is applied to its other purchases, except ones you categorized by hand.
 */
export async function setCategory(vault: Vault, txnId: string, category: string, remember: boolean, now: number = Date.now()): Promise<void> {
  if (!isCategory(category)) throw new Error('Unknown category.');
  const txn = await vault.get<Transaction>('transaction', txnId);
  if (!txn) throw new Error('That purchase no longer exists.');
  const key = txn.merchantKey ?? merchantKey(txn.rawMerchant);
  await vault.put<Transaction>('transaction', txnId, { ...txn, merchantKey: key, merchantName: txn.merchantName ?? merchantName(key), category, categorySource: 'user' });
  if (!remember) return;
  await vault.put<Rule>('rule', key, { merchantKey: key, category, createdAt: now });
  for (const other of await vault.all<Transaction>('transaction')) {
    const o = other.value;
    if (other.id === txnId || o.categorySource === 'user') continue;
    const otherKey = o.merchantKey ?? merchantKey(o.rawMerchant);
    if (otherKey !== key && !otherKey.startsWith(`${key} `)) continue;
    await vault.put<Transaction>('transaction', other.id, { ...o, merchantKey: otherKey, merchantName: o.merchantName ?? merchantName(otherKey), category, categorySource: 'rule' });
  }
}

export async function listRules(vault: Vault): Promise<Rule[]> {
  return (await vault.all<Rule>('rule')).map((r) => r.value).sort((a, b) => a.merchantKey.localeCompare(b.merchantKey));
}

/** Removes a rule. Purchases it categorized keep their category until you change them. */
export async function removeRule(vault: Vault, key: string): Promise<void> {
  await vault.remove('rule', key);
}
