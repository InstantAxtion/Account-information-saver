import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { settings } from "./settings";
import { ext, extVersion } from "./extension";

// New builds are published by CI as GitHub Releases ("v1.0.<build>") in the private repo.
// Each device reads them with a read-only GitHub key saved in Settings → Updates.
const REPO = "InstantAxtion/Account-information-saver";
export const TOKEN_PAGE = "https://github.com/settings/personal-access-tokens/new";

interface UpdaterPlugin {
  version(): Promise<{ version: string }>;
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  downloadAndInstall(o: { url: string; token?: string }): Promise<void>;
  addListener(e: "progress", cb: (p: { percent: number }) => void): Promise<PluginListenerHandle>;
}
const Updater = registerPlugin<UpdaterPlugin>("Updater");

interface DesktopUpdater {
  updateCheck(token?: string): Promise<{ available: boolean; version?: string; current: string; error?: string }>;
  updateInstall(token?: string): Promise<void>;
  onUpdateProgress(cb: (percent: number) => void): () => void;
}
const desktop = (window as unknown as { desktop?: Partial<DesktopUpdater> }).desktop;

const isAndroid = Capacitor.getPlatform() === "android";
const isDesktop = typeof desktop?.updateCheck === "function";
const isExt = !!ext;

/** Whether this copy of the app can update itself (Windows app, Android app, browser extension). */
export const updatesSupported = isAndroid || isDesktop || isExt;

export const APP_VERSION: string = (isExt && extVersion()) || __APP_VERSION__;

export const NEEDS_KEY = "Add your GitHub update key in Settings → Updates.";

export interface UpdateInfo {
  available: boolean;
  current: string;
  latest?: string;
  error?: string;
  needsKey?: boolean;
  apkUrl?: string;
}

/** "1.0.12" > "1.0.9" */
export function newer(a: string, b: string) {
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

const token = () => settings().updateToken.trim();

/** Checks the key against GitHub (for the Settings screen). */
export async function testUpdateKey(t: string): Promise<string | null> {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${t.trim()}` }, cache: "no-store" });
    if (r.ok) return null;
    if (r.status === 401) return "GitHub says this key isn't valid (typo, or it expired).";
    if (r.status === 403 || r.status === 404) return "This key can't see the app's repository. Give it access to Account-information-saver with Contents: Read-only.";
    return `GitHub said ${r.status}`;
  } catch {
    return "Couldn't reach GitHub. Check your internet.";
  }
}

export async function checkForUpdate(): Promise<UpdateInfo> {
  const t = token();
  if (isDesktop) {
    if (!t) return { available: false, current: APP_VERSION, error: NEEDS_KEY, needsKey: true };
    const r = await desktop!.updateCheck!(t);
    return { available: r.available, current: r.current, latest: r.version, error: r.error, needsKey: /key/i.test(r.error || "") };
  }
  if (!isAndroid && !isExt) return { available: false, current: APP_VERSION };
  let current = APP_VERSION;
  if (isAndroid) {
    try {
      current = (await Updater.version()).version || current;
    } catch {
      /* plugin missing in very old builds */
    }
  }
  if (!t) return { available: false, current, error: NEEDS_KEY, needsKey: true };
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${t}` },
      cache: "no-store",
    });
    if (res.status === 401 || res.status === 403) return { available: false, current, error: "Your GitHub update key doesn't work any more. Add a new one in Settings → Updates.", needsKey: true };
    if (res.status === 404) return { available: false, current, error: "No published updates yet (or the key can't see the repository)." };
    if (!res.ok) return { available: false, current, error: `Update server said ${res.status}` };
    const rel = (await res.json()) as { tag_name: string; assets: { name: string; url: string }[] };
    const wanted = isExt ? (/firefox/i.test(navigator.userAgent) ? "Firefox.zip" : "Chrome.zip") : ".apk";
    const apk = rel.assets.find((a) => a.name.endsWith(wanted));
    const latest = rel.tag_name.replace(/^v/, "");
    return { available: !!apk && newer(latest, current), current, latest, apkUrl: apk?.url };
  } catch {
    return { available: false, current, error: "Couldn't reach the update server. Check your internet." };
  }
}

/** Extension: saves the new zip to Downloads (an unpacked extension can't replace its own files). */
async function downloadExtension(url: string, onProgress: (percent: number) => void): Promise<string> {
  const res = await fetch(url, { headers: { Accept: "application/octet-stream", Authorization: `Bearer ${token()}` } });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body!.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as Uint8Array<ArrayBuffer>);
    got += value.length;
    if (total) onProgress(Math.round((got / total) * 100));
  }
  const name = url.includes("Firefox") || /firefox/i.test(navigator.userAgent) ? "Hunters-Account-Security-System-Firefox.zip" : "Hunters-Account-Security-System-Chrome.zip";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(parts, { type: "application/zip" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return /firefox/i.test(navigator.userAgent)
    ? `Saved ${name} to Downloads. Open about:debugging → This Firefox → Load Temporary Add-on and pick it.`
    : `Saved ${name} to Downloads. Unzip it over your extension folder (replace files), then press ↻ on this extension in chrome://extensions.`;
}

/** Downloads the update and starts installing it. Windows restarts into the new version. */
export async function installUpdate(info: UpdateInfo, onProgress: (percent: number) => void): Promise<string | void> {
  if (isExt) {
    if (!info.apkUrl) throw new Error("No extension file in this release");
    return downloadExtension(info.apkUrl, onProgress);
  }
  if (isDesktop) {
    const off = desktop!.onUpdateProgress!(onProgress);
    try {
      await desktop!.updateInstall!(token());
    } finally {
      off();
    }
    return;
  }
  if (!isAndroid || !info.apkUrl) throw new Error("Updates aren't available here");
  const { allowed } = await Updater.canInstall();
  if (!allowed) {
    await Updater.openInstallSettings();
    throw new Error("Allow this app to install apps, then tap Update again.");
  }
  const sub = await Updater.addListener("progress", (p) => onProgress(p.percent));
  try {
    await Updater.downloadAndInstall({ url: info.apkUrl, token: token() });
  } finally {
    sub.remove();
  }
}
