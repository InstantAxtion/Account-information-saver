import { Capacitor, registerPlugin } from "@capacitor/core";
import type { Account } from "./types";

interface AutofillBridge {
  setCredentials(o: { json: string }): Promise<void>;
  clear(): Promise<void>;
  status(): Promise<{ supported: boolean; enabled: boolean }>;
  openSettings(): Promise<void>;
  takePending(): Promise<{ json: string }>;
}

export const Bridge = registerPlugin<AutofillBridge>("AutofillBridge");

/** Android only: the app can act as the phone's autofill service. */
export const autofillAvailable = Capacitor.getPlatform() === "android";

/** Accounts offered by autofill: everything except Banned / Deleted, favorites first. */
export function syncAutofill(items: Account[]) {
  if (!autofillAvailable) return;
  const list = items
    .filter((a) => a.email && a.status !== "deleted" && a.status !== "banned")
    .sort((x, y) => Number(y.favorite) - Number(x.favorite) || x.email.localeCompare(y.email))
    .map((a) => ({ email: a.email, password: a.password }));
  Bridge.setCredentials({ json: JSON.stringify(list) }).catch(() => {});
}

export function clearAutofill() {
  if (autofillAvailable) Bridge.clear().catch(() => {});
}

export async function autofillStatus() {
  if (!autofillAvailable) return { supported: false, enabled: false };
  try {
    return await Bridge.status();
  } catch {
    return { supported: false, enabled: false };
  }
}

export function openAutofillSettings() {
  return Bridge.openSettings();
}
