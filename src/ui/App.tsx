import { useEffect, useState, useSyncExternalStore } from 'react';
import { isSigningIn } from '../lib/ingest/gmail';
import { DEFAULT_SETTINGS, loadSettings, type Settings } from '../lib/settings';
import { Home } from './Home';
import { Onboarding } from './Onboarding';
import { NewPassphraseForm, Screen, vault } from './shared';
import { Unlock } from './Unlock';

/**
 * Locks the vault after a period with no taps or keys. With lockOnBackground it also locks the
 * moment the app is hidden, which is what happens when the phone screen locks or you switch apps.
 * A web app cannot tell those two apart. A Google sign-in window in progress is the one exception.
 */
function useAutoLock(active: boolean, minutes: number, lockOnBackground: boolean) {
  useEffect(() => {
    if (!active) return;
    const limit = minutes * 60_000;
    let last = Date.now();
    const bump = () => {
      last = Date.now();
    };
    const check = () => {
      if (Date.now() - last >= limit) vault.lock();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
      else if (lockOnBackground && !isSigningIn()) vault.lock();
    };
    const timer = setInterval(check, 5000);
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      events.forEach((ev) => window.removeEventListener(ev, bump));
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, minutes, lockOnBackground]);
}

export function App() {
  const status = useSyncExternalStore(vault.subscribe, vault.getStatus);
  const [onboarding, setOnboarding] = useState(false);
  const [mustResetPassphrase, setMustResetPassphrase] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);

  useEffect(() => {
    vault.init().catch(() => setFatal('This browser will not let Ledgerline store data. Private browsing mode is the usual cause.'));
  }, []);

  useEffect(() => {
    if (status !== 'unlocked') return setSettings(null);
    let live = true;
    loadSettings(vault).then((s) => live && setSettings(s), () => live && setSettings(DEFAULT_SETTINGS));
    return () => {
      live = false;
    };
  }, [status]);

  useAutoLock(status === 'unlocked' && !onboarding, settings?.autoLockMinutes ?? DEFAULT_SETTINGS.autoLockMinutes, settings?.lockOnBackground ?? DEFAULT_SETTINGS.lockOnBackground);

  if (fatal) {
    return (
      <Screen>
        <h1>Ledgerline cannot start</h1>
        <p className="error">{fatal}</p>
      </Screen>
    );
  }
  if (status === 'loading') return <Screen><p className="muted">Loading…</p></Screen>;
  if (status === 'empty' || onboarding) {
    return <Onboarding onStart={() => setOnboarding(true)} onDone={() => { setOnboarding(false); void loadSettings(vault).then(setSettings); }} />;
  }
  if (status === 'locked') return <Unlock onRecovered={() => setMustResetPassphrase(true)} />;

  if (mustResetPassphrase) {
    return (
      <Screen>
        <h1>Choose a new passphrase</h1>
        <p className="muted">You unlocked with your recovery key. Set a new passphrase now; the recovery key keeps working.</p>
        <NewPassphraseForm
          submitLabel="Save new passphrase"
          busyLabel="Saving…"
          onSubmit={async (p) => {
            await vault.changePassphrase(p);
            setMustResetPassphrase(false);
          }}
        />
      </Screen>
    );
  }

  if (!settings) return <Screen><p className="muted">Loading…</p></Screen>;
  return <Home settings={settings} onSettings={setSettings} />;
}
