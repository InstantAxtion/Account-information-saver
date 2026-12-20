import { useState } from "react";
import PasswordInput from "./PasswordInput";
import { getConfig, isBuiltInConfig, saveConfig, sb } from "../supabase";
import { setUpVaultKey } from "../vault";
import Logo from "./Logo";

export default function AuthScreen({ onReady, onChangeServer }: { onReady: (k: CryptoKey) => void; onChangeServer: () => void }) {

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const auth = sb().auth;
    try {
      const { data, error } = await auth.signInWithPassword({ email, password });
      if (error) throw error;
      onReady(await setUpVaultKey(data.user.id, password));
    } catch {
      setError("Sign-in failed. Check your owner credentials, project and network connection.");
      await auth.signOut({ scope: "local" }).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center">
      <form className="card narrow" onSubmit={submit}>
        <div className="hero">
          <div className="logo"><Logo size={84} /></div>
          <h1 className="apptitle"><small>Hunter's</small>Account <span className="gradtext">Security System</span></h1>
        </div>
        <p className="muted">Verify your project before signing in · {new URL(getConfig()!.url).hostname}</p>
        <label>
          Email
          <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <PasswordInput
            required
            minLength={8}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Please wait…" : "Sign in"}
        </button>
        {!isBuiltInConfig() && (
          <a className="small" onClick={() => { saveConfig(null); onChangeServer(); }}>Change sync server</a>
        )}
      </form>
    </div>
  );
}
