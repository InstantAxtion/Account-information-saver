import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { settings, subscribeSettings } from "../settings";
import { Device, isAndroid } from "../device";
import Logo from "./Logo";

const RELOCK_AFTER_MS = 30_000;

/**
 * Android fingerprint lock: covers the app until the fingerprint (or the phone's screen lock) is given,
 * when the app opens and when it comes back after 30 seconds or more in the background.
 * The vault stays loaded underneath, so unlocking is instant.
 */
export default function LockGate({ children }: { children: ReactNode }) {
  const on = useSyncExternalStore(subscribeSettings, () => isAndroid && settings().lock);
  const [locked, setLocked] = useState(on);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState("");
  const asking = useRef(false);
  const hiddenAt = useRef(0);

  async function unlock() {
    if (asking.current) return;
    asking.current = true;
    setError("");
    try {
      const r = await Device.authenticate({ title: "Unlock Hunter's Account Security System" });
      if (r.ok) setLocked(false);
      else setError(r.error || "");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      asking.current = false;
    }
  }

  useEffect(() => {
    if (!on) return setLocked(false);
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        setHidden(true); // keeps the passwords out of the recent-apps preview
      } else {
        setHidden(false);
        if (hiddenAt.current && Date.now() - hiddenAt.current >= RELOCK_AFTER_MS) setLocked(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [on]);

  useEffect(() => {
    if (on && locked && document.visibilityState === "visible") unlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, locked]);

  return (
    <>
      {children}
      {on && (locked || hidden) && (
        <div className="lockscreen">
          <Logo size={72} />
          <h2>Locked</h2>
          {locked && (
            <>
              <button className="primary" onClick={unlock}>Unlock</button>
              {error && <p className="muted small">{error}</p>}
            </>
          )}
        </div>
      )}
    </>
  );
}
