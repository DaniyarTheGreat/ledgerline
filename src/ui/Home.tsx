import { useEffect, useState } from 'react';
import { clearAppShell, requestPersistentStorage, storageIsPersistent } from '../lib/device';
import { createPasskey, deviceLabel, passkeysSupported } from '../lib/passkey';
import { AUTO_LOCK_CHOICES, saveSettings, type Settings } from '../lib/settings';
import { AiSettings } from './AiSettings';
import { Backup } from './Backup';
import { Budget } from './Budget';
import { Purchases } from './Purchases';
import { Rules } from './Rules';
import { Statements } from './Statements';
import { errorText, NewPassphraseForm, RecoveryKeyStep, vault } from './shared';

type Panel = null | 'passphrase' | 'recovery' | 'wipe';

export function Home(props: { settings: Settings; onSettings: (s: Settings) => void }) {
  const { settings } = props;
  const [panel, setPanel] = useState<Panel>(null);
  const [newRecovery, setNewRecovery] = useState('');
  const [passkeys, setPasskeys] = useState(vault.listPasskeys());
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [wipeText, setWipeText] = useState('');
  const [tab, setTab] = useState<'purchases' | 'budget' | 'statements' | 'settings'>('purchases');

  useEffect(() => {
    void storageIsPersistent().then(setPersistent);
  }, []);

  const say = (ok: boolean, text: string) => setMessage({ ok, text });

  async function update(patch: Partial<Settings>) {
    const next = await saveSettings(vault, patch);
    props.onSettings(next);
    return next;
  }

  async function addPasskey() {
    setBusy(true);
    setMessage(null);
    try {
      const { credId, prfOutput } = await createPasskey(vault.prfSalt!);
      await vault.addPasskey(credId, prfOutput, deviceLabel());
      setPasskeys(vault.listPasskeys());
      say(true, 'Passkey added.');
    } catch (e) {
      say(false, errorText(e));
    }
    setBusy(false);
  }

  async function removePasskey(credId: Uint8Array) {
    await vault.removePasskey(credId);
    setPasskeys(vault.listPasskeys());
    say(true, 'Passkey removed from Ledgerline. You can also delete it in your device password settings.');
  }

  async function startNewRecovery() {
    setMessage(null);
    setNewRecovery(await vault.newRecoveryKey());
    await update({ recoveryConfirmed: false });
    setPanel('recovery');
  }

  async function wipe() {
    await vault.wipe();
    await clearAppShell();
    location.reload();
  }

  if (panel === 'passphrase') {
    return (
      <main>
        <div className="brand">Ledgerline</div>
        <h1>Change passphrase</h1>
        <NewPassphraseForm
          submitLabel="Save new passphrase"
          busyLabel="Saving…"
          onSubmit={async (p) => {
            await vault.changePassphrase(p);
            setPanel(null);
            say(true, 'Passphrase changed.');
          }}
        />
        <p />
        <button className="secondary" onClick={() => setPanel(null)}>Cancel</button>
      </main>
    );
  }

  if (panel === 'recovery') {
    return (
      <main>
        <div className="brand">Ledgerline</div>
        <h1>New recovery key</h1>
        <p className="muted">Your previous recovery key no longer works.</p>
        <RecoveryKeyStep
          recoveryKey={newRecovery}
          onConfirmed={async () => {
            await update({ recoveryConfirmed: true });
            setNewRecovery('');
            setPanel(null);
            say(true, 'Recovery key confirmed.');
          }}
        />
      </main>
    );
  }

  if (panel === 'wipe') {
    return (
      <main>
        <div className="brand">Ledgerline</div>
        <h1>Wipe this device</h1>
        <p>
          This deletes everything Ledgerline has stored in this browser: your data, your keys and the offline copy of the app.
          It cannot be undone, and there is no copy anywhere else.
        </p>
        <div className="stack">
          <div>
            <label htmlFor="wipe">Type WIPE to confirm</label>
            <input id="wipe" type="text" autoCapitalize="characters" autoCorrect="off" value={wipeText} onChange={(e) => setWipeText(e.target.value)} />
          </div>
          <button className="danger" disabled={wipeText.trim().toUpperCase() !== 'WIPE'} onClick={wipe}>Delete everything</button>
          <button className="secondary" onClick={() => { setPanel(null); setWipeText(''); }}>Cancel</button>
        </div>
      </main>
    );
  }

  return (
    <main>
      <div className="topbar">
        <div className="brand">Ledgerline</div>
        <button className="secondary" onClick={() => vault.lock()}>Lock</button>
      </div>

      {!settings.recoveryConfirmed && (
        <div className="notice">
          You have not confirmed a recovery key. Without one, a forgotten passphrase means your data is gone.{' '}
          <button className="link" onClick={startNewRecovery}>Make a recovery key now</button>
        </div>
      )}

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'purchases'} className={tab === 'purchases' ? 'on' : ''} onClick={() => setTab('purchases')}>Purchases</button>
        <button role="tab" aria-selected={tab === 'budget'} className={tab === 'budget' ? 'on' : ''} onClick={() => setTab('budget')}>Budget</button>
        <button role="tab" aria-selected={tab === 'statements'} className={tab === 'statements' ? 'on' : ''} onClick={() => setTab('statements')}>Statements</button>
        <button role="tab" aria-selected={tab === 'settings'} className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>Settings</button>
      </div>

      {tab === 'purchases' && <Purchases settings={settings} onSettings={update} />}
      {tab === 'budget' && <Budget />}
      {tab === 'statements' && <Statements />}

      {tab === 'settings' && (
        <>
        {message && <p className={message.ok ? 'okline' : 'error'} role="status">{message.text}</p>}

        <section className="card">
          <h2>Lock</h2>
          <div className="row">
            <label htmlFor="autolock">Lock after inactivity</label>
            <select id="autolock" value={settings.autoLockMinutes} onChange={(e) => void update({ autoLockMinutes: Number(e.target.value) })}>
              {AUTO_LOCK_CHOICES.map((m) => (
                <option key={m} value={m}>{m} {m === 1 ? 'minute' : 'minutes'}</option>
              ))}
            </select>
          </div>
          <div className="row">
            <label htmlFor="lockbg">Lock when the app is hidden or the screen locks</label>
            <input id="lockbg" type="checkbox" checked={settings.lockOnBackground} onChange={(e) => void update({ lockOnBackground: e.target.checked })} />
          </div>
        </section>

        <section className="card">
          <h2>Passkey unlock</h2>
          {!passkeysSupported() && <p className="muted">This browser does not support passkeys.</p>}
          {passkeys.length === 0 && passkeysSupported() && <p className="muted">No passkey yet. Add one to unlock with Face ID, Touch ID or your device PIN.</p>}
          {passkeys.map((p) => (
            <div className="row" key={Array.from(p.credId).join('.')}>
              <span>
                {p.label}
                <br />
                <span className="muted">Added {new Date(p.createdAt).toLocaleDateString()}</span>
              </span>
              <button className="secondary" onClick={() => void removePasskey(p.credId)}>Remove</button>
            </div>
          ))}
          {passkeysSupported() && (
            <>
              <p />
              <button className="secondary" onClick={addPasskey} disabled={busy}>{busy ? 'Waiting for your device…' : 'Add a passkey'}</button>
            </>
          )}
        </section>

        <section className="card stack">
          <h2>Passphrase and recovery</h2>
          <button className="secondary" onClick={() => { setMessage(null); setPanel('passphrase'); }}>Change passphrase</button>
          <button className="secondary" onClick={startNewRecovery}>Replace recovery key</button>
        </section>

        <section className="card">
          <h2>Storage</h2>
          <p className="muted">
            {persistent === null ? 'Checking…' : persistent
              ? 'Protected: the browser has agreed not to clear this app’s data on its own.'
              : 'Not protected: the browser may clear this data if the app goes unused. Installing to the home screen usually fixes this.'}
          </p>
          {persistent === false && (
            <button className="secondary" onClick={async () => setPersistent(await requestPersistentStorage())}>Ask for protection</button>
          )}
        </section>

        <section className="card">
          <h2>Wipe this device</h2>
          <p className="muted">Deletes all Ledgerline data and keys from this browser.</p>
          <button className="danger" onClick={() => { setMessage(null); setPanel('wipe'); }}>Wipe…</button>
        </section>

          <Rules />
          <AiSettings settings={settings} onSettings={update} />
          <Backup />
        </>
      )}
    </main>
  );
}
