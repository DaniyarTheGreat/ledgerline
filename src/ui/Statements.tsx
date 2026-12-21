import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import type { Transaction } from '../lib/ingest/sync';
import { checksPass, parseStatement, SUPPORTED } from '../lib/statements';
import { alertsNotOnStatements, dropTransaction, importStatement, listStatements, statementId, type StatementRecord } from '../lib/statements/import';
import { rowsFromPdf } from '../lib/statements/pdf';
import type { ParsedStatement } from '../lib/statements/types';
import { errorText, vault } from './shared';

const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const account = (s: { product?: string; issuer: string; last4: string }) => `${s.product ?? s.issuer} ··${s.last4}`;
const MAX_BYTES = 25 * 1024 * 1024;

/** Import a statement PDF, see what has been imported, and deal with alerts that never posted. */
export function Statements() {
  const [preview, setPreview] = useState<ParsedStatement | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState<Array<{ id: string; value: StatementRecord }>>([]);
  const [orphans, setOrphans] = useState<Array<{ id: string; value: Transaction }>>([]);
  const [inputKey, setInputKey] = useState(0);

  const reload = useCallback(async () => {
    setDone(await listStatements(vault));
    setOrphans(await alertsNotOnStatements(vault));
  }, []);
  useEffect(() => void reload(), [reload]);

  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setPreview(null);
    setNote(null);
    if (!file) return;
    if (file.size > MAX_BYTES) return setNote({ ok: false, text: 'That file is too large to be a statement.' });
    setBusy(true);
    try {
      // The file is read on this device. It is not uploaded anywhere.
      setPreview(parseStatement(await rowsFromPdf(await file.arrayBuffer())));
    } catch (err) {
      const text = errorText(err);
      setNote({ ok: false, text: /password/i.test(text) ? 'This PDF is password-protected. Save an unprotected copy and try again.' : /Invalid PDF|PDF header/i.test(text) ? 'That file is not a PDF.' : text });
    }
    setBusy(false);
  }

  async function doImport() {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await importStatement(vault, preview);
      setPreview(null);
      setInputKey((k) => k + 1);
      await reload();
      setNote({
        ok: true,
        text: r.alreadyImported
          ? 'This statement was already imported. Nothing changed.'
          : `Imported. ${r.matched} matched purchases you already had, ${r.added} were new, and ${r.notSpending} were payments, transfers or money in.`,
      });
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    }
    setBusy(false);
  }

  const spending = preview?.lines.filter((l) => l.flow === 'spending').reduce((a, l) => a + l.amountCents, 0) ?? 0;
  const already = preview && done.some((d) => d.id === statementId(preview));

  return (
    <>
      <section className="card">
        <h2>Import a statement</h2>
        <p className="muted">
          Choose a PDF statement. It is read on this device and never uploaded. Purchases you already have from alerts are matched, not
          added twice. Ledgerline reads {SUPPORTED}.
        </p>
        <input key={inputKey} type="file" accept="application/pdf,.pdf" aria-label="Statement PDF" onChange={(e) => void choose(e)} disabled={busy} />
        {busy && !preview && <p className="muted">Reading…</p>}
        {note && <p className={note.ok ? 'okline' : 'error'} role="status">{note.text}</p>}

        {preview && (
          <div>
            <dl className="facts">
              <div><dt>Account</dt><dd>{account(preview)}</dd></div>
              <div><dt>Period</dt><dd>{day(preview.periodStart)} to {day(preview.periodEnd)}</dd></div>
              <div><dt>Lines found</dt><dd>{preview.lines.length}</dd></div>
              <div><dt>Purchases</dt><dd>{money(spending)}</dd></div>
            </dl>
            {preview.checks.map((c) => (
              <p key={c.name} className={c.ok ? 'checkline good' : 'checkline bad'}>{c.ok ? '✓' : '✗'} {c.name}: {c.detail}</p>
            ))}
            {!checksPass(preview) && <p className="error">The lines Ledgerline read do not add up to the statement's own totals, so importing is blocked. Nothing was changed.</p>}
            {already && <p className="muted">This statement was imported before. Importing again changes nothing.</p>}
            <p />
            <button onClick={() => void doImport()} disabled={busy || !checksPass(preview)}>{busy ? 'Importing…' : 'Import this statement'}</button>
          </div>
        )}
      </section>

      {orphans.length > 0 && (
        <section className="card">
          <h2>Alerts that never posted ({orphans.length})</h2>
          <p className="muted">These came from alert emails, but the statement covering their date does not include them. They are usually holds or cancelled charges. Remove the ones that did not happen.</p>
          {orphans.map((t) => (
            <div className="row" key={t.id}>
              <span>
                {t.value.merchantName || t.value.rawMerchant}
                <br />
                <span className="muted">{day(t.value.date)} · {money(t.value.amountCents)} · ··{t.value.last4}</span>
              </span>
              <button className="secondary" onClick={() => void dropTransaction(vault, t.id).then(reload)}>Remove</button>
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <h2>Imported statements</h2>
        {done.length === 0 && <p className="muted">None yet.</p>}
        {done.map((d) => (
          <div className="row" key={d.id}>
            <span>
              {account(d.value)}
              <br />
              <span className="muted">{day(d.value.periodStart)} to {day(d.value.periodEnd)} · {d.value.matched} matched, {d.value.added} new, {d.value.notSpending} other</span>
            </span>
          </div>
        ))}
      </section>
    </>
  );
}
