import { useState, type FormEvent } from 'react';
import { exportVault, importVault } from '../lib/backup';
import { passphraseProblem } from '../lib/passphrase';
import { errorText, nextPaint, vault } from './shared';

async function saveFile(name: string, text: string): Promise<void> {
  const file = new File([text], name, { type: 'application/json' });
  // On a phone the share sheet is the dependable way to save a file; elsewhere a normal download.
  if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] });
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Export to an encrypted file and import from one. */
export function Backup() {
  const [pass, setPass] = useState('');
  const [inPass, setInPass] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function doExport(e: FormEvent) {
    e.preventDefault();
    const problem = passphraseProblem(pass);
    if (problem) return setNote({ ok: false, text: problem });
    setBusy(true);
    setNote(null);
    await nextPaint();
    try {
      const text = await exportVault(vault, pass);
      const d = new Date();
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      await saveFile(`ledgerline-${day}.llx`, text);
      setPass('');
      setNote({ ok: true, text: 'Export file made. Keep it and its passphrase somewhere safe.' });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setNote({ ok: false, text: errorText(err) });
    }
    setBusy(false);
  }

  async function doImport(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setNote(null);
    await nextPaint();
    try {
      const s = await importVault(vault, await file.text(), inPass);
      setInPass('');
      setFile(null);
      setNote({ ok: true, text: `Imported ${s.records} records (${s.byTable.transaction ?? 0} purchases) from the export made on ${new Date(s.exportedAt).toLocaleDateString()}. Open Purchases to see them.` });
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    }
    setBusy(false);
  }

  return (
    <section className="card">
      <h2>Export and import</h2>
      <p className="muted">
        An export file holds all your Ledgerline data, encrypted with a passphrase you choose for the file. It is the only way to
        move to a new phone or recover after this one is lost. There is no other copy.
      </p>
      <form className="stack" onSubmit={doExport}>
        <div>
          <label htmlFor="exp">Passphrase for the file</label>
          <input id="exp" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} disabled={busy} />
        </div>
        <button type="submit" className="secondary" disabled={busy || !pass}>{busy ? 'Working…' : 'Export encrypted file'}</button>
      </form>
      <p />
      <form className="stack" onSubmit={doImport}>
        <div>
          <label htmlFor="impf">Import from a file</label>
          <input id="impf" type="file" accept=".llx,application/json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} disabled={busy} />
        </div>
        {file && (
          <div>
            <label htmlFor="imp">The file's passphrase</label>
            <input id="imp" type="password" autoComplete="off" value={inPass} onChange={(e) => setInPass(e.target.value)} disabled={busy} />
          </div>
        )}
        {file && <button type="submit" className="secondary" disabled={busy || !inPass}>{busy ? 'Working…' : 'Import'}</button>}
      </form>
      {note && <p className={note.ok ? 'okline' : 'error'} role="status">{note.text}</p>}
    </section>
  );
}
