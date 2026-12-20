import type { RealtimeChannel } from "@supabase/supabase-js";
import { deriveKey, importVaultKey, newVaultKeyRaw, open, PBKDF2_ITERATIONS, randomBytes, seal, toB64 } from "./crypto";
import { sb } from "./supabase";
import type { Account } from "./types";

interface Row {
  id: string;
  iv: string | null;
  ct: string | null;
  removed: boolean;
  updated_at: string;
}

const KEY_CACHE = (uid: string) => `av.key.${uid}`;

interface KeyRow {
  salt: string;
  iterations: number;
  key_iv: string;
  key_ct: string;
}

async function wrap(rawKey: string, password: string): Promise<KeyRow> {
  const salt = toB64(randomBytes(16));
  const wrapping = await deriveKey(password, salt, PBKDF2_ITERATIONS);
  const sealed = await seal(wrapping, rawKey);
  return { salt, iterations: PBKDF2_ITERATIONS, key_iv: sealed.iv, key_ct: sealed.ct };
}

/** The vault key this device remembered at sign-in, if any. */
export async function cachedVaultKey(userId: string): Promise<CryptoKey | null> {
  const raw = localStorage.getItem(KEY_CACHE(userId));
  return raw ? importVaultKey(raw) : null;
}

export function forgetVaultKey(userId: string) {
  localStorage.removeItem(KEY_CACHE(userId));
}

/**
 * Called right after signing in (we have the password then). Fetches the user's vault key,
 * which is stored on the server encrypted with their login password, or creates one the first time.
 * The key is then remembered on this device so the app opens straight to the vault.
 */
export async function setUpVaultKey(userId: string, password: string): Promise<CryptoKey> {
  const { data, error } = await sb().from("vault_keys").select("salt,iterations,key_iv,key_ct").maybeSingle();
  if (error) throw error;
  let raw: string;
  if (data) {
    const row = data as KeyRow;
    try {
      raw = await open<string>(await deriveKey(password, row.salt, row.iterations), { iv: row.key_iv, ct: row.key_ct });
    } catch {
      throw new Error("Your saved data was encrypted with a different password. Sign in with the password you used before.");
    }
  } else {
    raw = await newVaultKeyRaw();
    const { error: e2 } = await sb().from("vault_keys").insert(await wrap(raw, password));
    if (e2) throw e2;
  }
  localStorage.setItem(KEY_CACHE(userId), raw);
  return importVaultKey(raw);
}

/** Change the login password and re-encrypt the vault key with it (the data itself is untouched). */
export async function changePassword(userId: string, newPassword: string) {
  const raw = localStorage.getItem(KEY_CACHE(userId));
  if (!raw) throw new Error("Sign out and back in, then try again.");
  const { data: old, error: e0 } = await sb().from("vault_keys").select("salt,iterations,key_iv,key_ct").maybeSingle();
  if (e0) throw e0;
  // Re-lock the vault key with the new password first; if the sign-in password then
  // can't be changed, put the old lock back so the old password keeps working.
  const { error: e1 } = await sb().from("vault_keys").update(await wrap(raw, newPassword)).eq("user_id", userId);
  if (e1) throw e1;
  const { error } = await sb().auth.updateUser({ password: newPassword });
  if (error) {
    if (old) await sb().from("vault_keys").update(old).eq("user_id", userId);
    throw error;
  }
}

export type SyncState = "idle" | "syncing" | "offline" | "error";

/**
 * Keeps an in-memory, decrypted copy of the vault in sync with the server.
 * - Full fetch on start, then incremental (updated_at > last seen) on focus / interval.
 * - Realtime push from Supabase so other devices update within a second or two.
 * - Encrypted rows are cached locally so the vault opens offline.
 */
export class VaultSync {
  private rows = new Map<string, Row>();
  private items = new Map<string, Account>();
  private cursor = "";
  /** Changes made while offline, sent to the server when the connection is back. */
  private outbox = new Map<string, Omit<Row, "updated_at">>();
  private flushing = false;
  private channel: RealtimeChannel | null = null;
  private timer: number | undefined;
  private listeners = new Set<() => void>();
  state: SyncState = "idle";
  lastSynced: Date | null = null;

  constructor(private key: CryptoKey, private userId: string) {}

  private get cacheKey() {
    return `av.cache.${this.userId}`;
  }
  private get outboxKey() {
    return `av.outbox.${this.userId}`;
  }

  /** Number of changes still waiting to reach the server. */
  get waiting() {
    return this.outbox.size;
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((f) => f());
  }

  list(): Account[] {
    return [...this.items.values()];
  }

  async start() {
    try {
      for (const r of JSON.parse(localStorage.getItem(this.outboxKey) || "[]") as Omit<Row, "updated_at">[]) this.outbox.set(r.id, r);
    } catch {
      localStorage.removeItem(this.outboxKey);
    }
    const cached = localStorage.getItem(this.cacheKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as { cursor: string; rows: Row[] };
        for (const r of parsed.rows) await this.applyRow(r, this.outbox.has(r.id));
        this.cursor = parsed.cursor;
        this.emit();
      } catch {
        localStorage.removeItem(this.cacheKey);
      }
    }
    await this.pull();

