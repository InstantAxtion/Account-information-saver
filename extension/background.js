// Hunter's Account Security System — browser extension background (Chrome + Firefox).
const api = globalThis.browser ?? globalThis.chrome;
const EBAY_SIGNIN = "https://signin.ebay.com/ws/eBayISAPI.dll?SignIn";

// Runs inside the web page: fills the email/username and password boxes.
// On eBay it also presses Continue / Sign in (eBay asks for the email first, then the password).
function fillLogin(email, password, autoSubmit, strict, expectedOrigin) {
  // The tab may have navigated since the background worker checked it.
  if (location.origin !== expectedOrigin || location.protocol !== "https:") return;
  const visible = (el) => el && el.offsetParent !== null && !el.disabled && !el.readOnly;
  const setValue = (el, v) => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const click = (sel) => {
    const b = [...document.querySelectorAll(sel)].find(visible);
    if (b) setTimeout(() => b.click(), 350);
  };
  const userSel = "#userid, input[name=userid], input[type=email], input[autocomplete=username], input[autocomplete=email], input[name*=user i], input[name*=email i], input[name*=login i], input[id*=email i], input[id*=user i]";
  let userDone = false, passDone = false, ticks = 0;
  const timer = setInterval(() => {
    ticks++;
    const pass = [...document.querySelectorAll("input[type=password]")].find(visible);
    const user = [...document.querySelectorAll(userSel)].find((el) => visible(el) && el.type !== "password" && el.type !== "hidden");
    if (!userDone && user && email) {
      userDone = true;
      if (user.value !== email) setValue(user, email);
      if (!pass && autoSubmit) click("#signin-continue-btn, button[type=submit]");
    }
    if (!passDone && pass && password) {
      // Password-only page (eBay's second step, or "Welcome back" for a remembered account):
      // only fill it if the page shows this account's email, so a password never goes to the wrong account.
      if (strict && !userDone && !(document.body.innerText || "").toLowerCase().includes(email.toLowerCase())) {
        const sw = [...document.querySelectorAll("a, button")].find((b) => visible(b) && /switch account|not you|use a different account|sign in with a different/i.test(b.textContent || ""));
        if (sw && ticks % 20 === 1) sw.click();
        if (ticks > 120) clearInterval(timer);
        return;
      }
      passDone = true;
      setValue(pass, password);
      if (autoSubmit) click("#sgnBt, button[type=submit]");
    }
    if (passDone || ticks > 120) clearInterval(timer);
  }, 250);
  return true;
}

