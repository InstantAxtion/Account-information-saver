import { useEffect, useState } from "react";
import { APP_VERSION, checkForUpdate, installUpdate, type UpdateInfo } from "../update";

export default function UpdateDialog({ initial, onClose, onSettings }: { initial?: UpdateInfo; onClose: () => void; onSettings?: () => void }) {
  const [info, setInfo] = useState<UpdateInfo | undefined>(initial);
  const [checking, setChecking] = useState(!initial);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const check = () => {
    setChecking(true);
    setError("");
    checkForUpdate()
      .then(setInfo)
      .catch((e) => setError(e.message))
      .finally(() => setChecking(false));
  };
  useEffect(() => {
    if (!initial) check();
  }, []);

  async function install() {
    if (!info) return;
    setError("");
    setProgress(0);
    try {
      const msg = await installUpdate(info, setProgress);
      if (msg) {
        setNote(msg);
        setProgress(null);
      } else setProgress(100);
    } catch (e) {
      setError((e as Error).message);
      setProgress(null);
    }
  }

  const busy = progress !== null;
  return (
    <div className="modal" onClick={busy ? undefined : onClose}>
      <div className="card narrow" onClick={(e) => e.stopPropagation()}>
        <h2>App updates</h2>
        <div className={`afstatus ${info && !info.available && !info.error ? "on" : info?.available ? "new" : "idle"}`}>
          <span className="dot" />
          {checking
            ? "Checking for updates…"
            : info?.available
              ? `Version ${info.latest} is ready`
              : info?.error
                ? "Couldn't check"
                : "You're on the latest version"}
        </div>
        <p className="muted small">
          This device: version {info?.current || APP_VERSION}
          {info?.latest && !info.available ? ` · newest: ${info.latest}` : ""}
        </p>
        {info?.error && <p className="muted small">{info.error}</p>}
        {busy && (
          <div className="dl">
            <div className="meter dlbar"><span style={{ width: `${Math.max(progress, 3)}%` }} /></div>
            <span className="muted small">{progress >= 100 ? "Starting the installer…" : `Downloading… ${progress}%`}</span>
          </div>
        )}
        {error && <p className="error">{error}</p>}
        {note && <p className="success small">{note}</p>}
        <div className="row dialog-actions">
          <button className="ghost" onClick={onClose} disabled={busy && progress! < 100}>Close</button>
          {info?.needsKey && onSettings ? (
            <button className="primary" onClick={onSettings}>Add key in Settings</button>
          ) : info?.available ? (
            <button className="primary" onClick={install} disabled={busy}>{busy ? "Updating…" : "Update now"}</button>
          ) : (
            <button className="primary" onClick={check} disabled={checking}>Check again</button>
          )}
        </div>
      </div>
    </div>
  );
}