    this.channel = sb()
      .channel(`vault-${this.userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "vault_items", filter: `user_id=eq.${this.userId}` },
        async (payload) => {
          const r = payload.new as Row;
          if (r && r.id) {
            await this.applyRow(r);
            this.persist();
            this.emit();
          }
        }
      )
      .subscribe();

    window.addEventListener("focus", this.onWake);
    document.addEventListener("visibilitychange", this.onWake);
    window.addEventListener("online", this.onWake);
    this.timer = window.setInterval(() => this.pull(), 30_000);
  }

  stop() {
    if (this.channel) sb().removeChannel(this.channel);
    window.removeEventListener("focus", this.onWake);
    document.removeEventListener("visibilitychange", this.onWake);
    window.removeEventListener("online", this.onWake);
    window.clearInterval(this.timer);
    this.items.clear();
    this.listeners.clear();
  }

  private onWake = () => {
    if (document.visibilityState === "visible") this.pull();
  };

  private setState(s: SyncState) {
    this.state = s;
    this.emit();
  }

  private async applyRow(r: Row, local = false) {
    const existing = this.rows.get(r.id);
    // Offline rows have no server time (updated_at ""), so they never count as newer or older.
    if (!local && existing && Date.parse(existing.updated_at) > Date.parse(r.updated_at)) return; // stale
    // A change still waiting in the outbox wins over what the server has until it's sent.
    if (!local && this.outbox.has(r.id)) return;
    this.rows.set(r.id, r);
    // Local (offline) rows use this device's clock, so they must not move the sync cursor.
    if (!local && (!this.cursor || Date.parse(r.updated_at) > Date.parse(this.cursor))) this.cursor = r.updated_at;
    if (r.removed || !r.iv || !r.ct) {
      this.items.delete(r.id);
      return;
    }
    try {
      const acc = await open<Account>(this.key, { iv: r.iv, ct: r.ct });
      if (!["active", "unused", "banned", "deleted"].includes(acc.status)) acc.status = "active";
      this.items.set(r.id, { ...acc, id: r.id });
    } catch {
      // Could not decrypt (wrong key / corrupt); skip rather than crash.
    }
  }

  private persist() {
    try {
      localStorage.setItem(this.cacheKey, JSON.stringify({ cursor: this.cursor, rows: [...this.rows.values()] }));
    } catch {
      /* storage full: cache is optional */
    }
  }

  private saveOutbox() {
    localStorage.setItem(this.outboxKey, JSON.stringify([...this.outbox.values()]));
  }

  /** Sends changes made while offline. Returns false if the server still can't be reached. */
  private async flush() {
    if (this.flushing || !this.outbox.size) return true;
    this.flushing = true;
    try {
      for (const row of [...this.outbox.values()]) {
        const { data, error } = await sb().from("vault_items").upsert(row).select("id,iv,ct,removed,updated_at").single();
        if (error) return false;
        if (this.outbox.get(row.id) === row) this.outbox.delete(row.id);
        this.saveOutbox();
        await this.applyRow(data as Row);
      }
      this.persist();
      return true;
    } finally {
      this.flushing = false;
    }
  }

  async pull() {
    if (!navigator.onLine) return this.setState("offline");
    this.setState("syncing");
    try {
      if (!(await this.flush())) throw new Error("Could not send offline changes");
      let q = sb().from("vault_items").select("id,iv,ct,removed,updated_at").order("updated_at");
      if (this.cursor) q = q.gte("updated_at", this.cursor);
      const { data, error } = await q;
      if (error) throw error;
      for (const r of (data ?? []) as Row[]) await this.applyRow(r);
      this.persist();
      this.lastSynced = new Date();
      this.setState("idle");
    } catch (e) {
      console.error(e);
      this.setState(navigator.onLine ? "error" : "offline");
    }
  }

  private async push(row: Omit<Row, "updated_at">) {
    this.setState("syncing");
    const { data, error } = navigator.onLine && !this.outbox.size
      ? await sb().from("vault_items").upsert(row).select("id,iv,ct,removed,updated_at").single()
      : { data: null, error: { message: "offline" } };
    if (error) {
      const offline = !navigator.onLine || this.outbox.size > 0 || /fetch|network|load failed|offline|timed? ?out/i.test(error.message || "");
      if (!offline) {
        this.setState("error");
        throw error;
      }
      // No connection: keep the change on this device and send it later.
      this.outbox.set(row.id, row);
      this.saveOutbox();
      await this.applyRow({ ...row, updated_at: "" }, true);
      this.persist();
      this.setState("offline");
      if (navigator.onLine) window.setTimeout(() => this.pull(), 5000);
      return;
    }
    await this.applyRow(data as Row);
    this.persist();
    this.lastSynced = new Date();
    this.setState("idle");
  }

  async save(acc: Account) {
    const prev = this.items.get(acc.id);
    const next: Account = { ...acc, updatedAt: new Date().toISOString() };
    if (prev && prev.password && prev.password !== next.password) {
      next.passwordHistory = [{ password: prev.password, changedAt: next.updatedAt }, ...(prev.passwordHistory ?? [])].slice(0, 20);
    }
    const sealed = await seal(this.key, next);
    await this.push({ id: acc.id, iv: sealed.iv, ct: sealed.ct, removed: false });
  }

  /** Permanently remove the entry from the vault (on every device). */
  async remove(id: string) {
    await this.push({ id, iv: null, ct: null, removed: true });
  }
}
