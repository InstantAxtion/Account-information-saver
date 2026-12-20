import { settings } from "./settings";
import type { Account, AccountStatus } from "./types";
import { blankAccount } from "./types";

let clearTimer: number | undefined;

/** Copy to clipboard and wipe it after 30 seconds (if it still holds what we put there). */
export async function copySecret(text: string, onDone?: (msg: string) => void) {
  await navigator.clipboard.writeText(text);
  const secs = settings().clipboardSeconds;
  onDone?.(secs ? `Copied · clears in ${secs >= 60 ? `${secs / 60} min` : `${secs}s`}` : "Copied");
  window.clearTimeout(clearTimer);
  if (!secs) return;
  clearTimer = window.setTimeout(async () => {
    try {
      if ((await navigator.clipboard.readText()) === text) await navigator.clipboard.writeText("");
    } catch {
      await navigator.clipboard.writeText("").catch(() => {});
    }
  }, secs * 1000);
}

// ---------- CSV ----------

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

const EXPORT_COLS: (keyof Account)[] = [
  "label", "email", "password", "status", "favorite", "tags", "recoveryEmail", "recoveryPhone",
  "birthday", "twoFactor", "twoFactorNotes", "lastUsed", "notes", "createdAt", "updatedAt",
];

export function toCsv(items: Account[]): string {
  const lines = [EXPORT_COLS.join(",")];
  for (const a of items) {
    lines.push(
      EXPORT_COLS.map((k) => {
        const v = a[k];
        return esc(Array.isArray(v) ? v.join(";") : String(v ?? ""));
      }).join(",")
    );
  }
  return lines.join("\n");
}

/**
 * Accepts this app's own export, or a Google Password Manager / Chrome export
 * (columns: name,url,username,password,note).
 */
export function fromCsv(text: string): Account[] {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
  const idx = {
    label: col("label", "name", "title"),
    email: col("email", "username", "login", "login_username"),
    password: col("password", "login_password"),
    status: col("status"),
    favorite: col("favorite"),
    tags: col("tags"),
    recoveryEmail: col("recoveryemail", "recovery email"),
    recoveryPhone: col("recoveryphone", "recovery phone"),
    birthday: col("birthday"),
    twoFactor: col("twofactor"),
    twoFactorNotes: col("twofactornotes"),
    lastUsed: col("lastused"),
    notes: col("notes", "note", "extra"),
    url: col("url"),
  };
  const statuses: AccountStatus[] = ["active", "unused", "banned", "deleted"];
  return rows.slice(1).map((r) => {
    const g = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const a = blankAccount();
    a.email = g(idx.email);
    a.label = g(idx.label) || a.email;
    a.password = idx.password >= 0 ? r[idx.password] ?? "" : "";
    const st = g(idx.status).toLowerCase() as AccountStatus;
    if (statuses.includes(st)) a.status = st;
    a.favorite = g(idx.favorite) === "true";
    a.tags = g(idx.tags).split(";").map((t) => t.trim()).filter(Boolean);
    a.recoveryEmail = g(idx.recoveryEmail);
    a.recoveryPhone = g(idx.recoveryPhone);
    a.birthday = g(idx.birthday);
    a.twoFactor = g(idx.twoFactor) === "true";
    a.twoFactorNotes = g(idx.twoFactorNotes);
    a.lastUsed = g(idx.lastUsed);
    a.notes = [g(idx.notes), idx.url >= 0 && g(idx.url) ? `URL: ${g(idx.url)}` : ""].filter(Boolean).join("\n");
    return a;
  }).filter((a) => a.email || a.label);
}

export function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function relTime(iso: string): string {
  if (!iso) return "never";
  const d = (Date.now() - Date.parse(iso)) / 1000;
  if (isNaN(d)) return iso;
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  if (d < 86400 * 30) return `${Math.floor(d / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}
