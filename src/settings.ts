// Per-device preferences (theme, haptics, clipboard, updates). Stored in localStorage.

export interface Theme {
  id: string;
  name: string;
  bg: string; // page background
  a1: string; // light accent
  a2: string; // main accent
  a3: string; // second accent
  text: string; // accent-tinted text
  s1: string; // dialog surface (top)
  s2: string; // dialog surface (bottom)
}

export const THEMES: Theme[] = [
  { id: "violet", name: "Violet", bg: "#08080f", a1: "#a78bfa", a2: "#7c5cff", a3: "#22d3ee", text: "#c4b5fd", s1: "#1a1830", s2: "#121122" },
  { id: "ocean", name: "Ocean", bg: "#050b12", a1: "#7dd3fc", a2: "#2563eb", a3: "#2dd4bf", text: "#a5d8ff", s1: "#13202f", s2: "#0c151f" },
  { id: "emerald", name: "Emerald", bg: "#050c09", a1: "#6ee7b7", a2: "#059669", a3: "#a3e635", text: "#a7f3d0", s1: "#13241d", s2: "#0c1813" },
  { id: "sunset", name: "Sunset", bg: "#0f0808", a1: "#fdba74", a2: "#f43f5e", a3: "#facc15", text: "#fecdd3", s1: "#2a1619", s2: "#1c0f11" },
  { id: "crimson", name: "Crimson", bg: "#0d0507", a1: "#fca5a5", a2: "#dc2626", a3: "#f472b6", text: "#fecaca", s1: "#2a1215", s2: "#1b0b0e" },
  { id: "rose", name: "Rose", bg: "#0e070d", a1: "#f9a8d4", a2: "#db2777", a3: "#c084fc", text: "#fbcfe8", s1: "#281424", s2: "#1a0d18" },
  { id: "gold", name: "Gold", bg: "#0c0a05", a1: "#fde68a", a2: "#d97706", a3: "#fbbf24", text: "#fde68a", s1: "#27210f", s2: "#19150a" },
  { id: "midnight", name: "Midnight", bg: "#000000", a1: "#e5e7eb", a2: "#6b7280", a3: "#f9fafb", text: "#e5e7eb", s1: "#18181b", s2: "#0e0e10" },
];

export interface Settings {
  theme: string;
  haptics: boolean;
  clipboardSeconds: number; // 0 = never clear
  autoUpdateCheck: boolean;
  revealPasswords: boolean;
  updateToken: string; // read-only GitHub key for downloading updates from the private repo
  lastBackup: string; // when a backup file was last made on this device
  lock: boolean; // Android: ask for fingerprint / screen lock to open the app
}

const DEFAULTS: Settings = { theme: "violet", haptics: true, clipboardSeconds: 30, autoUpdateCheck: true, revealPasswords: false, updateToken: "", lastBackup: "", lock: false };
const KEY = "av.settings";

let current: Settings = load();
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings = () => current;

export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  if (patch.theme) applyTheme();
  listeners.forEach((l) => l());
}

export function subscribeSettings(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

const rgb = (hex: string) => {
  const h = hex.replace("#", "").slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(", ");
};

/** Writes the theme's colors into CSS variables on <html>. */
export function applyTheme() {
  const t = THEMES.find((x) => x.id === current.theme) ?? THEMES[0];
  const s = document.documentElement.style;
  s.setProperty("--bg", t.bg);
  s.setProperty("--a1", t.a1);
  s.setProperty("--a2", t.a2);
  s.setProperty("--a3", t.a3);
  s.setProperty("--a1rgb", rgb(t.a1));
  s.setProperty("--a2rgb", rgb(t.a2));
  s.setProperty("--a3rgb", rgb(t.a3));
  s.setProperty("--atext", t.text);
  s.setProperty("--s1", t.s1.slice(0, 7));
  s.setProperty("--s2", t.s2);
  s.setProperty("--panelrgb", rgb(t.s1));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.bg);
}
