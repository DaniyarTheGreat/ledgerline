/** One email as fetched from Gmail, before parsing. Never rendered; treated as untrusted text. */
export interface RawEmail {
  /** Gmail message id. Prevents importing the same email twice. */
  id: string;
  from: string;
  subject: string;
  /** When Gmail received it, in milliseconds since the epoch. */
  receivedAt: number;
  text?: string;
  html?: string;
}

/** What a parser extracts from one alert email. */
export interface ParsedAlert {
  parserId: string;
  parserVersion: number;
  issuer: string;
  kind: 'purchase';
  /** The merchant exactly as the bank wrote it. Normalization happens later. */
  rawMerchant: string;
  /** Whole cents. Never a float. */
  amountCents: number;
  /** Local date of the purchase as the bank stated it, YYYY-MM-DD. */
  date: string;
  /** HH:MM, 24-hour. */
  time?: string;
  /** Where the time came from: the email body, or the moment the email arrived. */
  timeSource?: 'email_body' | 'email_received';
  last4: string;
  product?: string;
}

/**
 * A bank's alert format, described as data. Adding a bank means adding one of these
 * plus fixtures; the engine does not change.
 */
export interface ParserConfig {
  id: string;
  version: number;
  issuer: string;
  /** Exact sender addresses, lower case. Anything else is ignored, which limits forged alerts. */
  senders: string[];
  /** The subject must match this (regular expression source). */
  subject: string;
  /** Which part of the email holds the details. */
  body: 'text' | 'html';
  /** A phrase that must appear in the body for this to count as a purchase alert. */
  purchaseMarker: string;
  /**
   * Regular expression source run against the body after whitespace is collapsed.
   * Named groups: merchant, amount, date, last4; optional product, time.
   */
  pattern: string;
}
