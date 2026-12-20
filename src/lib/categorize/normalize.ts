/**
 * Turns the merchant text a bank writes ("SQ *BLUE BOTTLE #1234") into a stable key
 * ("blue bottle") used to recognize the same merchant again, plus a name to show.
 */

/** Payment processors that put their own tag in front of the real merchant. */
const PROCESSORS = new Set(['sq', 'tst', 'paypal', 'pp', 'py', 'sp', 'fs', 'ic', 'dd', 'zsk', 'ctlp', 'cke', 'wpy', 'pos', 'googlepay', 'google', 'in']);
const COMPANY_WORDS = new Set(['llc', 'inc', 'corp', 'co', 'ltd', 'lp', 'llp', 'plc', 'usa']);

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

function splitStar(raw: string): string {
  const star = raw.indexOf('*');
  if (star < 0) return raw;
  const before = raw.slice(0, star).trim();
  const after = raw.slice(star + 1).trim();
  if (!before) return after;
  if (!after) return before;
  if (PROCESSORS.has(squash(before))) return after;
  // "DOLAN UYGH* DOLAN UYGH", "NETFLIX* NETFLIX.COM": the same name twice.
  if (squash(after).startsWith(squash(before)) || squash(before).startsWith(squash(after))) return before.length >= after.length ? before : after;
  // "AMAZON MKTPL*AB12CD3": an order or reference code after the star.
  if (/\d/.test(after) && !/\s/.test(after)) return before;
  return `${before} ${after}`;
}

export function merchantKey(raw: string): string {
  const words = splitStar(raw.slice(0, 120))
    .toLowerCase()
    .replace(/https?:\/\/|www\./g, ' ')
    .replace(/\.(com|net|org|co|io|us)\b/g, ' ')
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, ' ') // phone numbers
    .replace(/#\s*\d+/g, ' ') // store numbers
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9&]+/g, ' ')
    .split(' ')
    .filter(Boolean);
  // Trailing store or reference numbers, and company suffixes, say nothing about who the merchant is.
  while (words.length > 1 && (/^\d+$/.test(words[words.length - 1]) || COMPANY_WORDS.has(words[words.length - 1]))) words.pop();
  return words.join(' ') || raw.trim().toLowerCase();
}

/** A readable name from the key: "h mart fairfax" becomes "H Mart Fairfax". */
export function merchantName(key: string): string {
  return key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
