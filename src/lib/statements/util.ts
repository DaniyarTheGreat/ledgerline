import { StatementError, type PdfRow } from './types';

export const rowText = (r: PdfRow, maxX = Infinity, minX = -Infinity) =>
  r.cells.filter((c) => c.x < maxX && c.x >= minX).map((c) => c.text.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');

/** "$1,234.56", "- $1,234.56", "-1,234.56" or "1,234.56" to signed cents; null if it is not an amount. */
export function parseAmount(s: string): number | null {
  const m = /^([-+]?)\s?\$?\s?(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const cents = Number(m[2].replace(/,/g, '')) * 100 + Number(m[3]);
  return m[1] === '-' ? -cents : cents;
}

export const fmt = (cents: number) => `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toFixed(2)}`;

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export function isoFromUs(s: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (!m) throw new StatementError(`Unreadable date "${s}".`);
  return iso(Number(m[3]), Number(m[1]), Number(m[2]));
}

/**
 * Statements print transaction dates as MM/DD with no year. The year is the one that puts the
 * date on or shortly before the statement's end, which handles statements that span New Year.
 */
export function isoFromMonthDay(md: string, periodEnd: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})$/.exec(md.trim());
  if (!m) throw new StatementError(`Unreadable date "${md}".`);
  const endYear = Number(periodEnd.slice(0, 4));
  const candidate = iso(endYear, Number(m[1]), Number(m[2]));
  // A date more than a week past the end of the statement belongs to the year before.
  const limit = new Date(Date.parse(`${periodEnd}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  return candidate > limit ? iso(endYear - 1, Number(m[1]), Number(m[2])) : candidate;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export function isoFromLongDate(s: string): string {
  const m = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(s.trim());
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) + 1 : 0;
  if (!m || !month) throw new StatementError(`Unreadable date "${s}".`);
  return iso(Number(m[3]), month, Number(m[2]));
}
