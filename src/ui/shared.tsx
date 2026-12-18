import { useState, type FormEvent, type ReactNode } from 'react';
import { normalizeRecoveryText } from '../lib/crypto/recoveryCode';
import { passphraseProblem } from '../lib/passphrase';
import { Vault } from '../lib/store/vault';

/** The single vault for the app. */
export const vault = new Vault();

/** Lets the browser paint a "working" state before slow key stretching blocks the page. */
export const nextPaint = () => new Promise<void>((r) => setTimeout(r, 40));

export function errorText(e: unknown): string {
  if (e instanceof DOMException && e.name === 'NotAllowedError') return 'Cancelled or timed out. Try again.';
  return e instanceof Error ? e.message : String(e);
}

export function Screen({ children }: { children: ReactNode }) {
  return (
    <main>
      <div className="brand">Ledgerline</div>
      {children}
    </main>
  );
}

/** Two passphrase boxes with the strength rule. Calls onSubmit only with an acceptable, matching passphrase. */
export function NewPassphraseForm(props: { submitLabel: string; busyLabel: string; onSubmit: (passphrase: string) => Promise<void> }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passphraseProblem(a) ?? (a !== b ? 'The two entries do not match.' : null);
    if (problem) return setError(problem);
    setError(null);
    setBusy(true);
    await nextPaint();
    try {
      await props.onSubmit(a);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div>
        <label htmlFor="np1">Passphrase</label>
        <input id="np1" type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} disabled={busy} />
      </div>
      <div>
        <label htmlFor="np2">Type it again</label>
        <input id="np2" type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} disabled={busy} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy || !a || !b}>{busy ? props.busyLabel : props.submitLabel}</button>
    </form>
  );
}

/** Shows a recovery key, then makes the user type its last two groups to prove they kept it. */
export function RecoveryKeyStep(props: { recoveryKey: string; onConfirmed: () => void | Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const tail = normalizeRecoveryText(props.recoveryKey).slice(-8);

  if (!asking) {
    return (
      <div className="stack">
        <p>
          This is your recovery key. It is the only way back in if you forget your passphrase. Write it down or save it in a
          password manager. It will not be shown again.
        </p>
        <div className="recovery" aria-label="Recovery key">{props.recoveryKey.split('-').join(' ')}</div>
        <p className="muted">If you lose both the passphrase and this key, your data cannot be recovered by anyone.</p>
        <button onClick={() => setAsking(true)}>I have saved it</button>
      </div>
    );
  }

  function check(e: FormEvent) {
    e.preventDefault();
    if (normalizeRecoveryText(typed) !== tail) return setError('That does not match. Check the last two groups of the key.');
    void props.onConfirmed();
  }

  return (
    <form className="stack" onSubmit={check}>
      <p>To confirm, type the <strong>last two groups</strong> of your recovery key (8 characters).</p>
      <input type="text" autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} value={typed}
        onChange={(e) => setTyped(e.target.value)} aria-label="Last two groups of the recovery key" />
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={!typed}>Confirm</button>
      <button type="button" className="secondary" onClick={() => { setAsking(false); setError(null); setTyped(''); }}>Show the key again</button>
    </form>
  );
}
