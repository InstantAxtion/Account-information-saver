export type AccountStatus = "active" | "unused" | "banned" | "deleted";

export const STATUSES: { value: AccountStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "unused", label: "Unused" },
  { value: "banned", label: "Banned" },
  { value: "deleted", label: "Deleted" },
];

export interface PasswordHistoryEntry {
  password: string;
  changedAt: string;
}

/** Decrypted contents of one vault entry. Never leaves the device unencrypted. */
export interface Account {
  id: string;
  label: string;
  email: string;
  password: string;
  status: AccountStatus;
  favorite: boolean;
  tags: string[];
  recoveryEmail: string;
  recoveryPhone: string;
  birthday: string;
  twoFactor: boolean;
  twoFactorNotes: string;
  notes: string;
  /** eBay username this Gmail is used for (optional). */
  ebayUser?: string;
  lastUsed: string;
  createdAt: string;
  updatedAt: string;
  passwordHistory: PasswordHistoryEntry[];
}

export function blankAccount(): Account {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    label: "",
    email: "",
    password: "",
    status: "active",
    favorite: false,
    tags: [],
    recoveryEmail: "",
    recoveryPhone: "",
    birthday: "",
    twoFactor: false,
    twoFactorNotes: "",
    notes: "",
    ebayUser: "",
    lastUsed: "",
    createdAt: now,
    updatedAt: now,
    passwordHistory: [],
  };
}
