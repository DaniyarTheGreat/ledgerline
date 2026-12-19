import { describe, expect, it } from 'vitest';
import {
  generateDataKey, generateRecoveryKey, unwrapWithPassphrase, unwrapWithPrf, unwrapWithRecoveryKey,
  wrapWithPassphrase, wrapWithPrf, wrapWithRecoveryKey,
} from '../src/lib/crypto/keys';
import { openRecord, sealRecord } from '../src/lib/crypto/records';
import { decodeRecoveryKey, encodeRecoveryKey } from '../src/lib/crypto/recoveryCode';
import { passphraseProblem } from '../src/lib/passphrase';

const FAST = { ops: 1, mem: 8 * 1024 * 1024 };

describe('key wrapping', () => {
  it('passphrase round trip, and a wrong passphrase fails', async () => {
    const dk = await generateDataKey();
    const wrap = await wrapWithPassphrase(dk, 'correct horse battery staple', FAST);
    expect(await unwrapWithPassphrase(wrap, 'correct horse battery staple')).toEqual(dk);
    expect(await unwrapWithPassphrase(wrap, 'correct horse battery stapler')).toBeNull();
  });

  it('works with the real Argon2id settings', async () => {
    const dk = await generateDataKey();
    const wrap = await wrapWithPassphrase(dk, 'a long enough passphrase');
    expect(wrap.mem).toBe(64 * 1024 * 1024);
    expect(await unwrapWithPassphrase(wrap, 'a long enough passphrase')).toEqual(dk);
  });

  it('recovery key round trip through its text form', async () => {
    const dk = await generateDataKey();
    const rk = await generateRecoveryKey();
    const wrap = await wrapWithRecoveryKey(dk, rk);
    const text = encodeRecoveryKey(rk);
    expect(text).toMatch(/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
    expect(await unwrapWithRecoveryKey(wrap, decodeRecoveryKey(text.toLowerCase().replace(/-/g, ' '))!)).toEqual(dk);
    expect(await unwrapWithRecoveryKey(wrap, await generateRecoveryKey())).toBeNull();
  });

  it('passkey PRF round trip', async () => {
    const dk = await generateDataKey();
    const prf = await generateRecoveryKey();
    const wrap = await wrapWithPrf(dk, prf);
    expect(await unwrapWithPrf(wrap, prf)).toEqual(dk);
    expect(await unwrapWithPrf(wrap, await generateRecoveryKey())).toBeNull();
  });

  it('a wrap made for one secret type cannot be opened as another', async () => {
    const dk = await generateDataKey();
    const k = await generateRecoveryKey();
    const wrap = await wrapWithRecoveryKey(dk, k);
    // Same raw key, different label: must fail.
    const s = (await import('../src/lib/crypto/sodium')).getSodium();
    const sodium = await s;
    expect(() => sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, wrap.ct, new TextEncoder().encode('ll1|wrap|passkey'), wrap.nonce, k)).toThrow();
  });
});

describe('recovery code', () => {
  it('rejects wrong lengths and bad characters, forgives look-alikes', () => {
    const text = encodeRecoveryKey(new Uint8Array(32).fill(0));
    expect(decodeRecoveryKey(text.replace(/0/g, 'o'))).toEqual(new Uint8Array(32));
    expect(decodeRecoveryKey('ABCD-EFGH')).toBeNull();
    expect(decodeRecoveryKey(text.slice(0, -1) + 'U')).toBeNull();
  });
});

describe('records', () => {
  it('round trip, and a record moved to another id or table fails', async () => {
    const dk = await generateDataKey();
    const rec = await sealRecord(dk, 'transaction', 't1', { amountCents: 1299, merchant: 'h mart' });
    expect(await openRecord(dk, 'transaction', 't1', rec)).toEqual({ amountCents: 1299, merchant: 'h mart' });
    await expect(openRecord(dk, 'transaction', 't2', rec)).rejects.toThrow();
    await expect(openRecord(dk, 'rule', 't1', rec)).rejects.toThrow();
    await expect(openRecord(await generateDataKey(), 'transaction', 't1', rec)).rejects.toThrow();
  });

  it('never contains the plaintext', async () => {
    const dk = await generateDataKey();
    const rec = await sealRecord(dk, 'transaction', 't1', { merchant: 'PANERA BREAD' });
    expect(new TextDecoder().decode(rec.ct)).not.toContain('PANERA');
  });
});

describe('passphrase rule', () => {
  it('accepts long phrases and rejects short, repetitive or common ones', () => {
    expect(passphraseProblem('correct horse battery staple')).toBeNull();
    expect(passphraseProblem('short')).not.toBeNull();
    expect(passphraseProblem('aaaaaaaaaaaaaaaa')).not.toBeNull();
    expect(passphraseProblem('password123456')).not.toBeNull();
  });
});
