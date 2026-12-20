import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { getConfig, sb } from "./supabase";
import { cachedVaultKey } from "./vault";
import ServerSetup from "./components/ServerSetup";
import AuthScreen from "./components/AuthScreen";
import VaultScreen from "./components/VaultScreen";
import { DialogHost } from "./components/Dialog";
import LockGate from "./components/LockGate";

export default function App() {
  return (
    <>
      <Screens />
      <DialogHost />
    </>
  );
}

function Screens() {
  const [configured, setConfigured] = useState(() => getConfig() !== null);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [key, setKey] = useState<CryptoKey | null>(null);

  useEffect(() => {
    if (!configured) return;
    const client = sb();
    client.auth.getSession().then(async ({ data }) => {
      const s = data.session;
      // Stay signed in: reuse the key this device remembered at sign-in.
      const k = s ? await cachedVaultKey(s.user.id) : null;
      if (s && !k) await client.auth.signOut();
      setKey(k);
      setSession(k ? s : null);
    });
    const { data } = client.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT") {
        setKey(null);
        setSession(null);
      } else if (s) setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, [configured]);

  if (!configured) return <ServerSetup onDone={() => setConfigured(true)} />;
  if (session === undefined) return <div className="center muted">Loading…</div>;
  if (!session || !key) return <AuthScreen onReady={setKey} onChangeServer={() => setConfigured(false)} />;
  return (
    <LockGate>
      <VaultScreen key={session.user.id} cryptoKey={key} userId={session.user.id} email={session.user.email ?? ""} />
    </LockGate>
  );
}
