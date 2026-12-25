import { useState, type FormEvent } from 'react';
import { AI_MODEL, AI_PROVIDER, forgetAiAnswers, testKey } from '../lib/categorize/ai';
import type { Settings } from '../lib/settings';
import { errorText, vault } from './shared';

/** Optional AI categorization: an on/off switch and the user's own API key. */
export function AiSettings(props: { settings: Settings; onSettings: (patch: Partial<Settings>) => Promise<Settings> }) {
  const { settings } = props;
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const hasKey = !!settings.aiApiKey;
  const masked = hasKey ? `${settings.aiApiKey.slice(0, 7)}…${settings.aiApiKey.slice(-4)}` : '';

  async function save(e: FormEvent) {
    e.preventDefault();
    const k = key.trim();
    if (k.length < 20 || /\s/.test(k)) return setNote({ ok: false, text: 'That does not look like an API key.' });
    setBusy(true);
    setNote(null);
    try {
      await testKey(k);
      await props.onSettings({ aiApiKey: k, aiEnabled: true });
      setKey('');
      setNote({ ok: true, text: 'Key works. AI categorization is on.' });
    } catch (err) {
      setNote({ ok: false, text: `${errorText(err)} The key was not saved.` });
    }
    setBusy(false);
  }

  async function remove() {
    await props.onSettings({ aiApiKey: '', aiEnabled: false });
    setNote({ ok: true, text: 'Key removed from this device. AI categorization is off.' });
  }

  async function forget() {
    await forgetAiAnswers(vault);
    setNote({ ok: true, text: 'AI answers forgotten. Those purchases are back under To review.' });
  }

  return (
    <section className="card">
      <h2>AI categorization (optional)</h2>
      <p className="muted">
        Off unless you turn it on. When on, merchants the app cannot categorize are sent to {AI_PROVIDER} using your own API key, and the
        answer is remembered so each merchant is sent once.
      </p>
      <p className="muted">
        <strong>What is sent:</strong> the cleaned merchant name (for example "youngla") and the list of categories.{' '}
        <strong>Never sent:</strong> amounts, dates, card or account numbers, or person-to-person payments such as Zelle and Venmo.
      </p>

      {hasKey ? (
        <>
          <div className="row">
            <label htmlFor="aion">Use AI for merchants the app does not recognize</label>
            <input id="aion" type="checkbox" checked={settings.aiEnabled} onChange={(e) => void props.onSettings({ aiEnabled: e.target.checked })} />
          </div>
          <div className="row">
            <span>
              API key
              <br />
              <span className="muted">{masked} · model {AI_MODEL}</span>
            </span>
            <button className="secondary" onClick={() => void remove()}>Remove</button>
          </div>
          <p />
          <button className="secondary" onClick={() => void forget()}>Forget AI answers</button>
        </>
      ) : (
        <form className="stack" onSubmit={save}>
          <div>
            <label htmlFor="aikey">{AI_PROVIDER} API key</label>
            <input id="aikey" type="password" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} disabled={busy} />
          </div>
          <p className="muted">
            Create a key at console.anthropic.com. It is stored encrypted on this device only and is left out of export files. {AI_PROVIDER} bills
            your account for usage; sorting a merchant costs a small fraction of a cent.
          </p>
          <button type="submit" disabled={busy || !key.trim()}>{busy ? 'Checking the key…' : 'Save key and turn on'}</button>
        </form>
      )}
      {note && <p className={note.ok ? 'okline' : 'error'} role="status">{note.text}</p>}
    </section>
  );
}
