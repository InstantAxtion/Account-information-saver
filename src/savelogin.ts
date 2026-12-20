// "Save login": sign-ins the user chose to save from a prompt (browser extension bar,
// Windows eBay window bar, or Android's own "Save to …?" sheet) arrive here and are
// stored in the vault by the open app.
import { Capacitor } from "@capacitor/core";
import { Bridge } from "./autofill";
import { blankAccount, type Account } from "./types";
import { ext } from "./extension";

export interface PendingLogin {
  email: string;
  password: string;
  site?: string;
}

const isAndroid = Capacitor.getPlatform() === "android";

interface DesktopSave {
  onSaveLogin?(cb: (l: PendingLogin) => void): () => void;
  setKnownLogins?(hashes: string[]): void;
}
const desktop = (window as unknown as { desktop?: DesktopSave }).desktop;

/** Logins waiting to be stored (Android + extension). */
export async function takePendingLogins(): Promise<PendingLogin[]> {
  try {
    if (isAndroid) return JSON.parse((await Bridge.takePending()).json || "[]");
    if (ext) {
      // Drain any queued logins left by older versions once.
      const legacy = (await ext.storage.local.get("pending")).pending as PendingLogin[] | undefined;
      if (legacy) await ext.storage.local.remove("pending");
      await ext.storage.local.remove("known");
      const { pending = [] } = (await ext.storage.session.get("pending")) as { pending?: PendingLogin[] };
      if (pending.length) await ext.storage.session.set({ pending: [] });
      ext.action?.setBadgeText({ text: "" });
      return [...(legacy || []), ...pending];
    }
  } catch {
    /* nothing waiting */
  }
  return [];
}

/** Windows: the eBay windows send logins as soon as "Save login" is clicked. */
export function onSaveLogin(cb: (l: PendingLogin) => void): () => void {
  return desktop?.onSaveLogin ? desktop.onSaveLogin(cb) : () => {};
}

export async function loginHash(email: string, password: string) {
  const data = new TextEncoder().encode(`${email.trim().toLowerCase()}\n${password}`);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(h.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Lets the prompts skip logins that are already saved (only short hashes are shared, never passwords). */
export async function publishKnownLogins(items: Account[]) {
  if (!ext && !desktop?.setKnownLogins) return;
  const hashes = await Promise.all(items.filter((a) => a.password).map((a) => loginHash(a.email, a.password)));
  if (ext) ext.storage.session.set({ known: hashes }).catch(() => {});
  desktop?.setKnownLogins?.(hashes);
}

/** Decides what saving a login does: add a new entry, update an existing one's password, or nothing. */
export function applyLogin(items: Account[], l: PendingLogin): { acc: Account; kind: "new" | "updated" } | null {
  const email = l.email.trim();
  if (!l.password) return null;
  const existing = email ? items.find((a) => a.email.trim().toLowerCase() === email.toLowerCase()) : undefined;
  if (existing) {
    if (existing.password === l.password) return null;
    return { acc: { ...existing, password: l.password }, kind: "updated" };
  }
  const site = l.site?.replace(/^www\./, "");
  return { acc: { ...blankAccount(), email, password: l.password, label: email ? "" : site || "Saved login", notes: site ? `Saved from ${site}` : "" }, kind: "new" };
}
