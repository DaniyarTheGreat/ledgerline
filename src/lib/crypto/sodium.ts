import _sodium from 'libsodium-wrappers-sumo';

export type Sodium = typeof _sodium;
let ready: Promise<Sodium> | null = null;

/** libsodium loads its WebAssembly asynchronously; everything waits on this once. */
export function getSodium(): Promise<Sodium> {
  if (!ready) ready = _sodium.ready.then(() => _sodium);
  return ready;
}
