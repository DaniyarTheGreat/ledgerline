import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAlert } from '../src/lib/ingest/parse';
import { dollarsToCents, htmlToText, normalizeText, parse12hTime, parseUsDate, senderAddress } from '../src/lib/ingest/text';
import type { RawEmail } from '../src/lib/ingest/types';

const dir = join(__dirname, 'fixtures', 'alerts');
type Fixture = RawEmail & { expected: Record<string, unknown> };
const fixtures: Fixture[] = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const TZ = 'America/New_York';
const byId = (id: string) => structuredClone(fixtures.find((f) => f.id === id)!);

describe('real alert fixtures', () => {
  it('has the three samples', () => expect(fixtures.length).toBe(3));
  for (const fx of fixtures) {
    it(`parses ${fx.id}`, () => {
      const r = parseAlert(fx, TZ);
      expect(r.status).toBe('parsed');
      if (r.status === 'parsed') expect(r.alert).toMatchObject({ kind: 'purchase', ...fx.expected });
    });
  }
  it('labels issuer and parser', () => {
    const d = parseAlert(byId('discover-target'), TZ);
    const c = parseAlert(byId('chase-debit-prime-video'), TZ);
    expect(d.status === 'parsed' && d.alert.parserId).toBe('capitalone-purchase');
    expect(c.status === 'parsed' && c.alert.issuer).toBe('Chase');
  });
});

describe('edge cases', () => {
  it('trusts the body for the date when the email arrives after midnight UTC', () => {
    const fx = byId('discover-target');
    fx.receivedAt = Date.UTC(2026, 11, 18, 0, 21);
    const r = parseAlert(fx, TZ);
    expect(r.status === 'parsed' && [r.alert.date, r.alert.time, r.alert.timeSource]).toEqual(['2026-12-17', '19:21', 'email_received']);
  });

  it('keeps commas and odd characters in the merchant, and handles thousands', () => {
    const fx = byId('discover-target');
    fx.text = fx.text!.replace('at Target,', 'at SQ *JOE, BOB & SONS, LLC,').replace('$18.65', '$1,234.50');
    const r = parseAlert(fx, TZ);
    expect(r.status === 'parsed' && [r.alert.rawMerchant, r.alert.amountCents]).toEqual(['SQ *JOE, BOB & SONS, LLC', 123450]);
  });

  it('copes with non-breaking spaces and curly quotes in the body', () => {
    const fx = byId('discover-target');
    fx.text = fx.text!.replace('Discover it Card ending', 'Discover\u00A0it Card ending').replace("we're", 'we\u2019re');
    expect(parseAlert(fx, TZ).status).toBe('parsed');
  });

  it('ignores a look-alike sender even with a perfect body', () => {
    const fx = byId('discover-target');
    fx.from = 'Discover by Capital One <capitalone@notification.capitalone.com.evil.example>';
    expect(parseAlert(fx, TZ).status).toBe('ignored');
    fx.from = '"capitalone@notification.capitalone.com" <attacker@evil.example>';
    expect(parseAlert(fx, TZ).status).toBe('ignored');
  });

  it('ignores other mail from the same bank', () => {
    const fx = byId('discover-target');
    fx.subject = 'Your statement is ready';
    expect(parseAlert(fx, TZ).status).toBe('ignored');
  });

  it('reports a failure when a known alert changes shape', () => {
    const fx = byId('chase-debit-prime-video');
    fx.html = fx.html!.replace('Made on', 'Date');
    expect(parseAlert(fx, TZ)).toMatchObject({ status: 'failed', parserId: 'chase-debit-purchase' });
    const d = byId('discover-dolan');
    delete d.text;
    expect(parseAlert(d, TZ)).toMatchObject({ status: 'failed', reason: 'no text part' });
  });

  it('does not hang on a very large hostile body', () => {
    const fx = byId('discover-target');
    fx.text = 'About your ' + 'A ending in 1234 notifying you that on Dec. 1, 2026, at '.repeat(20000);
    const t = Date.now();
    expect(parseAlert(fx, TZ).status).toBe('failed');
    const hostile = ['<'.repeat(300000) + '<td>'.repeat(50000), '<style>'.repeat(80000), '<!--'.repeat(150000), '<script'.repeat(80000), '&#'.repeat(300000)];
    for (const html of hostile) {
      const h = byId('chase-debit-prime-video');
      h.html = html;
      expect(parseAlert(h, TZ).status).toBe('failed');
    }
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe('text helpers', () => {
  it('htmlToText drops styles, scripts, tags and decodes entities', () => {
    const t = normalizeText(htmlToText('<style>p{color:red}</style><script>alert(1)</script><p>Chase&nbsp;Mobile&reg; &amp; <b>more</b> &#36;5</p><!-- x -->'));
    expect(t).toBe('Chase Mobile & more $5');
  });
  it('htmlToText handles unclosed and odd markup', () => {
    expect(normalizeText(htmlToText('a<b>b</b><style>x'))).toBe('a b');
    expect(normalizeText(htmlToText('a<!-- never closed'))).toBe('a');
    expect(normalizeText(htmlToText('<STYLE type="x">p{}</STYLE >one<styled>two</styled><title>t</title>three'))).toBe('one two three');
    expect(normalizeText(htmlToText('keep <td class="a>b">cell'))).toBe('keep b">cell');
  });
  it('money', () => {
    expect(dollarsToCents('4.99')).toBe(499);
    expect(dollarsToCents('1,234.56')).toBe(123456);
    expect(dollarsToCents('0.07')).toBe(7);
    expect(dollarsToCents('12.3')).toBeNull();
    expect(dollarsToCents('1,23.45')).toBeNull();
  });
  it('dates and times', () => {
    expect(parseUsDate('Dec. 16, 2026')).toBe('2026-12-16');
    expect(parseUsDate('Sept. 5, 2026')).toBe('2026-09-05');
    expect(parseUsDate('May 5, 2026')).toBe('2026-05-05');
    expect(parseUsDate('Feb 30, 2026')).toBeNull();
    expect(parse12hTime('6:56 PM')).toBe('18:56');
    expect(parse12hTime('12:05 AM')).toBe('00:05');
    expect(parse12hTime('12:05 PM')).toBe('12:05');
  });
  it('sender address', () => {
    expect(senderAddress('Chase <no.reply.alerts@chase.com>')).toBe('no.reply.alerts@chase.com');
    expect(senderAddress('No.Reply@Chase.com')).toBe('no.reply@chase.com');
    expect(senderAddress('nonsense')).toBe('');
  });
});
