// Running as the Chrome / Firefox extension (popup or full tab)?

/* eslint-disable @typescript-eslint/no-explicit-any */
type Tab = { id?: number; url?: string; status?: string };
interface ExtApi {
  runtime: { id?: string; sendMessage(msg: unknown): Promise<any>; getURL(p: string): string; getManifest(): { version: string } };
  storage: Record<"local" | "session", { get(k: string): Promise<Record<string, unknown>>; set(v: Record<string, unknown>): Promise<void>; remove(k: string): Promise<void> }>;
  tabs: {
    create(o: { url: string; active?: boolean }): Promise<Tab>;
    update(id: number, o: { active?: boolean }): Promise<Tab>;
    get(id: number): Promise<Tab>;
    query(o: { active: boolean; currentWindow: boolean }): Promise<Tab[]>;
    sendMessage(id: number, msg: unknown): Promise<any>;
    remove(id: number): Promise<void>;
  };
  scripting: { executeScript(o: { target: { tabId: number }; func: (...a: any[]) => unknown; args: unknown[] }): Promise<unknown> };
  action?: { setBadgeText(o: { text: string }): void };
}

const g = globalThis as unknown as { browser?: ExtApi; chrome?: ExtApi };
const api = g.browser?.runtime?.id ? g.browser : g.chrome?.runtime?.id ? g.chrome : undefined;

export const ext: ExtApi | undefined = /^(chrome|moz)-extension:$/.test(location.protocol) ? api : undefined;

/** The small toolbar popup (as opposed to the app opened in a full tab). */
export const isPopup = !!ext && !new URLSearchParams(location.search).has("tab");

export const extVersion = () => ext?.runtime.getManifest().version ?? "";

const EBAY_SIGNIN = "https://signin.ebay.com/ws/eBayISAPI.dll?SignIn";

export function openFullTab() {
  ext?.tabs.create({ url: ext.runtime.getURL("index.html?tab=1") });
  window.close();
}

// Same as fillLogin in extension/background.js: runs inside the web page.
function fillLogin(email: string, password: string, autoSubmit: boolean, expectedOrigin: string) {
  if (location.origin !== expectedOrigin || location.protocol !== "https:") return;
  const visible = (el: any) => el && el.offsetParent !== null && !el.disabled && !el.readOnly;
  const setValue = (el: HTMLInputElement, v: string) => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const click = (sel: string) => {
    const b = [...document.querySelectorAll<HTMLElement>(sel)].find(visible);
    if (b) setTimeout(() => b.click(), 350);
  };
  const userSel =
    "#userid, input[name=userid], input[type=email], input[autocomplete=username], input[autocomplete=email], input[name*=user i], input[name*=email i], input[name*=login i], input[id*=email i], input[id*=user i]";
  let userDone = false, passDone = false, ticks = 0;
  const timer = setInterval(() => {
    ticks++;
    const pass = [...document.querySelectorAll<HTMLInputElement>("input[type=password]")].find(visible);
    const user = [...document.querySelectorAll<HTMLInputElement>(userSel)].find((el) => visible(el) && el.type !== "password" && el.type !== "hidden");
    if (!userDone && user && email) {
      userDone = true;
      if (user.value !== email) setValue(user, email);
      if (!pass && autoSubmit) click("#signin-continue-btn, button[type=submit]");
    }
    if (!passDone && pass && password) {
      passDone = true;
      setValue(pass, password);
      if (autoSubmit) click("#sgnBt, button[type=submit]");
    }
    if (passDone || ticks > 120) clearInterval(timer);
  }, 250);
  return true;
}

async function viaBackground(msg: Record<string, unknown>) {
  try {
    const r = await ext!.runtime.sendMessage(msg);
    return r && typeof r === "object" ? r : null;
  } catch {
    return null; // background not running: do it from here instead
  }
}

/** Fills the email + password into the page open in the current tab. */
export async function fillCurrentTab(email: string, password: string): Promise<string> {
  const r = await viaBackground({ type: "fill", email, password });
  if (r?.ok) return window.close(), "Filled";
  if (r && !r.ok && r.error) throw new Error(r.error);
  const [tab] = await ext!.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.startsWith("https://")) throw new Error("Open the sign-in page first, then tap Fill.");
  await ext!.scripting.executeScript({ target: { tabId: tab.id }, func: fillLogin, args: [email, password, false, new URL(tab.url).origin] });
  window.close();
  return "Filled";
}

