import { useState, type FormEvent } from 'react';
import { getPasskeyPrf, passkeysSupported } from '../lib/passkey';
import { errorText, nextPaint, Screen, vault } from './shared';

export function Unlock(props: { onRecovered: () => void }) {
  const [mode, setMode] = useState<'passphrase' | 'recovery'>('passphrase');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passkeys = vault.listPasskeys();
  const canPasskey = passkeys.length > 0 && passkeysSupported();

  async function run(fn: () => Promise<boolean>, failure: string) {
    setBusy(true);
    setError(null);
    await nextPaint();
    try {
      if (!(await fn())) {
        setError(failure);
        setBusy(false);
      }
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'passphrase') {
      void run(() => vault.unlockWithPassphrase(value), 'That passphrase is not right.');
    } else {
      void run(async () => {
        const ok = await vault.unlockWithRecoveryKey(value);
        if (ok) props.onRecovered();
        return ok;
      }, 'That recovery key is not right. Check each group.');
    }
  }

  function withPasskey() {
    void run(async () => {
      const { credId, prfOutput } = await getPasskeyPrf(passkeys.map((p) => p.credId), vault.prfSalt!);
      return vault.unlockWithPasskey(credId, prfOutput);
    }, 'That passkey did not unlock this vault. Use your passphrase.');
  }

  function switchMode(next: 'passphrase' | 'recovery') {
    setMode(next);
    setValue('');
    setError(null);
  }

  return (
    <Screen>
      <h1>Locked</h1>
      <p className="muted">Your data on this device is encrypted until you unlock it.</p>
      <form className="stack" onSubmit={submit}>
        {canPasskey && mode === 'passphrase' && (
          <button type="button" onClick={withPasskey} disabled={busy}>Unlock with passkey</button>
        )}
        {mode === 'passphrase' ? (
          <div>
            <label htmlFor="pp">Passphrase</label>
            <input id="pp" type="password" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} />
          </div>
        ) : (
          <div>
            <label htmlFor="rk">Recovery key</label>
            <textarea id="rk" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} />
            <p className="muted">13 groups of 4 characters. You will choose a new passphrase next.</p>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className={canPasskey && mode === 'passphrase' ? 'secondary' : ''} disabled={busy || !value}>
          {busy ? 'Unlocking…' : mode === 'passphrase' ? 'Unlock' : 'Unlock with recovery key'}
        </button>
        <div className="center">
          {mode === 'passphrase' ? (
            <button type="button" className="link" onClick={() => switchMode('recovery')}>Forgot your passphrase?</button>
          ) : (
            <button type="button" className="link" onClick={() => switchMode('passphrase')}>Use passphrase instead</button>
          )}
        </div>
      </form>
    </Screen>
  );
}
