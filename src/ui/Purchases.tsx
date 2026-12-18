import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { fetchEmail, gmailAddress, hasToken, listMessageIds, requestToken, type TokenMode } from '../lib/ingest/gmail';
import { countFailedAlerts, listTransactions, syncAlerts, type Transaction } from '../lib/ingest/sync';
import type { Settings } from '../lib/settings';
import { errorText, vault } from './shared';

const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function localMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function Purchases(props: { settings: Settings; onSettings: (patch: Partial<Settings>) => Promise<Settings> }) {
  const { settings } = props;
  const [txns, setTxns] = useState<Array<{ id: string; value: Transaction }> | null>(null);
  const [failed, setFailed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [clientId, setClientId] = useState('');
  const triedSilent = useRef(false);
  const connected = !!settings.gmailAddress;

  const reload = useCallback(async () => {
    setTxns(await listTransactions(vault));
    setFailed(await countFailedAlerts(vault));
  }, []);

  const sync = useCallback(
    async (mode: TokenMode, current: Settings) => {
      triedSilent.current = true;
      setBusy(true);
      if (mode !== 'silent') setNote(null);
      try {
        const t = await requestToken(current.googleClientId, mode, current.gmailAddress || undefined);
        if (!t.ok) {
          // A blocked silent renewal is normal; the Refresh button covers it.
          if (mode !== 'silent') setNote({ ok: false, text: t.reason === 'popup_closed' ? 'Sign-in was closed before it finished.' : t.reason === 'popup_failed_to_open' ? 'The browser blocked the Google sign-in window. Allow pop-ups for this site and try again.' : `Google sign-in did not complete (${t.reason}).` });
          return;
        }
        if (!current.gmailAddress) await props.onSettings({ gmailAddress: await gmailAddress() });
        const r = await syncAlerts(vault, { listMessageIds, fetchEmail }, timeZone(), current.gmailQuery);
        await reload();
        setNote({ ok: true, text: r.added ? `Added ${r.added} new ${r.added === 1 ? 'purchase' : 'purchases'}.` : 'Up to date.' });
      } catch (e) {
        setNote({ ok: false, text: errorText(e) });
      } finally {
        setBusy(false);
      }
    },
    [props, reload],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  // One quiet attempt after unlocking. It works where the browser allows pop-ups without a tap.
  useEffect(() => {
    if (triedSilent.current || !connected || !settings.googleClientId) return;
    triedSilent.current = true;
    void sync(hasToken() ? 'tap' : 'silent', settings);
  }, [connected, settings, sync]);

  async function saveClientId(e: FormEvent) {
    e.preventDefault();
    const id = clientId.trim();
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return setNote({ ok: false, text: 'That does not look like a client ID. It ends in .apps.googleusercontent.com.' });
    setNote(null);
    await props.onSettings({ googleClientId: id });
  }

  const month = localMonth();
  const monthTotal = (txns ?? []).filter((t) => t.value.date.startsWith(month) && t.value.status !== 'dropped').reduce((sum, t) => sum + t.value.amountCents, 0);

  return (
    <section className="card">
      <h2>Purchases</h2>

      {!settings.googleClientId ? (
        <form className="stack" onSubmit={saveClientId}>
          <p className="muted">To read your bank alert emails, paste the Google OAuth client ID. It is stored encrypted on this device.</p>
          <div>
            <label htmlFor="cid">Google client ID</label>
            <input id="cid" type="text" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </div>
          <button type="submit" disabled={!clientId.trim()}>Save</button>
        </form>
      ) : (
        <>
          <div className="total">
            <span className="muted">Spent this month</span>
            <strong>{money(monthTotal)}</strong>
          </div>
          {!connected ? (
            <>
              <p className="muted">
                Connect Gmail to import alerts from <strong>{settings.gmailQuery}</strong>. Ledgerline reads them on this device only; nothing is sent anywhere else.
              </p>
              <button onClick={() => void sync('consent', settings)} disabled={busy}>{busy ? 'Waiting for Google…' : 'Connect Gmail'}</button>
            </>
          ) : (
            <button className="secondary" onClick={() => void sync('tap', settings)} disabled={busy}>{busy ? 'Checking…' : 'Refresh'}</button>
          )}
        </>
      )}

      {note && <p className={note.ok ? 'okline' : 'error'} role="status">{note.text}</p>}
      {failed > 0 && <p className="notice">{failed} alert {failed === 1 ? 'email' : 'emails'} could not be read. The bank may have changed its format.</p>}

      {txns && txns.length > 0 && (
        <div>
          {txns.slice(0, 100).map((t) => (
            <div className="txn" key={t.id}>
              <div>
                <div className="name">{t.value.rawMerchant}</div>
                <div className="muted">
                  {shortDate(t.value.date)} · {t.value.product ?? t.value.issuer} ··{t.value.last4}
                  {t.value.status === 'provisional' ? ' · pending' : ''}
                </div>
              </div>
              <div className="amt">{money(t.value.amountCents)}</div>
            </div>
          ))}
        </div>
      )}
      {txns && txns.length === 0 && connected && <p className="muted">No purchases yet.</p>}
    </section>
  );
}