const isSignin = (url) => /^https:\/\/signin\.ebay\.(com|co\.uk|ca|com\.au|de|fr|it|es|ie|at|ch|nl|be|pl)\//i.test(url);
async function inject(tabId, url, email, password, autoSubmit, strict = false) {
  if (!/^https:\/\//i.test(url) || (autoSubmit && !isSignin(url))) return;
  await api.scripting.executeScript({
    target: { tabId }, func: fillLogin, args: [email, password, autoSubmit, strict, new URL(url).origin],
  });
}

// ---- Paste one copied listing to several eBay accounts, one after another ----
// For each account: sign out of eBay, sign in as that account (filled + submitted), open "Sell",
// and let listing.js paste the listing. When it's pasted, listing.js asks for the next account.
async function getMulti() {
  const m = (await api.storage.session.get("multi")).multi || null;
  return m && m.until > Date.now() ? m : null;
}
const setMulti = (m) => (m ? api.storage.session.set({ multi: { ...m, until: Date.now() + 20 * 60_000 } }) : api.storage.session.remove("multi"));

async function multiStartAccount(m) {
  if (!/^www\.ebay\.(com|co\.uk|ca|com\.au|de|fr|it|es|ie|at|ch|nl|be|pl)$/.test(m.host)) throw new Error("Invalid eBay host");
  const old = m.tabId;
  const base = m.host.replace(/^www\./, "");
  const tab = await api.tabs.create({ url: "about:blank", active: true });
  m.tabId = tab.id;
  m.step = "signout";
  m.sawSignin = false;
  await setMulti(m);
  await api.tabs.update(tab.id, { url: `https://signin.${base}/ws/eBayISAPI.dll?SignOut` });
  if (old != null) api.tabs.remove(old).catch(() => {});
}

async function multiOnUpdated(tabId, tab) {
  const m = await getMulti();
  if (!m || m.tabId !== tabId) return false;
  const acc = m.accounts[m.index];
  const base = m.host.replace(/^www\./, "");
  if (!/^https:/.test(tab.url || "")) return true;
  if (m.step === "signout") {
    m.step = "signin";
    await setMulti(m);
    await api.tabs.update(tabId, { url: `https://signin.${base}/ws/eBayISAPI.dll?SignIn` });
  } else if (m.step === "signin") {
    if (isSignin(tab.url)) {
      m.sawSignin = true;
      await setMulti(m);
      inject(tabId, tab.url, acc.email, acc.password, true, true).catch(() => {});
    } else if (m.sawSignin && new URL(tab.url).hostname === m.host) {
      // Signed in (left the sign-in pages): start the new listing.
      m.step = "paste";
      await setMulti(m);
      await api.storage.local.set({ autoPaste: { listing: m.listing, stage: "new", until: Date.now() + 15 * 60_000 } });
      await api.tabs.update(tabId, { url: `https://${m.host}/sl/prelist/suggest` });
    }
  }
  return true;
}

// eBay tabs opened from the app: fill the login on each sign-in page that loads in that tab (for 5 minutes).
async function getPending() {
  return (await api.storage.session.get("ebayTabs")).ebayTabs || {};
}
api.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== "complete") return;
  if (await multiOnUpdated(tabId, tab)) return;
  const tabs = await getPending();
  const p = tabs[tabId];
  if (!p) return;
  if (Date.now() > p.until) {
    delete tabs[tabId];
    return api.storage.session.set({ ebayTabs: tabs });
  }
  if (isSignin(tab.url)) inject(tabId, tab.url, p.email, p.password, true).catch(() => {});
});
api.tabs.onRemoved.addListener(async (tabId) => {
  api.storage.session.remove([`cand_${tabId}`, `paste_${tabId}`]);
  const tabs = await getPending();
  if (tabs[tabId]) {
    delete tabs[tabId];
    api.storage.session.set({ ebayTabs: tabs });
  }
});

