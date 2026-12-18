/** Text clean-up shared by the parsers. Email content is untrusted, so inputs are capped in size. */
const MAX_INPUT = 600_000;
const MAX_TEXT = 20_000;

const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"',
  reg: '', copy: '', trade: '', zwnj: '', zwj: '', hellip: '...', ndash: '-', mdash: '-',
};

/**
 * Reduces HTML to its visible text without rendering it, so nothing in the email is
 * fetched or executed. Only used to find fields; the result is always shown as plain text.
 *
 * The tags are removed in a single forward pass. Each step jumps ahead with indexOf, so the
 * time taken grows in step with the size of the input however the input is crafted.
 */
export function htmlToText(html: string): string {
  const s = html.slice(0, MAX_INPUT);
  const lower = s.toLowerCase();
  const n = s.length;
  const parts: string[] = [];
  let i = 0;
  while (i < n) {
    const lt = s.indexOf('<', i);
    if (lt < 0) {
      parts.push(s.slice(i));
      break;
    }
    parts.push(s.slice(i, lt), ' ');
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    // Elements whose content is never visible text: skip to their closing tag.
    const hidden = /^<(head|style|script|title)(?![a-z0-9])/.exec(lower.slice(lt, lt + 8));
    const from = hidden ? lower.indexOf('</' + hidden[1], lt) : lt;
    const gt = from < 0 ? -1 : s.indexOf('>', from + 1);
    i = gt < 0 ? n : gt + 1;
  }
  return parts
    .join('')
    .replace(/&#(\d{1,7});/g, (_m, d) => safeChar(Number(d)))
    .replace(/&#x([0-9a-f]{1,6});/gi, (_m, h) => safeChar(parseInt(h, 16)))
    .replace(/&([a-z]{2,8});/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

function safeChar(code: number): string {
  return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
}

/** Straightens quotes, turns every kind of space into a plain one, and collapses runs of whitespace. */
export function normalizeText(s: string): string {
  return s
    .slice(0, MAX_INPUT)
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\s\u00A0\u2000-\u200A\u202F\u3000]+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
}

/** "$1,234.56" style digits to whole cents. Returns null if not a plain dollar amount. */
export function dollarsToCents(s: string): number | null {
  const m = /^(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const cents = Number(m[1].replace(/,/g, '')) * 100 + Number(m[2]);
  return Number.isSafeInteger(cents) ? cents : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Dec. 16, 2026", "Dec 16, 2026" or "December 16, 2026" to "2026-12-16". Returns null if not a real date. */
export function parseUsDate(s: string): string | null {
  const m = /^([A-Za-z]{3,9})\.? (\d{1,2}), (\d{4})$/.exec(s.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (!month) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "6:56 PM" to "18:56". */
export function parse12hTime(s: string): string | null {
  const m = /^(\d{1,2}):(\d{2}) ?([AP])M$/i.exec(s.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 1 || h > 12 || min > 59) return null;
  if (m[3].toUpperCase() === 'P' && h !== 12) h += 12;
  if (m[3].toUpperCase() === 'A' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** Clock time of a moment in a given time zone, as HH:MM. */
export function timeInZone(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('hour')}:${get('minute')}`;
}

/** The bare address from a From header such as `Chase <no.reply.alerts@chase.com>`. */
export function senderAddress(from: string): string {
  const m = /<([^<>\s]+@[^<>\s]+)>\s*$/.exec(from) ?? /^\s*([^<>\s]+@[^<>\s]+)\s*$/.exec(from);
  return m ? m[1].toLowerCase() : '';
}
