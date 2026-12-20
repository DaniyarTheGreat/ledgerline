import { useState } from 'react';
import { isIOS, isStandalone, requestPersistentStorage } from '../lib/device';
import { createPasskey, deviceLabel, passkeysSupported } from '../lib/passkey';
import { saveSettings } from '../lib/settings';
import { errorText, NewPassphraseForm, RecoveryKeyStep, Screen, vault } from './shared';

type Step = 'intro' | 'passphrase' | 'recovery' | 'passkey';

export function Onboarding(props: { onStart: () => void; onDone: () => void }) {
  const [step, setStep] = useState<Step>('intro');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsInstall = isIOS() && !isStandalone();

  if (step === 'intro') {
    return (
      <Screen>
        <h1>Your spending, kept on this device</h1>
        <p className="muted">
          Ledgerline stores everything encrypted on this phone or computer. There is no account and no server, so nobody else
          can read it, and nobody can reset it for you.
        </p>
        {needsInstall && (
          <div className="notice">
            <strong>Install first, then set up.</strong> On iPhone, Safari, Chrome and the home-screen app each keep separate
            data, and only the home-screen app is protected from being cleared.
            <ol>
              <li>Open this page in Safari.</li>
              <li>Tap Share, then Add to Home Screen.</li>
              <li>Open Ledgerline from the new icon and set up there.</li>
            </ol>
          </div>
        )}
        <p className="muted">Moving from another phone or browser? Set up here first, then bring your data in under Settings, Export and import.</p>
        <div className="stack">
          <button className={needsInstall ? 'secondary' : ''} onClick={() => setStep('passphrase')}>
            {needsInstall ? 'Set up in this browser anyway' : 'Get started'}
          </button>
        </div>
      </Screen>
    );
  }

  if (step === 'passphrase') {
    return (
      <Screen>
        <div className="steps">Step 1 of 3</div>
        <h1>Choose a passphrase</h1>
        <p className="muted">You will type this to unlock the app. At least 12 characters; four or more unrelated words work well.</p>
        <NewPassphraseForm
          submitLabel="Continue"
          busyLabel="Creating your vault…"
          onSubmit={async (passphrase) => {
            props.onStart();
            setRecoveryKey(await vault.create(passphrase));
            await requestPersistentStorage();
            setStep('recovery');
          }}
        />
      </Screen>
    );
  }

  if (step === 'recovery') {
    return (
      <Screen>
        <div className="steps">Step 2 of 3</div>
        <h1>Save your recovery key</h1>
        <RecoveryKeyStep
          recoveryKey={recoveryKey}
          onConfirmed={async () => {
            await saveSettings(vault, { recoveryConfirmed: true });
            setRecoveryKey('');
            if (passkeysSupported()) setStep('passkey');
            else props.onDone();
          }}
        />
      </Screen>
    );
  }

  async function addPasskey() {
    setBusy(true);
    setError(null);
    try {
      const { credId, prfOutput } = await createPasskey(vault.prfSalt!);
      await vault.addPasskey(credId, prfOutput, deviceLabel());
      props.onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <div className="steps">Step 3 of 3</div>
      <h1>Unlock faster with a passkey</h1>
      <p className="muted">
        Optional. A passkey lets you unlock with Face ID, Touch ID or your device PIN instead of typing the passphrase. Your
        passphrase keeps working either way.
      </p>
      <div className="stack">
        {error && <p className="error" role="alert">{error}</p>}
        <button onClick={addPasskey} disabled={busy}>{busy ? 'Waiting for your device…' : 'Set up passkey unlock'}</button>
        <button className="secondary" onClick={props.onDone} disabled={busy}>Skip for now</button>
      </div>
    </Screen>
  );
}
