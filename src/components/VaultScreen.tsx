import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getConfig, isBuiltInConfig, makeSetupCode, sb } from "../supabase";
import { changePassword, forgetVaultKey, VaultSync } from "../vault";
import { blankAccount, STATUSES, type Account, type AccountStatus } from "../types";
import { strength } from "../crypto";
import { copySecret, download, fromCsv, relTime, toCsv } from "../util";
import AccountEditor from "./AccountEditor";
import Generator from "./Generator";
import GmailGenerator from "./GmailGenerator";
import Logo from "./Logo";
import Icon from "./Icon";
import { success } from "../haptics";
import Select from "./Select";
import { ask } from "./Dialog";
import { autofillAvailable, autofillStatus, clearAutofill, openAutofillSettings, syncAutofill } from "../autofill";
import { ebayAutoSignIn, openEbay } from "../ebay";
import ContextMenu, { type MenuEntry } from "./ContextMenu";
import UpdateDialog from "./UpdateDialog";
import SettingsDialog from "./SettingsDialog";
import PasswordInput from "./PasswordInput";
import { APP_VERSION, checkForUpdate, updatesSupported, type UpdateInfo } from "../update";
import { settings, subscribeSettings } from "../settings";
import { applyLogin, onSaveLogin, publishKnownLogins, takePendingLogins, type PendingLogin } from "../savelogin";
import { ext, fillCurrentTab, isPopup, openFullTab } from "../extension";
import ListingLinkDialog from "./ListingLinkDialog";
import MultiPasteDialog from "./MultiPasteDialog";
import BackupDialog from "./BackupDialog";

type Filter = "all" | "favorites" | "weak" | "reused" | AccountStatus;
type Sort = "name" | "updated";

const STATUS_COLOR: Record<AccountStatus, string> = { active: "var(--ok)", unused: "var(--grey)", banned: "var(--orange)", deleted: "var(--bad)" };

interface Props {
  cryptoKey: CryptoKey;
  userId: string;
  email: string;
}

