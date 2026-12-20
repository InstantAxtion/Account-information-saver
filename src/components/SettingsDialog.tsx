import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { setSettings, settings, subscribeSettings, THEMES } from "../settings";
import { APP_VERSION, TOKEN_PAGE, testUpdateKey, updatesSupported } from "../update";
import PasswordInput from "./PasswordInput";
import Select from "./Select";
import { ask } from "./Dialog";
import { useEffect, useState } from "react";
import { biometricAvailable, Device, isAndroid } from "../device";

const desktop = (window as unknown as {
  desktop?: { uninstall?: () => Promise<{ ok: boolean; error?: string }>; setUiScale?: (v: number) => Promise<number>; onUiScale?: (cb: (v: number) => void) => () => void };
}).desktop;

interface Props {
  email: string;
  onClose: () => void;
  onUpdates: () => void;
  onChangePassword: () => void;
  onSignOut: () => void;
}

function UpdateKey({ saved }: { saved: string }) {
  const [key, setKey] = useState(saved);
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; error?: string }>({});
  const [help, setHelp] = useState(!saved);
  async function save() {
    const k = key.trim();
    if (!k) {
      setSettings({ updateToken: "" });
      return setState({});
    }
    setState({ busy: true });
    const err = await testUpdateKey(k);
    if (err) return setState({ error: err });
    setSettings({ updateToken: k });
    setState({ ok: true });
  }
  return (
    <div className="keybox">
      <div>
        <b>GitHub update key</b>
        <span className="muted small">{saved ? "Saved on this device ✓" : "Needed once per device, because the app's GitHub repo is private."}</span>
      </div>
      <div className="row">
        <PasswordInput placeholder="github_pat_…" value={key} onChange={(e) => { setKey(e.target.value); setState({}); }} autoComplete="off" spellCheck={false} />
        <button className="primary" onClick={save} disabled={state.busy || key.trim() === saved}>{state.busy ? "Checking…" : "Save"}</button>
      </div>
      {state.ok && <p className="success small">Key works. Updates are on.</p>}
      {state.error && <p className="error small">{state.error}</p>}
      <button type="button" className="linkbtn" onClick={() => setHelp(!help)}>{help ? "Hide how to get a key" : "How do I get a key?"}</button>
      {help && (
        <ol className="steps small">
          <li>Open <a href={TOKEN_PAGE} target="_blank" rel="noreferrer">github.com/settings/personal-access-tokens/new</a> (signed in to GitHub).</li>
          <li>Name it <b>Hunter's updates</b>, set <b>Expiration</b> to the longest you like.</li>
          <li><b>Repository access</b> → <b>Only select repositories</b> → <b>Account-information-saver</b>.</li>
          <li><b>Permissions</b> → <b>Contents</b> → <b>Read-only</b>. Nothing else.</li>
          <li>Generate, copy the key, paste it above, then Save. Do the same on your other devices.</li>
        </ol>
      )}
    </div>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? "on" : ""}`} onClick={() => onChange(!on)} />;
}

export default function SettingsDialog({ email, onClose, onUpdates, onChangePassword, onSignOut }: Props) {
  const s = useSyncExternalStore(subscribeSettings, settings);
  const [lockNote, setLockNote] = useState("");
  const native = Capacitor.isNativePlatform();
  const [uninstallError, setUninstallError] = useState("");
  const [scale, setScale] = useState(1);
  useEffect(() => {
    desktop?.setUiScale?.(0).then(setScale).catch(() => {});
    return desktop?.onUiScale?.(setScale);
  }, []);

  async function uninstall() {
    const ok = await ask("Uninstall from this PC?", {
      message:
        "The app, its shortcuts and everything it saved on this computer (sign-in, offline copy, eBay sessions) will be removed. Your accounts stay safe in your online vault, so you can sign in again on any device.",
      confirm: "Uninstall",
      danger: true,
    });
    if (!ok) return;
    const r = await desktop!.uninstall!();
    if (!r.ok) setUninstallError(r.error || "Uninstall failed");
  }

  return (
    <div className="modal" onClick={onClose}>
      <div className="card narrow settings" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>

        <section className="setsec">
          <h3>Theme</h3>
          <div className="themes">
            {THEMES.map((t) => (
              <button key={t.id} type="button" className={`swatch ${s.theme === t.id ? "on" : ""}`} onClick={() => setSettings({ theme: t.id })}>
                <i style={{ background: `linear-gradient(135deg, ${t.a1}, ${t.a2} 55%, ${t.a3})` }} />
                {t.name}
              </button>
            ))}
          </div>
        </section>

        {desktop?.setUiScale && (
          <section className="setsec">
            <h3>Display</h3>
            <div className="setrow">
              <div>
                <b>Size</b>
                <span className="muted small">Make everything bigger or smaller · Ctrl + / Ctrl −</span>
              </div>
              <Select
                title="Size"
                value={String(scale)}
                onChange={(v) => desktop.setUiScale!(Number(v)).then(setScale)}
                options={[
                  { value: "0.8", label: "Small" },
                  { value: "0.9", label: "Compact" },
                  { value: "1", label: "Normal" },
                  { value: "1.15", label: "Large" },
                  { value: "1.3", label: "Larger" },
                  { value: "1.5", label: "Huge" },
                  ...(["0.8", "0.9", "1", "1.15", "1.3", "1.5"].includes(String(scale)) ? [] : [{ value: String(scale), label: `${Math.round(scale * 100)}%` }]),
                ]}
              />
            </div>
          </section>
        )}

        <section className="setsec">
          <h3>Behaviour</h3>
          <div className="setrow">
            <div>
              <b>Show passwords</b>
              <span className="muted small">Show passwords in the list instead of dots</span>
            </div>
            <Toggle label="Show passwords" on={s.revealPasswords} onChange={(v) => setSettings({ revealPasswords: v })} />
          </div>
          <div className="setrow">
            <div>
              <b>Clear copied passwords</b>
              <span className="muted small">Wipes the clipboard after copying</span>
            </div>
            <Select
              title="Clear clipboard after"
              value={String(s.clipboardSeconds)}
              onChange={(v) => setSettings({ clipboardSeconds: Number(v) })}
              options={[
                { value: "15", label: "15 sec" },
                { value: "30", label: "30 sec" },
                { value: "60", label: "1 min" },
                { value: "300", label: "5 min" },
                { value: "0", label: "Never" },
              ]}
            />
          </div>
          {isAndroid && (
            <div className="setrow">
              <div>
                <b>Fingerprint lock</b>
                <span className="muted small">{lockNote || "Ask for your fingerprint or screen lock to open the app"}</span>
              </div>
              <Toggle
                label="Fingerprint lock"
                on={s.lock}
                onChange={async (v) => {
                  if (!v) {
                    // Turning it off needs the fingerprint too, so someone else can't just switch it off.
                    if ((await Device.authenticate({ title: "Turn off fingerprint lock" })).ok) setSettings({ lock: false });
                    return;
                  }
                  if (!(await biometricAvailable())) return setLockNote("Set up a fingerprint or screen lock in your phone's settings first.");
                  const r = await Device.authenticate({ title: "Turn on fingerprint lock" });
                  if (r.ok) {
                    setSettings({ lock: true });
                    setLockNote("");
                  } else setLockNote(r.error || "Didn't work. Try again.");
                }}
              />
            </div>
          )}
          {native && (
            <div className="setrow">
              <div>
                <b>Vibration</b>
                <span className="muted small">Haptic feedback when tapping</span>
              </div>
              <Toggle label="Vibration" on={s.haptics} onChange={(v) => setSettings({ haptics: v })} />
            </div>
          )}
        </section>

        {updatesSupported && (
          <section className="setsec">
            <h3>Updates</h3>
            <div className="setrow">
              <div>
                <b>Check automatically</b>
                <span className="muted small">Tell me when a new version is out</span>
              </div>
              <Toggle label="Check for updates automatically" on={s.autoUpdateCheck} onChange={(v) => setSettings({ autoUpdateCheck: v })} />
            </div>
            <UpdateKey saved={s.updateToken} />
            <button onClick={onUpdates}>Check for updates · v{APP_VERSION}</button>
          </section>
        )}

        <section className="setsec">
          <h3>Account</h3>
          <div className="muted small">Signed in as {email}</div>
          <div className="row">
            <button onClick={onChangePassword}>Change password</button>
            <button className="ghost" onClick={onSignOut}>Sign out</button>
          </div>
        </section>

        {desktop?.uninstall && (
          <section className="setsec">
            <h3>Windows app</h3>
            <button className="dangerfill" onClick={uninstall}>Uninstall from this PC</button>
            {uninstallError && <p className="error small">{uninstallError}</p>}
          </section>
        )}

        <p className="muted small about">Hunter's Account Security System · version {APP_VERSION}</p>

        <div className="row dialog-actions">
          <button className="primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
