/** Small facts about where the app is running, used by onboarding and settings. */
export function isStandalone(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
}

export function isIOS(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
}

export async function storageIsPersistent(): Promise<boolean> {
  try {
    return !!(await navigator.storage?.persisted?.());
  } catch {
    return false;
  }
}

/** Asks the browser not to clear this app's data under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return !!(await navigator.storage?.persist?.());
  } catch {
    return false;
  }
}

/** Removes everything this app keeps outside the vault database: caches, service worker, local storage. */
export async function clearAppShell(): Promise<void> {
  try {
    if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
    if ('serviceWorker' in navigator) await Promise.all((await navigator.serviceWorker.getRegistrations()).map((r) => r.unregister()));
    localStorage.clear();
    sessionStorage.clear();
  } catch {
    /* best effort */
  }
}