export default function VaultScreen({ cryptoKey, userId, email }: Props) {
  const sync = useMemo(() => new VaultSync(cryptoKey, userId), [cryptoKey, userId]);
  const version = useRef(0);
  const snapshot = useSyncExternalStore(
    (cb) => sync.subscribe(() => { version.current++; cb(); }),
    () => version.current
  );
  const items = useMemo(() => sync.list(), [sync, snapshot]);

  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("name");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ acc: Account; isNew: boolean } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState(false);
  const [gen, setGen] = useState(false);
  const [gmailGen, setGmailGen] = useState(false);
  const [done, setDone] = useState("");
  const flash = (k: string) => {
    setDone(k);
    window.setTimeout(() => setDone((c) => (c === k ? "" : c)), 1200);
  };
  const copyAndFlash = (text: string, k: string) => copySecret(text, toast).then(() => flash(k));
  const [toastMsg, setToastMsg] = useState("");
  const [dialog, setDialog] = useState<"password" | "device" | "autofill" | "update" | "settings" | "listing" | "multipaste" | "backup" | null>(null);
  const [ctx, setCtx] = useState<{ x: number; y: number; acc: Account } | null>(null);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [updateHidden, setUpdateHidden] = useState(false);
  const prefs = useSyncExternalStore(subscribeSettings, settings);
  const [afOn, setAfOn] = useState(true);
  const [afHidden, setAfHidden] = useState(() => localStorage.getItem("av.afBanner") === "hidden");
  const fileRef = useRef<HTMLInputElement>(null);

  const toast = (m: string) => {
    setToastMsg(m);
    window.setTimeout(() => setToastMsg((cur) => (cur === m ? "" : cur)), 3000);
  };

  useEffect(() => {
    sync.start();
    return () => sync.stop();
  }, [sync]);

  // Keep the phone's autofill list in step with the vault.
  useEffect(() => syncAutofill(items), [items]);

  // "Save login": store sign-ins the user chose to save from a prompt.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => { publishKnownLogins(items); }, [items]);
  useEffect(() => {
    let busy = false;
    const store = async (logins: PendingLogin[]) => {
      for (const l of logins) {
        const r = applyLogin(itemsRef.current, l);
        if (!r) continue;
        try {
          await sync.save(r.acc);
          success();
          toast(r.kind === "new" ? `Saved login · ${r.acc.email || r.acc.label}` : `Updated password · ${r.acc.email}`);
        } catch (e) {
          toast(`Save failed: ${(e as Error).message}`);
        }
      }
    };
    const drain = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try { await store(await takePendingLogins()); } finally { busy = false; }
    };
    drain();
    document.addEventListener("visibilitychange", drain);
    const off = onSaveLogin((l) => store([l]));
    return () => { document.removeEventListener("visibilitychange", drain); off(); };
  }, [sync]);

  // Re-check whether autofill is switched on whenever the app comes back to the front.
  useEffect(() => {
    if (!autofillAvailable) return;
    const check = () => document.visibilityState === "visible" && autofillStatus().then((s) => setAfOn(s.enabled));
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);

  // Look for a new version shortly after opening (and every 6 hours while open).
  useEffect(() => {
    if (!updatesSupported || !prefs.autoUpdateCheck) return;
    const run = () => checkForUpdate().then((u) => u.available && setUpdate(u)).catch(() => {});
    const t = window.setTimeout(run, 4000);
    const iv = window.setInterval(run, 6 * 3600_000);
    return () => { window.clearTimeout(t); window.clearInterval(iv); };
  }, [prefs.autoUpdateCheck]);

  function toggleReveal(id: string) {
    const n = new Set(revealed);
    n.has(id) ? n.delete(id) : n.add(id);
    setRevealed(n);
  }

  async function removeAccount(a: Account) {
    if (!(await ask("Delete this entry?", { message: `${a.email || a.label} and its password will be removed from all your devices.`, confirm: "Delete", danger: true }))) return;
    await sync.remove(a.id);
    toast("Entry deleted");
  }

  function menuFor(a: Account): MenuEntry[] {
    const shown = prefs.revealPasswords !== revealed.has(a.id);
    return [
      { label: ebayAutoSignIn ? "Sign in to eBay" : "Open eBay sign-in", icon: "login", disabled: !a.email, onClick: () => openEbay(a).then(toast).catch((e) => toast(`eBay failed: ${e.message}`)) },
      ...(isPopup ? [{ label: "Fill on this page", icon: "bolt", disabled: !a.email, onClick: () => fillCurrentTab(a.email, a.password).catch((e: Error) => toast(e.message)) }] : []),
      "sep",
      { label: "Copy email", icon: "at", disabled: !a.email, onClick: () => copyAndFlash(a.email, a.id + "e") },
      { label: "Copy password", icon: "key", disabled: !a.password, onClick: () => copyAndFlash(a.password, a.id + "p") },
      { label: "Copy email + password", icon: "both", disabled: !a.email || !a.password, onClick: () => copySecret(`${a.email}\t${a.password}`, toast) },
      { label: shown ? "Hide password" : "Show password", icon: shown ? "eyeOff" : "eye", disabled: !a.password, onClick: () => toggleReveal(a.id) },
      "sep",
      { label: "Edit", icon: "edit", onClick: () => setEditing({ acc: a, isNew: false }) },
      { label: a.favorite ? "Remove from favorites" : "Add to favorites", icon: "star", onClick: () => sync.save({ ...a, favorite: !a.favorite }).then(() => success()) },
      { label: selected.has(a.id) ? "Unselect" : "Select", icon: "select", onClick: () => { const n = new Set(selected); n.has(a.id) ? n.delete(a.id) : n.add(a.id); setSelected(n); } },
      { section: "Mark as" },
      ...STATUSES.map((st) => ({ label: st.label, color: STATUS_COLOR[st.value], checked: a.status === st.value, onClick: () => a.status !== st.value && quickStatus(a, st.value) })),
      "sep",
      { label: "Delete entry", icon: "trash", danger: true, onClick: () => removeAccount(a) },
    ];
  }

  async function signOut() {
    if (!(await ask("Sign out?", { message: "You'll need your email and password to sign back in on this device.", confirm: "Sign out" }))) return;
    forgetVaultKey(userId);
    clearAutofill();
    localStorage.removeItem(`av.cache.${userId}`);
    await sb().auth.signOut();
  }

  const reuse = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((a) => a.password && m.set(a.password, (m.get(a.password) ?? 0) + 1));
    return m;
  }, [items]);
  const isWeak = (a: Account) => !!a.password && strength(a.password).score < 2;
  const isReused = (a: Account) => !!a.password && (reuse.get(a.password) ?? 0) > 1;

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length, favorites: 0, weak: 0, reused: 0 };
    STATUSES.forEach((s) => (c[s.value] = 0));
    for (const a of items) {
      c[a.status] = (c[a.status] ?? 0) + 1;
      if (a.favorite) c.favorites++;
      if (isWeak(a)) c.weak++;
      if (isReused(a)) c.reused++;
    }
    return c;
  }, [items, reuse]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = items.filter((a) => {
      if (filter === "favorites" && !a.favorite) return false;
      if (filter === "weak" && !isWeak(a)) return false;
      if (filter === "reused" && !isReused(a)) return false;
      if (STATUSES.some((s) => s.value === filter) && a.status !== filter) return false;
      if (!q) return true;
      return [a.label, a.email, a.ebayUser, a.notes, a.recoveryEmail, a.recoveryPhone, ...a.tags].some((f) => f?.toLowerCase().includes(q));
    });
    list = list.sort((x, y) => {
      if (x.favorite !== y.favorite) return x.favorite ? -1 : 1;
      if (sort === "updated") return y.updatedAt.localeCompare(x.updatedAt);
      return (x.label || x.email).localeCompare(y.label || y.email);
    });
    return list;
  }, [items, filter, query, sort, reuse]);

  async function bulkStatus(status: AccountStatus) {
    const targets = items.filter((a) => selected.has(a.id));
    await Promise.all(targets.map((a) => sync.save({ ...a, status })));
    setSelected(new Set());
    success();
    toast(`Marked ${targets.length} as ${STATUSES.find((s) => s.value === status)!.label}`);
  }

  async function quickStatus(a: Account, status: AccountStatus) {
    try {
      await sync.save({ ...a, status });
      success();
    } catch (e) {
      toast(`Save failed: ${(e as Error).message}`);
    }
  }

  async function importFile(f: File) {
    const accs = fromCsv(await f.text());
    if (!accs.length) return toast("No accounts found in that file");
    const existing = new Set(items.map((a) => a.email.toLowerCase()));
    const fresh = accs.filter((a) => !existing.has(a.email.toLowerCase()));
    if (!(await ask(`Import ${fresh.length} new account${fresh.length === 1 ? "" : "s"}?`, { message: accs.length - fresh.length ? `${accs.length - fresh.length} already in your vault will be skipped.` : undefined, confirm: "Import" }))) return;
    for (const a of fresh) await sync.save(a);
    toast(`Imported ${fresh.length} account(s)`);
  }

  const syncLabel =
    sync.state === "syncing" ? "Syncing…" : sync.waiting ? `${sync.waiting} change${sync.waiting === 1 ? "" : "s"} waiting to sync` : sync.state === "offline" ? "Offline" : sync.state === "error" ? "Sync error" : sync.lastSynced ? `Synced ${relTime(sync.lastSynced.toISOString())}` : "";

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "favorites", label: "★ Favorites" },
    ...STATUSES.map((s) => ({ id: s.value as Filter, label: s.label })),
    { id: "weak", label: "⚠ Weak" },
    { id: "reused", label: "⚠ Reused" },
  ];

  return (
    <div className="app">
      <header>
        <div className="brand"><Logo size={30} /> <span className="hname"><small>Hunter's</small> Account <span className="gradtext">Security System</span></span></div>
        <input className="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className={`sync ${sync.state}`} onClick={() => sync.pull()} title="Sync now">{syncLabel}</span>
        {ext && <button onClick={() => setDialog("listing")} title="Copy an eBay listing"><Icon name="tag" /></button>}
        <button onClick={() => setGmailGen(true)} title="Gmail generator"><Icon name="mail" /></button>
        <div className="menuwrap">
          <button title="Menu" onClick={() => setMenu(!menu)}><Icon name="menu" /></button>
          {menu && (
            <div className="menu" onClick={() => setMenu(false)}>
              <div className="muted small pad">{email}</div>
              {autofillAvailable && <button onClick={() => setDialog("autofill")}>eBay autofill {afOn ? "✓" : ""}</button>}
              {ext && <button onClick={() => setDialog("listing")}>Copy eBay listing from link</button>}
              {ext && <button onClick={() => setDialog("multipaste")}>Paste listing to several accounts</button>}
              <button onClick={() => setGmailGen(true)}>Gmail generator</button>
              <button onClick={() => setGen(true)}>Password generator</button>
              <button onClick={() => fileRef.current?.click()}>Import CSV (Google / Chrome export)</button>
              <button
                onClick={async () => {
                  if (await ask("Export passwords?", { message: "The file is NOT encrypted. Anyone who gets it can read your passwords.", confirm: "Export", danger: true }))
                    download(`account-vault-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(items));
                }}
              >
                Export CSV
              </button>
              {!isBuiltInConfig() && <button onClick={() => setDialog("device")}>Set up another device</button>}
              {updatesSupported && <button onClick={() => setDialog("update")}>Check for updates {update ? "•" : ""}</button>}
              <button onClick={() => setDialog("backup")}>
                Backup / restore {!settings().lastBackup || Date.now() - Date.parse(settings().lastBackup) > 14 * 86400_000 ? "•" : ""}
              </button>
              <button onClick={() => setDialog("settings")}>Settings</button>
              {isPopup && <button onClick={openFullTab}>Open in a full tab</button>}
              <button onClick={signOut}>Sign out</button>
              <div className="muted small pad version">Version {APP_VERSION}</div>
            </div>
          )}
        </div>
        <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ""; }} />
      </header>

      <nav className="filters">
        {filters.map((f) => (
          <button key={f.id} className={`chip ${filter === f.id ? "on" : ""}`} onClick={() => setFilter(f.id)}>
            {f.label} <span className="count">{counts[f.id] ?? 0}</span>
          </button>
        ))}
        <Select
          className="sort"
          title="Sort by"
          value={sort}
          onChange={setSort}
          options={[{ value: "name", label: "A–Z" }, { value: "updated", label: "Newest" }]}
        />
      </nav>

      {selected.size > 0 && (
        <div className="bulk">
          <b>{selected.size} selected</b>
          <span className="muted">Mark as:</span>
          {STATUSES.map((s) => (
            <button key={s.value} className={`pill st-${s.value}`} onClick={() => bulkStatus(s.value)}>{s.label}</button>
          ))}
          {ext && <button className="pill" onClick={() => setDialog("multipaste")}>Paste listing to these</button>}
          <button className="ghost" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      <main className="list">
        {update && !updateHidden && (
          <div className="banner update">
            <Icon name="update" size={22} />
            <div className="bannertext">
              <b>Update available · v{update.latest}</b>
              <span className="muted small">Get the newest version in one tap.</span>
            </div>
            <button className="primary" onClick={() => setDialog("update")}>Update</button>
            <button className="ghost x" title="Later" onClick={() => setUpdateHidden(true)}>×</button>
          </div>
        )}
        {autofillAvailable && !afOn && !afHidden && items.length > 0 && (
          <div className="banner">
            <Icon name="bolt" size={22} />
            <div className="bannertext">
              <b>Sign in to eBay in one tap</b>
              <span className="muted small">Turn on autofill so eBay offers your saved accounts.</span>
            </div>
            <button className="primary" onClick={() => setDialog("autofill")}>Set up</button>
            <button className="ghost x" title="Hide" onClick={() => { setAfHidden(true); localStorage.setItem("av.afBanner", "hidden"); }}>×</button>
          </div>
        )}
        {visible.length === 0 && (
          <div className="empty">
            {items.length === 0 ? (
              <>
                <div className="logo"><Logo size={72} /></div>
                <h2>No accounts yet</h2>
                <p className="muted small">Add your first Google account with the + button, or import a CSV from the ☰ menu.</p>
                <div className="row"><button className="primary" onClick={() => setEditing({ acc: blankAccount(), isNew: true })}>+ Add account</button><button onClick={() => setGmailGen(true)}>✉ Gmail generator</button></div>
              </>
            ) : (
              <p className="muted">Nothing matches this filter.</p>
            )}
          </div>
        )}
        {visible.map((a, i) => {
          const shown = prefs.revealPasswords !== revealed.has(a.id);
          return (
            <div
              key={a.id}
              className={`item st-${a.status} ${ctx?.acc.id === a.id ? "ctxon" : ""}`}
              style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
              onContextMenu={(e) => {
                if ((e.target as HTMLElement).closest("input")) return;
                e.preventDefault();
                setCtx({ x: e.clientX, y: e.clientY, acc: a });
              }}
            >
              <input
                type="checkbox"
                checked={selected.has(a.id)}
                onChange={(e) => {
                  const n = new Set(selected);
                  e.target.checked ? n.add(a.id) : n.delete(a.id);
                  setSelected(n);
                }}
              />
                            <div className="info" onClick={() => setEditing({ acc: a, isNew: false })}>
                <div className="title">
                  {a.favorite && <span className="fav">★</span>}
                  <span className="email">{a.email || a.label}</span>
                </div>
                {a.ebayUser && (
                  <div className="ebayuser" title="eBay username">
                    <Icon name="tag" size={12} /> {a.ebayUser}
                  </div>
                )}
                <div className="pw">
                  <span className="mono">{shown ? a.password || "—" : a.password ? "••••••••••" : "no password"}</span>
                  {isWeak(a) && <span className="badge bad">weak</span>}
                  {isReused(a) && <span className="badge bad">reused</span>}
                </div>
              </div>
              <div className="actions">
                <Select
                  className="statussel"
                  title="Mark account as"
                  value={a.status}
                  onChange={(v) => quickStatus(a, v)}
                  options={STATUSES.map((s) => ({ value: s.value, label: s.label, color: STATUS_COLOR[s.value] }))}
                />
                <div className="row">
                  <button
                    title={ebayAutoSignIn ? "Sign in to eBay with this account" : "Copy email and open eBay sign-in"}
                    className="ebay"
                    disabled={!a.email}
                    onClick={() => openEbay(a).then(toast).catch((e) => toast(`eBay failed: ${e.message}`))}
                  >
                    <Icon name="login" size={16} /> eBay
                  </button>
                  {isPopup && (
                    <button title="Fill this login on the page you're on" className="fill" disabled={!a.email} onClick={() => fillCurrentTab(a.email, a.password).catch((e: Error) => toast(e.message))}>
                      <Icon name="bolt" />
                    </button>
                  )}
                  <button title="Copy email" className={done === a.id + "e" ? "done" : ""} onClick={() => copyAndFlash(a.email, a.id + "e")}><Icon name={done === a.id + "e" ? "check" : "at"} /></button>
                  <button title="Copy password" className={done === a.id + "p" ? "done" : ""} onClick={() => copyAndFlash(a.password, a.id + "p")} disabled={!a.password}><Icon name={done === a.id + "p" ? "check" : "key"} /></button>
                  <button title={shown ? "Hide" : "Show"} onClick={() => toggleReveal(a.id)}>
                    <Icon name={shown ? "eyeOff" : "eye"} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </main>

      <button className="fab" title="Add account" onClick={() => setEditing({ acc: blankAccount(), isNew: true })}>+</button>

      {editing && (
        <AccountEditor
          initial={editing.acc}
          isNew={editing.isNew}
          reusedCount={(editing.acc.password && (reuse.get(editing.acc.password) ?? 0) - 1) || 0}
          onSave={(a) => sync.save(a)}
          onRemove={() => sync.remove(editing.acc.id)}
          onClose={() => setEditing(null)}
          toast={toast}
        />
      )}
      {gen && <Generator onClose={() => setGen(false)} />}
      {gmailGen && (
        <GmailGenerator
          copy={(t) => copySecret(t, () => toast("Copied"))}
          onClose={() => setGmailGen(false)}
          onUse={(email, password) => {
            setGmailGen(false);
            setEditing({ acc: { ...blankAccount(), email, password, status: "active" }, isNew: true });
          }}
        />
      )}
      {dialog === "password" && <PasswordDialog userId={userId} onClose={() => setDialog(null)} toast={toast} />}
      {dialog === "device" && <DeviceDialog onClose={() => setDialog(null)} toast={toast} />}
      {dialog === "autofill" && <AutofillDialog enabled={afOn} onClose={() => setDialog(null)} />}
      {dialog === "listing" && <ListingLinkDialog onClose={() => setDialog(null)} />}
      {dialog === "backup" && (
        <BackupDialog
          items={items}
          toast={toast}
          onClose={() => setDialog(null)}
          onRestore={async (accs) => {
            for (const a of accs) await sync.save({ ...blankAccount(), ...a });
          }}
        />
      )}
      {dialog === "multipaste" && <MultiPasteDialog accounts={items} preselected={selected} onClose={() => setDialog(null)} />}
      {dialog === "update" && <UpdateDialog initial={update ?? undefined} onClose={() => setDialog(null)} onSettings={() => setDialog("settings")} />}
      {dialog === "settings" && (
        <SettingsDialog
          email={email}
          onClose={() => setDialog(null)}
          onUpdates={() => setDialog("update")}
          onChangePassword={() => setDialog("password")}
          onSignOut={() => { setDialog(null); signOut(); }}
        />
      )}
      {ctx && <ContextMenu x={ctx.x} y={ctx.y} title={ctx.acc.email || ctx.acc.label || "Account"} entries={menuFor(ctx.acc)} onClose={() => setCtx(null)} />}
      {toastMsg && <div key={toastMsg} className={`toast ${/fail|no accounts|error/i.test(toastMsg) ? "bad" : ""}`}>{toastMsg}</div>}
    </div>
  );
}

function PasswordDialog({ userId, onClose, toast }: { userId: string; onClose: () => void; toast: (m: string) => void }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="modal" onClick={onClose}>
      <form
        className="card narrow"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (pw !== pw2) return setError("Passwords don't match.");
          setBusy(true);
          try {
            await changePassword(userId, pw);
            toast("Password changed. Use the new one on your other devices next time you sign in.");
            onClose();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2>Change password</h2>
        <label>New password<PasswordInput required minLength={8} autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <label>Confirm new password<PasswordInput required value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
        {error && <p className="error">{error}</p>}
        <div className="row spread">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
        </div>
      </form>
    </div>
  );
}

function DeviceDialog({ onClose, toast }: { onClose: () => void; toast: (m: string) => void }) {
  const code = makeSetupCode(getConfig()!);
  return (
    <div className="modal" onClick={onClose}>
      <div className="card narrow" onClick={(e) => e.stopPropagation()}>
        <h2>Set up another device</h2>
        <p className="muted small">Install the app on your other device, paste this code when it asks, then sign in with the same email and password.</p>
        <div className="genout mono small">{code}</div>
        <div className="row spread">
          <button className="ghost" onClick={onClose}>Close</button>
          <button className="primary" onClick={() => navigator.clipboard.writeText(code).then(() => toast("Setup code copied"))}>Copy code</button>
        </div>
      </div>
    </div>
  );
}

function AutofillDialog({ enabled, onClose }: { enabled: boolean; onClose: () => void }) {
  return (
    <div className="modal" onClick={onClose}>
      <div className="card narrow" onClick={(e) => e.stopPropagation()}>
        <h2>eBay autofill</h2>
        <div className={`afstatus ${enabled ? "on" : ""}`}>
          <span className="dot" />
          {enabled ? "Autofill is on" : "Autofill is off"}
        </div>
        <ol className="steps">
          <li>
            Tap <b>Turn on autofill</b> and choose <b>Hunter's Account Security System</b>.
          </li>
          <li>
            Open eBay and tap the email box. Your saved accounts pop up. Pick one and it's filled in.
          </li>
          <li>On the next screen, tap the password box and pick the same account again.</li>
        </ol>
        <p className="muted small">
          Using eBay in <b>Chrome</b>? Also open Chrome → Settings → <b>Autofill services</b> → choose <b>Autofill using another service</b>, then restart Chrome.
          Banned and Deleted accounts aren't offered.
        </p>
        <div className="row dialog-actions">
          <button className="ghost" onClick={onClose}>Close</button>
          <button className="primary" onClick={() => openAutofillSettings()}>{enabled ? "Change setting" : "Turn on autofill"}</button>
        </div>
      </div>
    </div>
  );
}
