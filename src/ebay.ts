import type { Account } from "./types";
import { autofillAvailable } from "./autofill";
import { ext, extEbaySignIn } from "./extension";

export const EBAY_SIGNIN = "https://signin.ebay.com/ws/eBayISAPI.dll?SignIn";

interface DesktopBridge {
  ebaySignIn(a: { id: string; email: string; password: string }): Promise<void>;
}
const desktop = (window as unknown as { desktop?: DesktopBridge }).desktop;

/** True in the Windows app: eBay opens in its own window and signs in automatically. */
export const ebayAutoSignIn = Boolean(desktop || ext);

/**
 * Windows: opens eBay in a window just for this account (it stays signed in there) and fills the login.
 * Android: copies the email and opens eBay; the autofill list does the rest.
 */
export async function openEbay(a: Account): Promise<string> {
  if (desktop) {
    await desktop.ebaySignIn({ id: a.id, email: a.email, password: a.password });
    return "Opening eBay…";
  }
  if (ext) {
    await extEbaySignIn(a.email, a.password);
    return "Opening eBay…";
  }
  await navigator.clipboard.writeText(a.email).catch(() => {});
  window.open(EBAY_SIGNIN, "_blank");
  return autofillAvailable ? "Email copied · pick the account from autofill" : "Email copied · paste it on eBay";
}
