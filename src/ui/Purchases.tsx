import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { CATEGORIES, categoryName } from '../lib/categorize/categories';
import { aiCategorize, pendingMerchants } from '../lib/categorize/ai';
import { classifyAll, setCategory } from '../lib/categorize/classify';
import { fetchEmail, gmailAddress, hasToken, listMessageIds, requestToken, type TokenMode } from '../lib/ingest/gmail';
import { countFailedAlerts, listTransactions, syncAlerts, type Transaction } from '../lib/ingest/sync';
import type { Settings } from '../lib/settings';
import { setCountsAsSpending } from '../lib/statements/import';
import { errorText, vault } from './shared';

const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function localMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const monthName = (ym: string) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

/**
 * Category buttons plus the "remember" switch. Used by the review queue and when editing a purchase.
 * The tapped button lights up for a moment before the choice is saved, so the tap is visibly registered.
 */
function CategoryPicker(props: { current: string | null; merchant: string; onPick: (category: string, remember: boolean) => void }) {
  const [remember, setRemember] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);

  function choose(id: string) {
    if (picked) return;
    setPicked(id);
    setTimeout(() => props.onPick(id, remember), 380);
  }

  return (
    <div>
      <div className="chips">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            className={`chip${c.id === picked ? ' picked' : c.id === props.current && !picked ? ' on' : ''}`}
            disabled={!!picked && c.id !== picked}
            aria-pressed={c.id === (picked ?? props.current)}
            onClick={() => choose(c.id)}
          >
            {c.id === picked ? `✓ ${c.name}` : c.name}
          </button>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={remember} disabled={!!picked} onChange={(e) => setRemember(e.target.checked)} />
        <span>Always use this for {props.merchant}</span>
      </label>
    </div>
  );
}

