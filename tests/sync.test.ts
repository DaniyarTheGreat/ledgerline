import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toRawEmail, type GmailMessage } from '../src/lib/ingest/gmail';
import { countFailedAlerts, listTransactions, syncAlerts, type MailSource } from '../src/lib/ingest/sync';
import type { RawEmail } from '../src/lib/ingest/types';
import { LedgerDB } from '../src/lib/store/db';
import { Vault } from '../src/lib/store/vault';

const dir = join(__dirname, 'fixtures', 'alerts');
const fixtures: RawEmail[] = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const TZ = 'America/New_York';
const NOW = Date.UTC(2026, 11, 18, 12);
let n = 0;

async function freshVault() {
  const db = new LedgerDB(`sync-${++n}`);
  const v = new Vault(db, { ops: 1, mem: 8 * 1024 * 1024 });
  await v.init();
  await v.create('correct horse battery staple');
  return { v, db };
}

function mailbox(emails: RawEmail[]) {
  const calls = { list: [] as number[], fetch: [] as string[] };
  const source: MailSource = {
    async listMessageIds(_q, afterMs) {
      calls.list.push(afterMs);
      return emails.filter((e) => e.receivedAt > afterMs).map((e) => e.id);
    },
    async fetchEmail(id) {
      calls.fetch.push(id);
      return emails.find((e) => e.id === id)!;
    },
  };
  return { source, calls };
}

describe('sync', () => {
  it('imports the three real alerts as provisional transactions, newest first', async () => {
    const { v } = await freshVault();
    const { source } = mailbox(fixtures);
    expect(await syncAlerts(v, source, TZ, undefined, NOW)).toEqual({ checked: 3, added: 3, failed: 0, ignored: 0 });
    const txns = await listTransactions(v);
    expect(txns.map((t) => [t.value.date, t.value.rawMerchant, t.value.amountCents, t.value.status])).toEqual([
      ['2026-12-17', 'Target', 1865, 'provisional'],
      ['2026-12-16', 'PRIME VIDEO TVOD', 499, 'provisional'],
      ['2026-12-16', 'DOLAN UYGH* DOLAN UYGH', 2299, 'provisional'],
    ]);
    expect(txns[0].value.sourceIds).toEqual(['gmail:discover-target']);
  });

  it('never imports the same email twice, and only fetches new ones', async () => {
    const { v } = await freshVault();
    const { source, calls } = mailbox(fixtures);
    await syncAlerts(v, source, TZ, undefined, NOW);
    const again = await syncAlerts(v, source, TZ, undefined, NOW + 1000);
    expect(again.added).toBe(0);
    expect(calls.fetch.length).toBe(3);
    expect((await listTransactions(v)).length).toBe(3);
    // The second run asks only for recent mail, with a two-day overlap.
    expect(calls.list[1]).toBe(Math.max(...fixtures.map((f) => f.receivedAt)) - 2 * 24 * 3600 * 1000);
  });

  it('two syncs started at the same moment import each email once', async () => {
    const { v } = await freshVault();
    const { source, calls } = mailbox(fixtures);
    const [a, b] = await Promise.all([syncAlerts(v, source, TZ, undefined, NOW), syncAlerts(v, source, TZ, undefined, NOW)]);
    expect(a.added + 0).toBe(3);
    expect(b).toBe(a);
    expect(calls.fetch.length).toBe(3);
    expect((await listTransactions(v)).length).toBe(3);
  });

  it('picks up a late arrival on the next run', async () => {
    const { v } = await freshVault();
    const emails = fixtures.slice(0, 2);
    const { source } = mailbox(emails);
    await syncAlerts(v, source, TZ, undefined, NOW);
    emails.push(fixtures[2]);
    expect((await syncAlerts(v, source, TZ, undefined, NOW + 1000)).added).toBe(1);
  });

  it('records unreadable and unrelated emails without creating transactions', async () => {
    const { v } = await freshVault();
    const broken = { ...fixtures.find((f) => f.id === 'discover-target')!, id: 'broken', text: 'layout changed' };
    const other = { id: 'newsletter', from: 'News <news@example.com>', subject: 'Hello', receivedAt: NOW - 1000, text: 'hi' };
    const { source, calls } = mailbox([broken, other]);
    expect(await syncAlerts(v, source, TZ, undefined, NOW)).toEqual({ checked: 2, added: 0, failed: 1, ignored: 1 });
    expect(await countFailedAlerts(v)).toBe(1);
    await syncAlerts(v, source, TZ, undefined, NOW + 1000);
    expect(calls.fetch.length).toBe(2);
  });

  it('keeps merchants and amounts out of the stored bytes', async () => {
    const { v, db } = await freshVault();
    await syncAlerts(v, mailbox(fixtures).source, TZ, undefined, NOW);
    const dump = JSON.stringify(await db.records.toArray(), (_k, val) => (val instanceof Uint8Array ? new TextDecoder('latin1').decode(val) : val));
    expect(dump).not.toContain('Target');
    expect(dump).not.toContain('PRIME VIDEO');
  });
});

describe('Gmail message decoding', () => {
  const b64url = (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  it('finds headers and nested text and html parts', () => {
    const msg: GmailMessage = {
      id: 'm1',
      internalDate: '1797441967000',
      payload: {
        mimeType: 'multipart/mixed',
        headers: [{ name: 'From', value: 'Chase <no.reply.alerts@chase.com>' }, { name: 'SUBJECT', value: 'Hi' }],
        parts: [{ mimeType: 'multipart/alternative', parts: [
          { mimeType: 'text/plain', body: { data: b64url('plain – text') } },
          { mimeType: 'text/html', body: { data: b64url('<p>html</p>') } },
        ] }],
      },
    };
    expect(toRawEmail(msg)).toEqual({ id: 'm1', from: 'Chase <no.reply.alerts@chase.com>', subject: 'Hi', receivedAt: 1797441967000, text: 'plain – text', html: '<p>html</p>' });
  });
  it('handles a single-part html message and a bare message', () => {
    expect(toRawEmail({ id: 'm2', payload: { mimeType: 'text/html', body: { data: b64url('<b>x</b>') } } }).html).toBe('<b>x</b>');
    expect(toRawEmail({ id: 'm3' })).toMatchObject({ id: 'm3', from: '', receivedAt: 0 });
  });
});
