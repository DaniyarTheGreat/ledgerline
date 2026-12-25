/**
 * Capital One credit card statement, which is also the Discover card statement.
 * Transactions sit in the left column as "MM/DD  DESCRIPTION  $AMOUNT" under section headings;
 * a long description wraps onto a second line with no date. The right column holds rewards text.
 */
import { StatementError, type Flow, type ParsedStatement, type StatementLine, type StatementParser } from './types';
import { fmt, isoFromMonthDay, isoFromUs, parseAmount, rowText } from './util';

const LEFT = 400;
const PERIOD = /OPEN TO CLOSE DATE: (\d{2}\/\d{2}\/\d{4}) - (\d{2}\/\d{2}\/\d{4})/;
const CARD = /^(.{2,40}?) ending in (\d{4})$/;

export const capitalOneCardStatement: StatementParser = {
  id: 'capitalone-card-statement',

  matches(rows) {
    return rows.some((r) => PERIOD.test(rowText(r))) && rows.some((r) => /Capital One/i.test(rowText(r)));
  },

  parse(rows): ParsedStatement {
    let period: RegExpExecArray | null = null;
    let card: RegExpExecArray | null = null;
    const summary: Record<string, number> = {};
    for (const r of rows) {
      const t = rowText(r, LEFT);
      period ??= PERIOD.exec(t);
      card ??= CARD.exec(t);
      // Summary rows: a label at the left edge and an amount before the right-hand box.
      const label = /^(Previous Balance|Payments and Credits|Transactions|Cash Advances|Fees Charged|Interest Charged|New Balance:?)\b/.exec(rowText(r, 200));
      if (label && !(label[1] in summary)) {
        const amount = parseAmount(rowText(r, 285, 200).replace(/^[-+]\s*/, ''));
        if (amount !== null) summary[label[1].replace(':', '')] = amount;
      }
    }
    if (!period || !card) throw new StatementError('Could not find the card and statement dates.');
    const periodStart = isoFromUs(period[1]);
    const periodEnd = isoFromUs(period[2]);

    const lines: StatementLine[] = [];
    let section: 'credits' | 'purchases' | 'fees' | null = null;
    let last: { line: StatementLine; page: number; y: number } | null = null;
    for (const r of rows) {
      const t = rowText(r, LEFT);
      if (!t) continue;
      if (/: PAYMENTS AND CREDITS$/.test(t)) { section = 'credits'; last = null; continue; }
      if (/: PURCHASES$/.test(t)) { section = 'purchases'; last = null; continue; }
      if (/^Fees and Interest Charged$/.test(t)) { section = 'fees'; last = null; continue; }
      if (/^Interest Charge Calculation$/.test(t)) { section = null; last = null; continue; }
      if (!section) continue;

      const cells = r.cells.filter((c) => c.x < LEFT && c.text.trim());
      const date = /^\d{2}\/\d{2}$/.test(cells[0]?.text.trim() ?? '') ? cells[0].text.trim() : null;
      const amount = cells.length > 1 ? parseAmount(cells[cells.length - 1].text.replace(/^-\s+/, '-')) : null;
      if (date && amount !== null) {
        const description = cells.slice(1, -1).map((c) => c.text.trim()).join(' ').replace(/\s+/g, ' ');
        const magnitude = Math.abs(amount);
        let flow: Flow = 'spending';
        if (section === 'credits') flow = /\b(PYMT|PAYMENT|AUTOPAY)\b/i.test(description) ? 'payment' : 'refund';
        const line: StatementLine = { date: isoFromMonthDay(date, periodEnd), description, amountCents: magnitude, flow };
        lines.push(line);
        last = { line, page: r.page, y: r.y };
      } else if (!date && amount === null && last && last.page === r.page && last.y - r.y < 16 && cells.length === 1 && cells[0].x > 60 && !/^(TRANS\.|DATE|TOTAL )/.test(t)) {
        // The wrapped tail of the description above.
        last.line.description = `${last.line.description} ${t}`;
        last = null;
      } else {
        last = null;
      }
    }

    const sum = (flows: Flow[]) => lines.filter((l) => flows.includes(l.flow)).reduce((a, l) => a + l.amountCents, 0);
    const check = (name: string, got: number, printed: number | undefined) => ({
      name,
      ok: printed !== undefined && got === printed,
      detail: printed === undefined ? 'The statement total was not found.' : `Lines add up to ${fmt(got)}; the statement says ${fmt(printed)}.`,
    });
    const charges = (summary['Transactions'] ?? 0) + (summary['Fees Charged'] ?? 0) + (summary['Interest Charged'] ?? 0);
    return {
      parserId: this.id,
      issuer: 'Capital One',
      product: card[1].trim(),
      kind: 'card',
      last4: card[2],
      periodStart,
      periodEnd,
      lines,
      checks: [
        check('Purchases, fees and interest', sum(['spending']), 'Transactions' in summary ? charges : undefined),
        check('Payments and credits', sum(['payment', 'refund']), summary['Payments and Credits']),
      ],
    };
  },
};