export function Purchases(props: { settings: Settings; onSettings: (patch: Partial<Settings>) => Promise<Settings> }) {
  const { settings } = props;
  const [txns, setTxns] = useState<Array<{ id: string; value: Transaction }> | null>(null);
  const [failed, setFailed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [clientId, setClientId] = useState('');
  const triedSilent = useRef(false);
  const [month, setMonth] = useState(localMonth);
  const [editing, setEditing] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [showOther, setShowOther] = useState(false);
  const [aiPending, setAiPending] = useState(0);
  const [aiBusy, setAiBusy] = useState(false);
  const aiOn = settings.aiEnabled && !!settings.aiApiKey;
  const connected = !!settings.gmailAddress;

  const reload = useCallback(async () => {
    await classifyAll(vault);
    setTxns(await listTransactions(vault));
    setAiPending((await pendingMerchants(vault)).length);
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
        if (current.aiEnabled && current.aiApiKey) {
          try {
            await aiCategorize(vault, current.aiApiKey);
            await reload();
          } catch {
            /* The review card offers a retry. */
          }
        }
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

  /** Sends the unrecognized merchant names to the AI. Runs only when the user has turned it on. */
  async function askAi(quiet: boolean) {
    if (!aiOn) return;
    setAiBusy(true);
    try {
      const r = await aiCategorize(vault, settings.aiApiKey);
      await reload();
      if (r.asked > 0) setNote({ ok: true, text: `AI sorted ${r.categorized} of ${r.asked} ${r.asked === 1 ? 'merchant' : 'merchants'}.${r.categorized < r.asked ? ' The rest are left for you.' : ''}` });
    } catch (e) {
      if (!quiet) setNote({ ok: false, text: errorText(e) });
    }
    setAiBusy(false);
  }

  async function pick(id: string, category: string, remember: boolean) {
    try {
      const t = (txns ?? []).find((x) => x.id === id);
      await setCategory(vault, id, category, remember);
      setEditing(null);
      await reload();
      if (t) setNote({ ok: true, text: `Saved: ${t.value.merchantName || t.value.rawMerchant} is ${categoryName(category)}${remember ? ', from now on' : ''}.` });
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    }
  }

  // One month on screen at a time. The arrows step through the months that have purchases, plus the current one.
  const all = (txns ?? []).filter((t) => t.value.status !== 'dropped');
  // Purchases and refunds count toward spending. Card payments, transfers and money in do not.
  const live = all.filter((t) => t.value.flow === 'spending' || t.value.flow === 'refund');
  const signed = (t: Transaction) => (t.flow === 'refund' ? -t.amountCents : t.amountCents);
  const months = Array.from(new Set([localMonth(), ...all.map((t) => t.value.date.slice(0, 7))])).sort();
  const at = months.indexOf(month);
  const shown = live.filter((t) => t.value.date.startsWith(month));
  const other = all.filter((t) => t.value.date.startsWith(month) && t.value.flow !== 'spending' && t.value.flow !== 'refund');
  const monthTotal = shown.reduce((sum, t) => sum + signed(t.value), 0);
  const flowLabel = (t: Transaction) => (t.flow === 'payment' ? 'Card payment' : t.flow === 'transfer' ? 'Transfer' : t.flow === 'income' ? 'Money in' : t.flow === 'refund' ? 'Refund' : '');

  async function countAsSpending(id: string, counts: boolean) {
    await setCountsAsSpending(vault, id, counts);
    setEditing(null);
    await reload();
  }
  const name = (t: Transaction) => t.merchantName || t.rawMerchant;

  // Purchases the app could not categorize, from any month. Skipped ones come back next time.
  const queue = live.filter((t) => !t.value.category && !skipped.includes(t.id));
  const waiting = live.filter((t) => !t.value.category).length;
  const next = queue[0];

  const totals = new Map<string, number>();
  for (const t of shown) totals.set(t.value.category ?? '', (totals.get(t.value.category ?? '') ?? 0) + signed(t.value));
  const breakdown = [...totals.entries()].sort((a, b) => b[1] - a[1]);

  if (!settings.googleClientId) {
    return (
      <section className="card">
        <h2>Purchases</h2>
        <form className="stack" onSubmit={saveClientId}>
          <p className="muted">To read your bank alert emails, paste the Google OAuth client ID. It is stored encrypted on this device.</p>
          <div>
            <label htmlFor="cid">Google client ID</label>
            <input id="cid" type="text" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </div>
          {note && <p className={note.ok ? 'okline' : 'error'} role="status">{note.text}</p>}
          <button type="submit" disabled={!clientId.trim()}>Save</button>
        </form>
      </section>
    );
  }

  return (
    <>
      {next && (
        <section className="card">
          <h2>To review ({waiting})</h2>
          <p className="muted">Ledgerline did not recognize this merchant. Pick a category.</p>
          <div className="txn">
            <div>
              <div className="name">{name(next.value)}</div>
              <div className="muted">{shortDate(next.value.date)} · {next.value.rawMerchant}</div>
            </div>
            <div className="amt">{money(next.value.amountCents)}</div>
          </div>
          <CategoryPicker key={next.id} current={null} merchant={name(next.value)} onPick={(c, r) => void pick(next.id, c, r)} />
          {queue.length > 1 && <button className="link" onClick={() => setSkipped([...skipped, next.id])}>Skip for now</button>}
          {aiOn && aiPending > 0 && (
            <button className="secondary gap" disabled={aiBusy} onClick={() => void askAi(false)}>
              {aiBusy ? 'Asking AI…' : `Sort ${aiPending} ${aiPending === 1 ? 'merchant' : 'merchants'} with AI`}
            </button>
          )}
        </section>
      )}

      <section className="card">
        <div className="monthnav">
          <button className="secondary" aria-label="Previous month" disabled={at <= 0} onClick={() => { setMonth(months[at - 1]); setOpenCat(null); }}>‹</button>
          <span>{monthName(month)}</span>
          <button className="secondary" aria-label="Next month" disabled={at < 0 || at >= months.length - 1} onClick={() => { setMonth(months[at + 1]); setOpenCat(null); }}>›</button>
        </div>
        <div className="total">
          <span className="muted">{month === localMonth() ? 'Spent so far' : 'Spent'} · {shown.length} {shown.length === 1 ? 'purchase' : 'purchases'}</span>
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
        {note && <p className={note.ok ? 'okline' : 'error'} role="status">{note.text}</p>}
        {failed > 0 && <p className="notice">{failed} alert {failed === 1 ? 'email' : 'emails'} could not be read. The bank may have changed its format.</p>}
      </section>

      {breakdown.length > 0 && (
        <section className="card">
          <h2>By category</h2>
          {breakdown.map(([id, cents]) => {
            const open = openCat === id;
            const inside = shown.filter((t) => (t.value.category ?? '') === id);
            return (
              <div key={id || 'none'}>
                <button className="rowbtn catbtn" aria-expanded={open} onClick={() => setOpenCat(open ? null : id)}>
                  <span><span className={open ? 'chev open' : 'chev'} aria-hidden="true">›</span>{categoryName(id)} <span className="muted">· {inside.length}</span></span>
                  <span className="amt">{money(cents)}</span>
                </button>
                {open && (
                  <div className="inside">
                    {inside.map((t) => (
                      <div className="txn small" key={t.id}>
                        <div>
                          <div>{name(t.value)}</div>
                          <div className="muted">{shortDate(t.value.date)} · ··{t.value.last4}</div>
                        </div>
                        <div className="amt">{money(signed(t.value))}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className="card">
        <h2>Purchases</h2>
        {shown.map((t) => (
          <div key={t.id}>
            <button className="txn rowbtn" aria-expanded={editing === t.id} onClick={() => setEditing(editing === t.id ? null : t.id)}>
              <div>
                <div className="name">{name(t.value)}</div>
                <div className="muted">
                  {shortDate(t.value.date)} · {t.value.flow === 'refund' ? 'Refund · ' : ''}{categoryName(t.value.category)}{t.value.categorySource === 'ai' ? ' (AI)' : ''} · ··{t.value.last4}
                </div>
              </div>
              <div className="amt">{money(signed(t.value))}</div>
            </button>
            {editing === t.id && (
              <div className="edit">
                <p className="muted">From the bank: {t.value.rawMerchant} · {t.value.product ?? t.value.issuer}</p>
                <CategoryPicker current={t.value.category} merchant={name(t.value)} onPick={(c, r) => void pick(t.id, c, r)} />
                {t.value.flow === 'spending' && <button className="link" onClick={() => void countAsSpending(t.id, false)}>This was a transfer, not spending</button>}
              </div>
            )}
          </div>
        ))}
        {txns && shown.length === 0 && <p className="muted">{connected ? `No purchases in ${monthName(month)}.` : 'Nothing here yet.'}</p>}
      </section>

      {other.length > 0 && (
        <section className="card">
          <button className="rowbtn catbtn" aria-expanded={showOther} onClick={() => setShowOther(!showOther)}>
            <span><span className={showOther ? 'chev open' : 'chev'} aria-hidden="true">›</span>Not counted as spending <span className="muted">· {other.length}</span></span>
          </button>
          {showOther && (
            <div>
              <p className="muted">Card payments, transfers and money coming in, from your statements.</p>
              {other.map((t) => (
                <div className="txn" key={t.id}>
                  <div>
                    <div className="name">{name(t.value)}</div>
                    <div className="muted">{shortDate(t.value.date)} · {flowLabel(t.value)} · ··{t.value.last4}</div>
                    {t.value.flow === 'transfer' && <button className="link" onClick={() => void countAsSpending(t.id, true)}>Count as spending</button>}
                  </div>
                  <div className="amt">{t.value.flow === 'income' ? '+' : ''}{money(t.value.amountCents)}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
