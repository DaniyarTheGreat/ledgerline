/**
 * Turns the merchant text a bank writes ("SQ *BLUE BOTTLE #1234") into a stable key
 * ("blue bottle") used to recognize the same merchant again, plus a name to show.
 */

/** Payment processors that put their own tag in front of the real merchant. */
const PROCESSORS = new Set(['sq', 'tst', 'paypal', 'pp', 'py', 'sp', 'fs', 'ic', 'dd', 'zsk', 'ctlp', 'cke', 'wpy', 'pos', 'googlepay', 'google', 'in', 'fiv', 'par', 'bt', 'clv']);
const COMPANY_WORDS = new Set(['llc', 'inc', 'corp', 'co', 'ltd', 'lp', 'llp', 'plc', 'usa']);
const STATES = new Set('al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy'.split(' '));
/** Billing-descriptor filler that says nothing about the merchant. */
const NOISE = new Set(['amzn', 'bill', 'us', 'help', 'www', 'pos', 'purchase']);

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
    .replace(/\.(com|net|org|co|io|us)\b(\/\w+)?/g, ' ')
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, ' ') // phone numbers
    .replace(/#\s*\d+/g, ' ') // store numbers
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9&]+/g, ' ')
    .split(' ')
    .filter(Boolean);
  // A leading terminal or store id ("10011 CAVA ..."), and Shopify's "SP " tag when it has no star.
  if (words.length > 1 && /^\d{4,}$/.test(words[0])) words.shift();
  if (words.length > 2 && words[0] === 'sp') words.shift();
  // Store numbers and reference codes: any later word containing a digit ("t 1341", "0745", "40392").
  const kept = words.filter((w, i) => i === 0 || !/\d/.test(w));
  // Statements end the description with the merchant's state ("... FAIRFAX VA", "... 800-591-3869 MN").
  if (kept.length >= 2 && STATES.has(kept[kept.length - 1]) && /\s[A-Z]{2}\s*$/.test(raw)) kept.pop();
  // Company suffixes and descriptor filler after the first word, and a word repeated twice in a row.
  const clean = kept.filter((w, i) => i === 0 || (!COMPANY_WORDS.has(w) && !NOISE.has(w))).filter((w, i, all) => i === 0 || w !== all[i - 1]);
  return clean.join(' ') || raw.trim().toLowerCase();
}

/** A readable name from the key: "h mart fairfax" becomes "H Mart Fairfax". */
export function merchantName(key: string): string {
  return key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
