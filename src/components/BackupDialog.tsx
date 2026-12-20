import { useRef, useState } from "react";
import type { Account } from "../types";
import { backupFileName, makeBackup, readBackup, saveBackupFile } from "../backup";
import { isAndroid } from "../device";
import { relTime } from "../util";
import { setSettings, settings } from "../settings";
import PasswordInput from "./PasswordInput";
import { ask } from "./Dialog";

/** Make a password-protected backup file, or restore accounts from one. */
export default function BackupDialog({ items, onRestore, onClose, toast }: { items: Account[]; onRestore: (accs: Account[]) => Promise<void>; onClose: () => void; toast: (m: string) => void }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [rpw, setRpw] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const last = settings().lastBackup;

  async function exportNow(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (pw.length < 8) return setError("Use at least 8 characters for the backup password.");
    if (pw !== pw2) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      await saveBackupFile(backupFileName(), await makeBackup(items, pw));
      setSettings({ lastBackup: new Date().toISOString() });
      toast(isAndroid ? "Pick where to save the backup (Drive, Files…)" : `Backup saved · ${items.length} accounts`);
      setPw("");
      setPw2("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function restoreNow(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      const accs = await readBackup(file.text, rpw);
      const ids = new Set(items.map((a) => a.id));
      const logins = new Set(items.map((a) => `${a.email.toLowerCase()}\n${a.password}`));
      const missing = accs.filter((a) => !ids.has(a.id) && !logins.has(`${(a.email || "").toLowerCase()}\n${a.password}`));
      if (!missing.length) {
        toast(`Nothing to restore: all ${accs.length} accounts are already here.`);
        return;
      }
      const skipped = accs.length - missing.length;
      if (!(await ask(`Restore ${missing.length} account${missing.length === 1 ? "" : "s"}?`, { message: skipped ? `${skipped} already in your vault will be left as they are.` : undefined, confirm: "Restore" }))) return;
      await onRestore(missing);
      toast(`Restored ${missing.length} account${missing.length === 1 ? "" : "s"}`);
      setFile(null);
      setRpw("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" onClick={busy ? undefined : onClose}>
      <div className="card narrow backup" onClick={(e) => e.stopPropagation()}>
        <h2>Backup</h2>
        <p className="muted small">
          A backup file has every account, locked with a password you pick. It works even if the sync server is gone.
          {last ? ` Last backup: ${relTime(last)}.` : " No backup made on this device yet."}
        </p>

        <form onSubmit={exportNow} className="stack">
          <label>Backup password<PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></label>
          <label>Type it again<PasswordInput value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></label>
          <p className="muted small">Write this password down. Without it the backup can't be opened.</p>
          <button className="primary" disabled={busy || !items.length}>{isAndroid ? "Make backup and share" : "Save backup file"} ({items.length})</button>
        </form>

        <hr />
        <h3>Restore</h3>
        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) setFile({ name: f.name, text: await f.text() });
          }}
        />
        {!file ? (
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}>Choose backup file…</button>
        ) : (
          <form onSubmit={restoreNow} className="stack">
            <p className="small">File: <b>{file.name}</b> <a onClick={() => setFile(null)}>change</a></p>
            <label>Backup password<PasswordInput autoFocus value={rpw} onChange={(e) => setRpw(e.target.value)} /></label>
            <button className="primary" disabled={busy || !rpw}>{busy ? "Opening…" : "Restore missing accounts"}</button>
          </form>
        )}
        <p className="muted small">Restoring only adds accounts that aren't in your vault. It never changes or deletes the ones you have.</p>

        {error && <p className="error small">{error}</p>}
        <div className="row dialog-actions">
          <button className="ghost" onClick={onClose} disabled={busy}>Close</button>
        </div>
      </div>
    </div>
  );
}
