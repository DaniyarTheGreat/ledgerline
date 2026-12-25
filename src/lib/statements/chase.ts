/**
 * Chase checking statement. Each line is "MM/DD  description  amount  balance", and a long
 * description wraps onto a second line. The running balance lets every line be verified.
 */
import { StatementError, type Flow, type ParsedStatement, type StatementLine, type StatementParser } from './types';
import { fmt, isoFromLongDate, isoFromMonthDay, parseAmount, rowText } from './util';

const PERIOD = /^([A-Z][a-z]+ \d{1,2}, \d{4}) through ([A-Z][a-z]+ \d{1,2}, \d{4})$/;
const CARD_PURCHASE = /^(?:Recurring )?Card Purchase(?: With Pin| Return)? (\d{2}\/\d{2}) (.+?)(?: Card \d{4})?$/;

/** Reference numbers and bank codes that are not part of who was paid. */
function tidy(description: string): string {
  return description
    .replace(/\b(?:PPD|CCD|Web|Tel) ID: ?\w+/gi, ' ')
    .replace(/\b\d{7,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classify(description: string, signed: number): { flow: Flow; merchant: string; purchaseDate?: string } {
  const card = CARD_PURCHASE.exec(description);
  if (card) return { flow: signed > 0 ? 'refund' : 'spending', merchant: card[2].trim(), purchaseDate: card[1] };
  const merchant = tidy(description);
  if (signed > 0) return { flow: 'income', merchant };
  if (/^(Zelle Payment To|Venmo|Cash App|Paypal Inst Xfer|Online Transfer|ATM Withdrawal|Withdrawal)\b/i.test(description)) return { flow: 'transfer', merchant };
  if (/\b(Crcardpmt|Card Pymt|Mobile Pymt|Epay|Autopay|Credit Crd|Online Pmt|Card Payment|Payment To Chase Card)\b/i.test(description)) return { flow: 'payment', merchant };
  return { flow: 'spending', merchant };
}

export const chaseCheckingStatement: StatementParser = {
  id: 'chase-checking-statement',

  matches(rows) {
    const all = rows.map((r) => rowText(r));
    return all.some((t) => /JPMorgan Chase Bank/i.test(t)) && all.some((t) => t === 'TRANSACTION DETAIL') && all.some((t) => /^CHECKING SUMMARY\b/.test(t) || /Checking$/.test(t));
  },

  parse(rows): ParsedStatement {
    let period: RegExpExecArray | null = null;
    let account: string | null = null;
    let product: string | undefined;
    let begin: number | null = null;
    let end: number | null = null;
    for (const r of rows) {
      const t = rowText(r);
      period ??= PERIOD.exec(t);
      account ??= /^Account Number: ?(\d{6,})$/.exec(t)?.[1] ?? null;
      if (!product && /^Chase .{0,40}Checking$/.test(t)) product = t;
      const bal = /^(Beginning|Ending) Balance \$?([\d,]+\.\d{2})$/.exec(t);
      if (bal && bal[1] === 'Beginning') begin ??= parseAmount(bal[2]);
      if (bal && bal[1] === 'Ending') end ??= parseAmount(bal[2]);
    }
    if (!period || !account) throw new StatementError('Could not find the account and statement dates.');
    if (begin === null || end === null) throw new StatementError('Could not find the beginning and ending balance.');
    const periodStart = isoFromLongDate(period[1]);
    const periodEnd = isoFromLongDate(period[2]);

    const lines: StatementLine[] = [];
    let inDetail = false;
    let balance = begin;
    let balanceOk = true;
    let badRow = '';
    let last: { line: StatementLine; raw: string; signed: number; posted: string; page: number; y: number } | null = null;

    const apply = (entry: NonNullable<typeof last>) => {
      const c = classify(entry.raw, entry.signed);
      entry.line.description = c.merchant;
      entry.line.flow = c.flow;
      if (c.purchaseDate) {
        entry.line.postDate = entry.posted;
        // A purchase is never dated after the day it posted; "12/30" posting on "01/02" is the year before.
        const d = isoFromMonthDay(c.purchaseDate, periodEnd);
        entry.line.date = d > entry.posted ? `${Number(d.slice(0, 4)) - 1}${d.slice(4)}` : d;
      }
    };

    for (const r of rows) {
      const t = rowText(r);
      if (t === 'TRANSACTION DETAIL') { inDetail = true; continue; }
      if (/^\*end\*transaction ?detail/i.test(t)) { inDetail = false; last = null; continue; }
      if (!inDetail || !t) continue;

      const cells = r.cells.filter((c) => c.text.trim());
      const date = /^\d{2}\/\d{2}$/.test(cells[0]?.text.trim() ?? '') && cells[0].x < 70 ? cells[0].text.trim() : null;
      const amount = cells.length >= 3 ? parseAmount(cells[cells.length - 2].text) : null;
      const running = cells.length >= 3 ? parseAmount(cells[cells.length - 1].text) : null;
      if (date && amount !== null && running !== null) {
        const raw = cells.slice(1, -2).map((c) => c.text.trim()).join(' ').replace(/\s+/g, ' ');
        balance += amount;
        if (balance !== running && balanceOk) { balanceOk = false; badRow = `${date} ${raw}`; }
        const posted = isoFromMonthDay(date, periodEnd);
        const line: StatementLine = { date: posted, description: raw, amountCents: Math.abs(amount), flow: 'spending' };
        last = { line, raw, signed: amount, posted, page: r.page, y: r.y };
        apply(last);
        lines.push(line);
      } else if (!date && last && last.page === r.page && last.y - r.y < 16 && cells.every((c) => c.x >= 70 && c.x < 420) && !/^(Beginning|Ending) Balance/.test(t)) {
        last.raw = `${last.raw} ${t}`;
        apply(last);
        last = null;
      } else {
        last = null;
      }
    }

    return {
      parserId: this.id,
      issuer: 'Chase',
      product,
      kind: 'checking',
      last4: account.slice(-4),
      periodStart,
      periodEnd,
      lines,
      checks: [
        { name: 'Running balance', ok: balanceOk, detail: balanceOk ? 'Every line matches the balance printed beside it.' : `The balance stops matching at "${badRow}".` },
        { name: 'Ending balance', ok: balance === end, detail: `Lines lead to ${fmt(balance)}; the statement says ${fmt(end)}.` },
      ],
    };
  },
};
