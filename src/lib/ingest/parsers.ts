import type { ParserConfig } from './types';

const MONEY = String.raw`\$(?<amount>[\d,]{1,12}\.\d{2})`;
const DATE = String.raw`(?<date>[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})`;

/**
 * Capital One's purchase alert. Discover cards are issued by Capital One and use this
 * same template; the product name ("Discover it Card") is captured from the body.
 * The email states a date but no time.
 */
export const capitalOnePurchase: ParserConfig = {
  id: 'capitalone-purchase',
  version: 1,
  issuer: 'Capital One',
  senders: ['capitalone@notification.capitalone.com'],
  subject: String.raw`^A new transaction was charged to your account$`,
  body: 'text',
  purchaseMarker: 'a pending authorization or purchase in the amount of',
  pattern:
    String.raw`About your (?<product>[^\n]{1,60}?) ending in (?<last4>\d{4})\b.{0,80}?notifying you that on ${DATE}, at (?<merchant>.{1,80}?), a pending authorization or purchase in the amount of ${MONEY} was placed or charged`,
};

/** Chase's debit card alert. HTML only, and it states the time in Eastern Time. */
export const chaseDebitPurchase: ParserConfig = {
  id: 'chase-debit-purchase',
  version: 1,
  issuer: 'Chase',
  senders: ['no.reply.alerts@chase.com'],
  subject: String.raw`^Your debit card transaction of \$[\d,]+\.\d{2} `,
  body: 'html',
  purchaseMarker: 'You made a debit card transaction of',
  pattern:
    String.raw`Account ending in \(\.\.\.(?<last4>\d{4})\) Made on ${DATE} at (?<time>\d{1,2}:\d{2} [AP]M) [A-Z]{2,4} Description (?<merchant>.{1,80}?) Amount ${MONEY}`,
};

export const PARSERS: ParserConfig[] = [capitalOnePurchase, chaseDebitPurchase];
