# Ledgerline

A private spending tracker that runs entirely in the browser. There is no server and no account:
everything is encrypted and stored on the device.

## Status

Milestone 1, in progress: the encrypted vault and the alert parsers.

- Passphrase (required), recovery key (required) and passkey unlock (optional)
- Every record encrypted on the device with XChaCha20-Poly1305
- Auto-lock after inactivity, change passphrase, replace recovery key, wipe device
- Installable, opens offline

- Alert parsers for Capital One and Discover purchase alerts and Chase debit alerts
- Gmail sync: reads the `txn-alerts` label with a read-only token kept in memory, and lists purchases with a month total

Not built yet: merchant clean-up, categorization, review queue, dashboard, export file.

## Run it

```
npm install
npm run dev        # http://localhost:5173/ledgerline/
npm test           # unit tests
npm run build      # production build in dist/, with a strict Content-Security-Policy
```

## How the keys work

One random data key encrypts every record. It is never stored as is. It is stored wrapped under:

| Secret | How |
|---|---|
| Passphrase | Argon2id (64 MiB, 3 passes) |
| Recovery key | 32 random bytes, shown once as 13 groups of 4 characters |
| Passkey | The WebAuthn PRF output, hashed |

Locking drops the data key from memory. If the passphrase and the recovery key are both lost, the data cannot be recovered.

## Layout

- `src/lib/crypto` key wrapping, record encryption, recovery key text format
- `src/lib/store` IndexedDB schema and the vault
- `src/lib/ingest` bank alert parsers, defined as data
- `src/ui` screens
- `tests` unit tests
- `docs` the step 0 spike page
