import { PARSERS } from './parsers';
import { dollarsToCents, htmlToText, normalizeText, parse12hTime, parseUsDate, senderAddress, timeInZone } from './text';
import type { ParsedAlert, ParserConfig, RawEmail } from './types';

export type ParseResult =
  | { status: 'parsed'; alert: ParsedAlert }
  /** No parser claims this sender and subject. Not an alert we know. */
  | { status: 'ignored' }
  /** A known bank's alert that did not match its format. Worth showing the user, since the bank may have changed it. */
  | { status: 'failed'; parserId: string; reason: string };

function claims(config: ParserConfig, email: RawEmail): boolean {
  return config.senders.includes(senderAddress(email.from)) && new RegExp(config.subject).test(normalizeText(email.subject));
}

/**
 * Parses one email with the first parser that claims it.
 * `timeZone` is the user's zone, used only when the bank gives no time and the arrival time stands in.
 */
export function parseAlert(email: RawEmail, timeZone: string, parsers: ParserConfig[] = PARSERS): ParseResult {
  const config = parsers.find((p) => claims(p, email));
  if (!config) return { status: 'ignored' };
  const fail = (reason: string): ParseResult => ({ status: 'failed', parserId: config.id, reason });

  const raw = config.body === 'html' ? (email.html ? htmlToText(email.html) : undefined) : email.text;
  if (!raw) return fail(`no ${config.body} part`);
  const body = normalizeText(raw);
  if (!body.includes(config.purchaseMarker)) return fail('purchase marker not found');

  const g = new RegExp(config.pattern).exec(body)?.groups;
  if (!g) return fail('fields not found');

  const amountCents = dollarsToCents(g.amount);
  const date = parseUsDate(g.date);
  if (amountCents === null || amountCents <= 0) return fail('bad amount');
  if (!date) return fail('bad date');
  const rawMerchant = g.merchant.trim();
  if (!rawMerchant) return fail('empty merchant');

  const stated = g.time ? parse12hTime(g.time) : null;
  return {
    status: 'parsed',
    alert: {
      parserId: config.id,
      parserVersion: config.version,
      issuer: config.issuer,
      kind: 'purchase',
      rawMerchant,
      amountCents,
      date,
      time: stated ?? timeInZone(email.receivedAt, timeZone),
      timeSource: stated ? 'email_body' : 'email_received',
      last4: g.last4,
      ...(g.product ? { product: g.product.trim() } : {}),
    },
  };
}