// ---- "Save login" ----
async function loginHash(email, password) {
  const data = new TextEncoder().encode(`${email.trim().toLowerCase()}\n${password}`);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(h.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function savePending(login) {
  const { pending = [] } = await api.storage.session.get("pending");
  pending.push(login);
  await api.storage.session.set({ pending });
  api.action.setBadgeBackgroundColor?.({ color: "#7c5cff" });
  api.action.setBadgeText({ text: String(pending.length) });
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case "ebay": {
        const tab = await api.tabs.create({ url: EBAY_SIGNIN });
        const tabs = await getPending();
        tabs[tab.id] = { email: msg.email, password: msg.password, until: Date.now() + 5 * 60_000 };
        await api.storage.session.set({ ebayTabs: tabs });
        return { ok: true };
      }
      case "fill": {
        const [tab] = await api.tabs.query({ active: true, currentWindow: true });
        if (!tab || !/^https:/.test(tab.url || "")) return { ok: false, error: "Open the sign-in page first, then tap Fill." };
        await inject(tab.id, tab.url, msg.email, msg.password, false);
        return { ok: true };
      }
      // From the page: should the "Save login" bar be shown for this sign-in?
      case "isKnown": {
        const { known = [] } = await api.storage.session.get("known");
        const { pending = [] } = await api.storage.session.get("pending");
        const h = await loginHash(msg.email || "", msg.password || "");
        const queued = pending.some((p) => p.password === msg.password && (p.email || "") === (msg.email || ""));
        return { known: known.includes(h) || queued };
      }
      // Sign-in details typed in a tab, kept (in memory only) until the next page asks to offer saving them.
      case "remember": {
        const key = `cand_${sender.tab?.id}`;
        const prev = (await api.storage.session.get(key))[key] || {};
        await api.storage.session.set({ [key]: { ...(prev.origin === new URL(sender.url).origin ? prev : {}), ...msg.partial, origin: new URL(sender.url).origin } });
        return { ok: true };
      }
      case "recall": {
        const key = `cand_${sender.tab?.id}`;
        const candidate = (await api.storage.session.get(key))[key];
        return { candidate: candidate?.origin === new URL(sender.url).origin ? candidate : null };
      }
      case "forget": {
        await api.storage.session.remove(`cand_${sender.tab?.id}`);
        return { ok: true };
      }
      // ---- eBay copy / paste listing ----
      case "listingCopy": {
        await api.storage.local.set({ copiedListing: msg.listing });
        return { ok: true };
      }
      case "listingGet": {
        return { listing: (await api.storage.local.get("copiedListing")).copiedListing || null };
      }
      // Listing being pasted in this tab, carried from eBay's first sell step to the form.
      case "listingPending": {
        const key = `paste_${sender.tab?.id}`;
        if ("listing" in msg) {
          if (msg.listing) await api.storage.session.set({ [key]: { listing: msg.listing, until: Date.now() + 10 * 60_000 } });
          else await api.storage.session.remove(key);
          return { ok: true };
        }
        const p = (await api.storage.session.get(key))[key];
        return { listing: p && p.until > Date.now() ? p.listing : null };
      }
      case "fetchText": {
        if (!/^https:\/\/([a-z0-9-]+\.)*(ebay|ebaydesc)\.[a-z.]+\//i.test(msg.url)) return { ok: false };
        const r = await fetch(msg.url, { credentials: "omit" });
        return { ok: r.ok, text: await r.text() };
      }
      case "fetchImage": {
        if (!/^https:\/\/([a-z0-9-]+\.)*ebayimg\.com\//i.test(msg.url)) return { ok: false };
        const r = await fetch(msg.url, { credentials: "omit" });
        if (!r.ok) return { ok: false };
        const buf = new Uint8Array(await r.arrayBuffer());
        let bin = "";
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        return { ok: true, mime: r.headers.get("content-type") || "image/jpeg", data: btoa(bin) };
      }
      case "multiPaste": {
        const accounts = (msg.accounts || []).filter((a) => a.email && a.password);
        if (!msg.listing || !accounts.length) return { ok: false, error: "Nothing to paste." };
        await api.storage.local.set({ copiedListing: msg.listing });
        await multiStartAccount({ listing: msg.listing, accounts, index: 0, host: msg.host || "www.ebay.com", tabId: null, done: [] });
        return { ok: true };
      }
      // From listing.js on the sell pages: which account of the run is this?
      case "multiStatus": {
        const m = await getMulti();
        if (!m || m.tabId !== sender.tab?.id) return { multi: null };
        return { multi: { n: m.index + 1, total: m.accounts.length, email: m.accounts[m.index].email, next: m.accounts[m.index + 1]?.email || null } };
      }
      case "multiNext": {
        const m = await getMulti();
        if (!m || m.tabId !== sender.tab?.id) return { ok: false };
        if (msg.delay) await new Promise((r) => setTimeout(r, Math.min(msg.delay, 15000)));
        m.done.push(m.accounts[m.index].email);
        m.index++;
        if (m.index >= m.accounts.length) {
          await setMulti(null);
          return { ok: true, finished: true };
        }
        await multiStartAccount(m);
        return { ok: true };
      }
      case "multiStop": {
        await setMulti(null);
        await api.storage.local.remove("autoPaste");
        return { ok: true };
      }
      case "saveLogin": {
        await savePending({ email: msg.email || "", password: msg.password, site: msg.site || "" });
        return { ok: true };
      }
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});
