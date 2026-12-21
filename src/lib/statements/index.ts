import { capitalOneCardStatement } from './capitalone';
import { chaseCheckingStatement } from './chase';
import { StatementError, type ParsedStatement, type PdfRow, type StatementParser } from './types';

export const STATEMENT_PARSERS: StatementParser[] = [capitalOneCardStatement, chaseCheckingStatement];
export const SUPPORTED = 'Capital One and Discover card statements, and Chase checking statements';

/** Picks the parser that recognizes these rows and runs it. */
export function parseStatement(rows: PdfRow[]): ParsedStatement {
  if (rows.length < 5) throw new StatementError('This PDF has no readable text. Scanned or photographed statements cannot be imported.');
  const parser = STATEMENT_PARSERS.find((p) => p.matches(rows));
  if (!parser) throw new StatementError(`Ledgerline does not recognize this statement. It reads ${SUPPORTED}.`);
  const parsed = parser.parse(rows);
  if (parsed.lines.length === 0) throw new StatementError('No transactions were found in this statement.');
  return parsed;
}

export const checksPass = (s: ParsedStatement) => s.checks.every((c) => c.ok);
