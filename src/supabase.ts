import { createClient, SupabaseClient } from "@supabase/supabase-js";

const CONFIG_KEY = "av.config";

export interface BackendConfig {
  url: string;
  anonKey: string;
}

// Only accept hosted Supabase projects and client keys. JWT inspection here
// prevents accidental use of a privileged key. Supabase verifies the signature.
export function validConfig(c: BackendConfig): boolean {
  if (!c || typeof c.url !== "string" || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(c.url)) return false;
  if (typeof c.anonKey !== "string") return false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(c.anonKey)) return true;
  try {
    const parts = c.anonKey.split(".");
    return parts.length === 3 && JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "anon";
  } catch {
    return false;
  }
}

/** Build-time config (from .env) wins; otherwise the user enters it once in the app. */
export function getConfig(): BackendConfig | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (url && anonKey && validConfig({ url, anonKey })) return { url, anonKey };
  const raw = localStorage.getItem(CONFIG_KEY);
  try {
    const config = raw && JSON.parse(raw);
    return validConfig(config) ? config : null;
  } catch {
    return null;
  }
}

export function isBuiltInConfig(): boolean {
  return validConfig({ url: import.meta.env.VITE_SUPABASE_URL, anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY });
}

export function saveConfig(c: BackendConfig | null) {
  if (c) localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
  else localStorage.removeItem(CONFIG_KEY);
  client = null;
}

let client: SupabaseClient | null = null;

export function sb(): SupabaseClient {
  if (!client) {
    const c = getConfig();
    if (!c) throw new Error("Sync server is not configured");
    client = createClient(c.url, c.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
  }
  return client;
}

/** A single string that carries the server details, so another device can be set up with one paste. */
export function makeSetupCode(c: BackendConfig): string {
  return "AV1-" + btoa(JSON.stringify({ u: c.url, k: c.anonKey }));
}

export function parseSetupCode(code: string): BackendConfig | null {
  const m = code.trim().match(/^AV1-(.+)$/);
  if (!m) return null;
  try {
    const o = JSON.parse(atob(m[1]));
    const config = { url: o.u, anonKey: o.k };
    return validConfig(config) ? config : null;
  } catch {
    return null;
  }
}
