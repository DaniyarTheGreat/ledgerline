import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { billsForMonth, suggestBills, unpaidTotal, type BillSuggestion } from '../lib/budget/bills';
import { budgetFor, monthBudget, safeToSpend, withAmount } from '../lib/budget/calc';
import { addMonths, isoDay, monthOf, type Bill, type BudgetPlan, type BudgetStyle, type MonthClose, type Row } from '../lib/budget/model';
import { monthReview, weekReview } from '../lib/budget/review';
import { closeMonth, loadBills, loadCloses, loadPlan, loadTransactions, removeBill, reopenMonth, saveBill, savePlan } from '../lib/budget/store';
import { CATEGORIES, categoryName } from '../lib/categorize/categories';
import { classifyAll } from '../lib/categorize/classify';
import { merchantKey as toKey } from '../lib/categorize/normalize';
import { errorText, vault } from './shared';

const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const whole = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const monthName = (ym: string) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** "125" or "125.50" to cents; null when it is not an amount. */
function toCents(text: string): number | null {
  const m = /^\$?\s*(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/,/g, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

type Panel = null | 'edit' | 'week' | 'month';

export function Budget() {
  const today = isoDay(new Date());
  const thisMonth = monthOf(today);
  const [txns, setTxns] = useState<Row[] | null>(null);
  const [plan, setPlan] = useState<BudgetPlan | null>(null);
  const [bills, setBills] = useState<Array<{ id: string; value: Bill }>>([]);
  const [closes, setCloses] = useState<Map<string, MonthClose>>(new Map());
  const [month, setMonth] = useState(thisMonth);
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const reload = useCallback(async () => {
    await classifyAll(vault);
    setTxns(await loadTransactions(vault));
    setPlan((await loadPlan(vault)) ?? null);
    setBills(await loadBills(vault));
    setCloses(await loadCloses(vault));
  }, []);
  useEffect(() => void reload(), [reload]);

  if (!txns) return <section className="card"><p className="muted">Loading…</p></section>;

  if (panel === 'edit') {
    return <EditBudget plan={plan} month={thisMonth} onCancel={() => setPanel(null)} onSaved={async (p) => { await savePlan(vault, p); setPanel(null); await reload(); setNote({ ok: true, text: 'Budget saved.' }); }} />;
  }

  const billStatus = billsForMonth(bills, txns, thisMonth, today);
  const upcoming = unpaidTotal(billStatus);
  const safe = plan ? safeToSpend(plan, txns, today, upcoming) : null;
  const view = plan ? monthBudget(plan, txns, month) : null;
  const months = Array.from(new Set([thisMonth, ...txns.map((t) => monthOf(t.value.date))])).sort();
  const at = months.indexOf(month);

  if (panel === 'week') {
    const w = weekReview(txns, today);
    const diff = w.total - w.previousTotal;
    return (
      <section className="card">
        <h2>This week</h2>
        <p className="muted">{shortDay(w.start)} to {shortDay(w.end)}</p>
        <div className="total"><span className="muted">Spent · {w.count} {w.count === 1 ? 'purchase' : 'purchases'}</span><strong>{money(w.total)}</strong></div>
        <p>{w.previousTotal === 0 ? 'Nothing was recorded last week to compare with.' : `${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than the whole of last week (${money(w.previousTotal)}).`}</p>
        {w.topCategories.length > 0 && <h2>Where it went</h2>}
        {w.topCategories.map((c) => <div className="row" key={c.key || 'none'}><span>{categoryName(c.key)}</span><span className="amt">{money(c.cents)}</span></div>)}
        {w.largest.length > 0 && <h2 className="gap">Largest purchases</h2>}
        {w.largest.map((t) => <div className="row" key={t.id}><span>{t.value.merchantName ?? t.value.rawMerchant}<br /><span className="muted">{shortDay(t.value.date)}</span></span><span className="amt">{money(t.value.amountCents)}</span></div>)}
        {w.uncategorized > 0 && <p className="notice gap">{w.uncategorized} {w.uncategorized === 1 ? 'purchase is' : 'purchases are'} waiting for a category under Purchases.</p>}
        {safe && <p className="gap">For the rest of {monthName(thisMonth)}: <strong>{money(safe.left)}</strong> left, about <strong>{whole(safe.perDay)}</strong> a day.</p>}
        <p />
        <button className="secondary" onClick={() => setPanel(null)}>Done</button>
      </section>
    );
  }

  if (panel === 'month') {
    const r = monthReview(plan, txns, month);
    const closed = closes.get(month);
    const diff = r.total - r.previousTotal;
    const canClose = month < thisMonth && r.uncategorized === 0;
    return (
      <section className="card">
        <h2>{monthName(month)} review</h2>
        <div className="total"><span className="muted">Spent · {r.count} purchases</span><strong>{money(r.total)}</strong></div>
        {r.budget !== 0 && <p>{r.total <= r.budget ? `${money(r.budget - r.total)} under` : `${money(r.total - r.budget)} over`} the {money(r.budget)} available.</p>}
        <p>{r.previousTotal === 0 ? `Nothing recorded for ${monthName(addMonths(month, -1))} to compare with.` : `${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${monthName(addMonths(month, -1))} (${money(r.previousTotal)}).`}</p>
        {r.over.length > 0 && <h2>Over budget</h2>}
        {r.over.map((l) => <div className="row" key={l.category}><span>{categoryName(l.category)}</span><span className="amt over">{money(-l.left)} over</span></div>)}
        {plan?.style === 'envelopes' && r.over.length > 0 && <p className="muted">With envelopes, these amounts come off the same categories next month.</p>}
        {r.topMerchants.length > 0 && <h2 className="gap">Top merchants</h2>}
        {r.topMerchants.map((m) => <div className="row" key={m.key}><span>{m.key}</span><span className="amt">{money(m.cents)}</span></div>)}
        <p />
        {closed ? (
          <>
            <p className="okline">Closed on {new Date(closed.closedAt).toLocaleDateString()}.</p>
            <button className="secondary" onClick={async () => { await reopenMonth(vault, month); await reload(); }}>Reopen this month</button>
          </>
        ) : month >= thisMonth ? (
          <p className="muted">You can close this month once it has ended.</p>
        ) : (
          <>
            {r.uncategorized > 0 && <p className="notice">{r.uncategorized} {r.uncategorized === 1 ? 'purchase' : 'purchases'} in this month still {r.uncategorized === 1 ? 'needs' : 'need'} a category. Sort them under Purchases, then close the month.</p>}
            <button disabled={!canClose} onClick={async () => { await closeMonth(vault, plan ?? undefined, txns, month); await reload(); }}>Close {monthName(month)}</button>
          </>
        )}
        <p />
        <button className="secondary" onClick={() => setPanel(null)}>Done</button>
      </section>
    );
  }

  return (
    <>
      {!plan ? (
        <section className="card">
          <h2>Set a budget</h2>
          <p className="muted">Give each category a monthly amount. Ledgerline then shows what is left and what is safe to spend each day.</p>
          <button onClick={() => setPanel('edit')}>Set up a budget</button>
        </section>
      ) : safe && (
        <section className="card">
          <h2>Safe to spend</h2>
          <div className="total"><span className="muted">Left in {monthName(thisMonth)}</span><strong className={safe.left < 0 ? 'over' : ''}>{money(safe.left)}</strong></div>
          <p>{safe.left > 0 ? <>About <strong>{whole(safe.perDay)}</strong> a day for the {safe.daysLeft} {safe.daysLeft === 1 ? 'day' : 'days'} left.</> : 'You have spent more than this month’s budget.'}</p>
          {safe.upcomingBills > 0 && <p className="muted">This already sets aside {money(safe.upcomingBills)} for bills still to come this month.</p>}
        </section>
      )}

      {note && <p className={note.ok ? 'okline' : 'error'} role="status">{note.text}</p>}

      {plan && view && (
        <section className="card">
          <div className="monthnav">
            <button className="secondary" aria-label="Previous month" disabled={at <= 0} onClick={() => setMonth(months[at - 1])}>‹</button>
            <span>{monthName(month)}{closes.has(month) ? ' · closed' : ''}</span>
            <button className="secondary" aria-label="Next month" disabled={at < 0 || at >= months.length - 1} onClick={() => setMonth(months[at + 1])}>›</button>
          </div>
          {month < plan.startMonth ? (
            <>
              <div className="total"><span className="muted">Spent</span><strong>{money(view.spent)}</strong></div>
              <p className="muted">Your budget starts in {monthName(plan.startMonth)}, so this month has none.</p>
            </>
          ) : (
            <div className="total">
              <span className="muted">{money(view.spent)} of {money(view.budget + view.carryIn)}</span>
              <strong className={view.left < 0 ? 'over' : ''}>{view.left < 0 ? `${money(-view.left)} over` : `${money(view.left)} left`}</strong>
            </div>
          )}
          {view.lines.map((l) => {
            const available = l.budget + l.carryIn;
            return (
              <div className="budgetline" key={l.category || 'none'}>
                <div className="row">
                  <span>{categoryName(l.category)}</span>
                  <span className={l.left < 0 && available !== 0 ? 'amt over' : 'amt'}>{available === 0 ? money(l.spent) : l.left < 0 ? `${money(-l.left)} over` : `${money(l.left)} left`}</span>
                </div>
                {available !== 0 ? (
                  <>
                    <progress className={l.left < 0 ? 'over' : ''} max={Math.max(available, 1)} value={Math.min(Math.max(l.spent, 0), Math.max(available, 1))} aria-label={`${categoryName(l.category)} spent`} />
                    <div className="muted small">
                      {money(l.spent)} of {money(available)}
                      {l.carryIn !== 0 && ` (${money(l.budget)} ${l.carryIn > 0 ? 'plus' : 'minus'} ${money(Math.abs(l.carryIn))} carried over)`}
                    </div>
                  </>
                ) : (
                  month >= plan.startMonth && <div className="muted small">No budget set</div>
                )}
              </div>
            );
          })}
          <p />
          <button className="secondary" onClick={() => setPanel('edit')}>Edit budget</button>
        </section>
      )}

      <Bills bills={bills} status={billStatus} txns={txns} onChange={reload} monthLabel={monthName(thisMonth)} />

      <section className="card stack">
        <h2>Reviews</h2>
        <button className="secondary" onClick={() => setPanel('week')}>This week</button>
        <button className="secondary" onClick={() => setPanel('month')}>{monthName(month)} review{closes.has(month) ? ' (closed)' : ''}</button>
        {month === thisMonth && months.length > 1 && <p className="muted">Use the arrows above to pick an earlier month to review and close.</p>}
      </section>
    </>
  );
}

function EditBudget(props: { plan: BudgetPlan | null; month: string; onCancel: () => void; onSaved: (p: BudgetPlan) => Promise<void> }) {
  const [style, setStyle] = useState<BudgetStyle>(props.plan?.style ?? 'limits');
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(CATEGORIES.map((c) => { const cents = props.plan ? budgetFor(props.plan, c.id, props.month) : 0; return [c.id, cents ? String(cents / 100) : '']; })));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    let plan: BudgetPlan = props.plan ? { ...props.plan, style } : { style, startMonth: props.month, amounts: {} };
    for (const c of CATEGORIES) {
      const text = values[c.id].trim();
      const cents = text === '' ? 0 : toCents(text);
      if (cents === null) return setError(`"${text}" for ${c.name} is not an amount. Use numbers like 250 or 250.50.`);
      const current = props.plan ? budgetFor(props.plan, c.id, props.month) : 0;
      if (cents !== current || (cents > 0 && !plan.amounts[c.id])) plan = withAmount(plan, c.id, props.month, cents);
    }
    setBusy(true);
    try {
      await props.onSaved(plan);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const total = CATEGORIES.reduce((a, c) => a + (toCents(values[c.id] || '0') ?? 0), 0);
  return (
    <form className="card stack" onSubmit={save}>
      <h2>{props.plan ? 'Edit budget' : 'Set up a budget'}</h2>
      <fieldset>
        <legend>How should months connect?</legend>
        <label className="check"><input type="radio" name="style" checked={style === 'limits'} onChange={() => setStyle('limits')} /><span><strong>Fresh each month.</strong> Every month starts with the full amount.</span></label>
        <label className="check"><input type="radio" name="style" checked={style === 'envelopes'} onChange={() => setStyle('envelopes')} /><span><strong>Carry over.</strong> What is left in a category moves to next month, and overspending comes off next month.</span></label>
      </fieldset>
      <p className="muted">Monthly amount for each category. Leave a box empty for no budget. {props.plan ? `Changes apply from ${monthName(props.month)} on; earlier months keep their amounts.` : ''}</p>
      {CATEGORIES.map((c) => (
        <div className="row" key={c.id}>
          <label htmlFor={`b-${c.id}`}>{c.name}</label>
          <input id={`b-${c.id}`} className="amount" type="text" inputMode="decimal" placeholder="0" value={values[c.id]} onChange={(e) => setValues({ ...values, [c.id]: e.target.value })} />
        </div>
      ))}
      <div className="total"><span className="muted">Total per month</span><strong>{money(total)}</strong></div>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save budget'}</button>
      <button type="button" className="secondary" onClick={props.onCancel}>Cancel</button>
    </form>
  );
}

function Bills(props: { bills: Array<{ id: string; value: Bill }>; status: ReturnType<typeof billsForMonth>; txns: Row[]; monthLabel: string; onChange: () => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dayText, setDayText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const suggestions = suggestBills(props.txns, props.bills.map((b) => b.value)).slice(0, 6);

  async function add(b: Bill) {
    await saveBill(vault, b);
    await props.onChange();
  }
  async function addManual(e: FormEvent) {
    e.preventDefault();
    const cents = toCents(amount);
    const day = Number(dayText);
    const key = toKey(name);
    if (!key) return setError('Give the bill a name, ideally the merchant as it appears in Purchases.');
    if (!cents) return setError('Enter the usual amount, like 57.85.');
    if (!Number.isInteger(day) || day < 1 || day > 31) return setError('Enter the day of the month it is usually charged, 1 to 31.');
    setError(null);
    await add({ name: name.trim(), merchantKey: key, amountCents: cents, dayOfMonth: day, createdAt: Date.now() });
    setName(''); setAmount(''); setDayText(''); setAdding(false);
  }
  const fromSuggestion = (s: BillSuggestion): Bill => ({ name: s.name, merchantKey: s.merchantKey, amountCents: s.amountCents, dayOfMonth: s.dayOfMonth, createdAt: Date.now() });

  return (
    <section className="card">
      <h2>Bills in {props.monthLabel}</h2>
      {props.status.length === 0 && <p className="muted">No bills yet. Add the ones that repeat every month so they are set aside before you spend.</p>}
      {props.status.map((s) => (
        <div className="row" key={s.id}>
          <span>
            {s.bill.name}
            <br />
            <span className={s.overdue ? 'error' : 'muted'}>{s.paid ? `Paid ${shortDay(s.paid.date)} · ${money(s.paid.amountCents)}` : s.overdue ? `Expected ${shortDay(s.due)}, not seen yet` : `Due ${shortDay(s.due)}`} · usually {money(s.bill.amountCents)}</span>
          </span>
          <button className="secondary" aria-label={`Remove ${s.bill.name}`} onClick={async () => { await removeBill(vault, s.id); await props.onChange(); }}>Remove</button>
        </div>
      ))}
      {suggestions.length > 0 && (
        <>
          <h2 className="gap">Suggested</h2>
          {suggestions.map((s) => (
            <div className="row" key={s.merchantKey}>
              <span>{s.name}<br /><span className="muted">{money(s.amountCents)} around the {s.dayOfMonth}{nth(s.dayOfMonth)} · {s.reason}</span></span>
              <button className="secondary" aria-label={`Add ${s.name}`} onClick={() => void add(fromSuggestion(s))}>Add</button>
            </div>
          ))}
        </>
      )}
      <p />
      {adding ? (
        <form className="stack" onSubmit={addManual}>
          <div><label htmlFor="bn">Name</label><input id="bn" type="text" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><label htmlFor="ba">Usual amount</label><input id="ba" type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div><label htmlFor="bd">Day of the month</label><input id="bd" type="text" inputMode="numeric" value={dayText} onChange={(e) => setDayText(e.target.value)} /></div>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit">Add bill</button>
          <button type="button" className="secondary" onClick={() => { setAdding(false); setError(null); }}>Cancel</button>
        </form>
      ) : (
        <button className="secondary" onClick={() => setAdding(true)}>Add a bill</button>
      )}
    </section>
  );
}

const nth = (d: number) => (d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th');
