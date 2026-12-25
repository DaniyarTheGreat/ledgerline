# Ledgerline

A private spending tracker that runs entirely in the browser. There is no server and no account:
everything is encrypted and stored on the device.

## Status

Milestones 1 to 4 are built and in testing.

- Passphrase (required), recovery key (required) and passkey unlock (optional)
- Every record encrypted on the device with XChaCha20-Poly1305
- Auto-lock after inactivity and when the app is hidden; change passphrase; replace recovery key; wipe device
- Gmail sync of the `txn-alerts` label with a read-only token kept in memory
- Alert parsers for Capital One and Discover purchase alerts and Chase debit alerts
- Merchant clean-up, categories from a bundled merchant list, your own rules, and a review queue for the rest
- One month at a time with totals by category
- Encrypted export file and import
- PDF statement import for Capital One and Discover cards and Chase checking, read on the device, checked against the statement's own totals, and matched to alerts so nothing is counted twice
- Installable, opens offline

- Budgets in two styles (fresh each month, or carry over), safe to spend per day, recurring bills, weekly and monthly reviews, month close

- Optional AI categorization with the user's own Anthropic API key: off by default, sends merchant names only

Not built yet: hardening (update prompt, security review, wider device testing).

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
- `src/lib/ingest` bank alert parsers, defined as data, and Gmail sync
- `src/lib/categorize` merchant clean-up, bundled merchant list, rules
- `src/lib/statements` PDF statement parsers and import
- `src/lib/budget` budget arithmetic, bills, reviews
- `src/lib/backup.ts` export file
- `src/ui` screens
- `tests` unit tests
- `docs` the step 0 spike page
