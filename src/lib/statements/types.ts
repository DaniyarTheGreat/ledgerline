/** One line of text from a PDF page: its cells left to right, each with its horizontal position. */
export interface PdfRow {
  page: number;
  y: number;
  cells: Array<{ x: number; text: string }>;
}

export type Flow = 'spending' | 'refund' | 'payment' | 'transfer' | 'income';

export interface StatementLine {
  /** Date of the purchase where the statement gives one, otherwise the posting date. YYYY-MM-DD. */
  date: string;
  postDate?: string;
  /** Merchant or description text as printed. */
  description: string;
  /** Always positive. `flow` says which way the money went. */
  amountCents: number;
  flow: Flow;
}

/** A self-check the parser ran against totals printed on the statement. */
export interface StatementCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface ParsedStatement {
  parserId: string;
  issuer: string;
  product?: string;
  kind: 'card' | 'checking';
  /** Last four digits that identify the account in alerts. */
  last4: string;
  periodStart: string;
  periodEnd: string;
  lines: StatementLine[];
  checks: StatementCheck[];
}

export interface StatementParser {
  id: string;
  /** True when these rows look like this bank's statement. */
  matches(rows: PdfRow[]): boolean;
  parse(rows: PdfRow[]): ParsedStatement;
}

export class StatementError extends Error {}
