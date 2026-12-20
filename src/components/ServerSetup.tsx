import { useState } from "react";
import { parseSetupCode, saveConfig, validConfig } from "../supabase";
import Logo from "./Logo";

export default function ServerSetup({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [manual, setManual] = useState(false);
  const [url, setUrl] = useState("");
  const [anonKey, setAnonKey] = useState("");
  const [error, setError] = useState("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (manual) {
      const config = { url: url.trim().replace(/\/$/, ""), anonKey: anonKey.trim() };
      if (!validConfig(config)) return setError("Use your HTTPS Supabase project URL and its publishable or anon key.");
      saveConfig(config);
      return onDone();
    }
    const c = parseSetupCode(code);
    if (!c) return setError("That doesn't look like a setup code. It starts with AV1-");
    saveConfig(c);
    onDone();
  }

  return (
    <div className="center">
      <form className="card narrow" onSubmit={submit}>
        <div className="hero">
          <div className="logo"><Logo size={84} /></div>
          <h1 className="apptitle"><small>Hunter's</small>Account <span className="gradtext">Security System</span></h1>
        </div>
        {!manual ? (
          <>
            <p className="muted">
              Paste the <b>setup code</b> from a device you've already set up (☰ menu → "Set up another device").
            </p>
            <label>
              Setup code
              <input required autoFocus placeholder="AV1-…" value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <p className="muted">First device: enter your Supabase project details (see the README).</p>
            <label>
              Project URL
              <input required placeholder="https://xxxx.supabase.co" value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
            <label>
              Anon / publishable key
              <input required placeholder="eyJhbGciOi… or sb_publishable_…" value={anonKey} onChange={(e) => setAnonKey(e.target.value)} />
            </label>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary">Continue</button>
        <a className="small" onClick={() => { setManual(!manual); setError(""); }}>
          {manual ? "I have a setup code" : "First time? Enter server details instead"}
        </a>
      </form>
    </div>
  );
}
