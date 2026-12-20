// Password-protected backup file of the whole vault (works without the sync server).
import { deriveKey, fromB64, open, PBKDF2_ITERATIONS, randomBytes, seal, toB64 } from "./crypto";
import { Device, isAndroid } from "./device";
import type { Account } from "./types";

const APP = "hunters-account-security-system-backup";

interface BackupFile {
  app: string;
  v: 1;
  createdAt: string;
  count: number;
  salt: string;
  iterations: number;
  iv: string;
  ct: string;
}

export async function makeBackup(accounts: Account[], password: string): Promise<string> {
  const salt = toB64(randomBytes(16));
  const key = await deriveKey(password, salt, PBKDF2_ITERATIONS);
  const sealed = await seal(key, { accounts });
  const file: BackupFile = { app: APP, v: 1, createdAt: new Date().toISOString(), count: accounts.length, salt, iterations: PBKDF2_ITERATIONS, iv: sealed.iv, ct: sealed.ct };
  return JSON.stringify(file, null, 1);
}

/** Reads a backup file. Throws a readable message for a wrong file or a wrong password. */
export async function readBackup(text: string, password: string): Promise<Account[]> {
  let f: BackupFile;
  try {
    f = JSON.parse(text);
  } catch {
    throw new Error("That isn't a backup file.");
  }
  if (f?.app !== APP || !f.salt || !f.iv || !f.ct) throw new Error("That isn't a backup file from this app.");
  fromB64(f.salt); // validates the encoding
  const key = await deriveKey(password, f.salt, f.iterations || PBKDF2_ITERATIONS);
  try {
    const data = await open<{ accounts: Account[] }>(key, { iv: f.iv, ct: f.ct });
    return Array.isArray(data.accounts) ? data.accounts : [];
  } catch {
    throw new Error("Wrong backup password.");
  }
}

export const backupFileName = () => `Hunters-Security-Backup-${new Date().toISOString().slice(0, 10)}.hassbackup`;

/** Windows / browser: download the file. Android: open the share sheet (Drive, Gmail, Files…). */
export async function saveBackupFile(name: string, text: string) {
  if (isAndroid) return Device.shareFile({ name, text });
  const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