export async function extEbaySignIn(email: string, password: string) {
  const r = await viaBackground({ type: "ebay", email, password });
  if (r?.ok) return;
  // Fallback: open eBay in the background (so this popup stays open), fill it, then show it.
  const tab = await ext!.tabs.create({ url: EBAY_SIGNIN, active: false });
  for (let i = 0; i < 60; i++) {
    await new Promise((res) => setTimeout(res, 500));
    const t = await ext!.tabs.get(tab.id!);
    if (t.status === "complete") break;
  }
  await ext!.scripting.executeScript({ target: { tabId: tab.id! }, func: fillLogin, args: [email, password, true, new URL(EBAY_SIGNIN).origin] }).catch(() => {});
  await ext!.tabs.update(tab.id!, { active: true });
}

// ---------- eBay: copy a listing from its link ----------
export interface CopiedListing {
  title: string;
  images: string[];
  specifics: [string, string][];
  description: string;
  price: string;
  condition: string;
  source?: string;
}

const EBAY_SITES = /^(www\.)?ebay\.(com|co\.uk|ca|com\.au|de|fr|it|es|ie|at|ch|nl|be|pl)$/i;

/** www.ebay.<country> to sell on; anything else (short links, mobile, odd subdomains) → www.ebay.com. */
export function sellHost(u: string) {
  try {
    const h = new URL(u).hostname.replace(/^(m|signin|pages|vi|cgi)\./i, "");
    return EBAY_SITES.test(h) ? `www.${h.replace(/^www\./i, "")}` : "www.ebay.com";
  } catch {
    return "www.ebay.com";
  }
}

export function isEbayLink(u: string) {
  try {
    const url = new URL(u.trim());
    return url.protocol === "https:" && !url.username && !url.password && !url.port && (EBAY_SITES.test(url.hostname) || /^(m\.ebay\.com|ebay\.us|ebay\.io)$/i.test(url.hostname));
  } catch {
    return false;
  }
}

/**
 * Opens the listing in a hidden tab, reads it (title, photos, specifics, description…),
 * then opens eBay's "sell" page for the account that's signed in, where it's pasted automatically.
 */
export async function copyListingFromLink(link: string, status: (s: string) => void): Promise<CopiedListing> {
  const e = ext!;
  const listing = await readListingFromLink(link, status);
  // Sell on the real eBay site the listing opened on (share links like ebay.us / ebay.io redirect there).
  const host = sellHost(listing.source || link);
  await e.storage.local.set({ copiedListing: listing, autoPaste: { listing, stage: "new", until: Date.now() + 15 * 60_000 } });
  status("Starting a new listing…");
  await e.tabs.create({ url: `https://${host}/sl/prelist/suggest`, active: true });
  return listing;
}

/** Opens the listing in a hidden tab and reads it, without starting a new listing. */
export async function readListingFromLink(link: string, status: (s: string) => void): Promise<CopiedListing> {
  const e = ext!;
  status("Opening the listing…");
  const tab = await e.tabs.create({ url: link.trim(), active: false });
  let listing: CopiedListing | null = null;
  let lastError = "";
  try {
    for (let i = 0; i < 50 && !listing; i++) {
      await new Promise((r) => setTimeout(r, 700));
      if (i === 4) status("Reading title, photos and details…");
      try {
        const r = await e.tabs.sendMessage(tab.id!, { type: "readListingHere" });
        if (r?.ok) listing = r.listing;
        else if (r?.error) lastError = r.error;
      } catch {
        /* page still loading */
      }
    }
  } finally {
    e.tabs.remove(tab.id!).catch(() => {});
  }
  if (!listing) throw new Error(lastError || "Couldn't read that listing. Check the link opens an eBay item page.");
  if (!listing.images.length && /error page|security measure|verify|captcha|pardon our interruption|robot/i.test(listing.title))
    throw new Error("eBay showed a check page instead of the listing. Open the link in a normal tab, pass eBay's check, then try again (or press Copy listing on that page).");
  return listing;
}

/** The listing copied last (with "Copy listing" on eBay or from a link), if any. */
export async function lastCopiedListing(): Promise<CopiedListing | null> {
  return ((await ext!.storage.local.get("copiedListing")).copiedListing as CopiedListing) || null;
}

/** Signs in to each account in turn and pastes the listing as a draft on each. */
export async function pasteToAccounts(listing: CopiedListing, accounts: { email: string; password: string }[]) {
  const r = await ext!.runtime.sendMessage({ type: "multiPaste", listing, accounts, host: sellHost(listing.source || "") });
  if (!r?.ok) throw new Error(r?.error || "The extension didn't respond. Reload it and try again.");
}
