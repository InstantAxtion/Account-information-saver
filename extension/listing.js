// eBay "Copy listing" / "Paste listing" (browser extension, eBay pages only).
//
// On an item page (ebay.*/itm/...): a "Copy listing" button saves the title, price, condition,
// item specifics, description and photo links. It's kept in the extension and also put on the
// clipboard, so it can be pasted in another browser profile too.
//
// On the sell pages: "Paste listing" fills the new listing with all of it (photos included),
// for whichever eBay account is signed in right now. eBay saves it as a draft as you go.
(() => {
  if (window.__hassListing) return;
  window.__hassListing = true;
  const api = globalThis.browser ?? globalThis.chrome;
  const send = (msg) => api.runtime.sendMessage(msg).catch(() => null);
  const store = api.storage.local;
  // Background fetch (gets around cross-site limits); falls back to fetching from the page.
  async function bgFetch(type, url) {
    const r = await send({ type, url });
    if (r && "ok" in r) return r;
    try {
      const res = await fetch(url, { credentials: "omit" });
      if (!res.ok) return { ok: false };
      if (type === "fetchText") return { ok: true, text: await res.text() };
      const buf = new Uint8Array(await res.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { ok: true, mime: res.headers.get("content-type") || "image/jpeg", data: btoa(bin) };
    } catch {
      return { ok: false };
    }
  }
  // A listing waiting to be pasted on the next eBay sell page (from "Paste listing" or a pasted link).
  // stage: "new" (not searched yet) or "searched" (title already typed into eBay's first step).
  const getAutoFull = async () => { const a = (await store.get("autoPaste")).autoPaste; return a && a.until > Date.now() ? a : null; };
  const getAuto = async () => (await getAutoFull())?.listing || null;
  const setAuto = (listing, stage = "searched") => (listing ? store.set({ autoPaste: { listing, stage, until: Date.now() + 15 * 60_000 } }) : store.remove("autoPaste"));
  const PREFIX = "HASS-LISTING:";

  const isItemPage = () => /\/itm\//.test(location.pathname);
  const isSellPage = () => /\/(sl\/|lstng)/.test(location.pathname) || /sell/.test(location.hostname);

  // ---------- reading an item page ----------
  const text = (sel, root = document) => root.querySelector(sel)?.textContent.replace(/\s+/g, " ").trim() || "";

  function jsonLd() {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const d = JSON.parse(s.textContent);
        const list = Array.isArray(d) ? d : d["@graph"] || [d];
        const p = list.find((x) => x && (x["@type"] === "Product" || (Array.isArray(x["@type"]) && x["@type"].includes("Product"))));
        if (p) return p;
      } catch {}
    }
    return null;
  }

  // Full-size JPG link for an eBay photo (thumbnails, webp and different sizes all become the same link).
  const bigImage = (u) => u.replace(/^\/\//, "https://").replace(/\/s-l\d+\.\w+(\?.*)?$/, "/s-l1600.jpg");
  // eBay's ID for a photo: the same picture in any size/format has the same ID.
  const imageId = (u) => (u.match(/\/images\/g\/([^/]+)\//) || u.match(/\/z\/([^/]+)\//) || [null, u.replace(/\/s-l\d+\.\w+.*$/, "")])[1];

  async function readListing() {
    const ld = jsonLd() || {};
    const offer = Array.isArray(ld.offers) ? ld.offers[0] : ld.offers || {};

    const title = text("h1.x-item-title__mainTitle") || text("h1[data-testid=x-item-title]") || text("h1") || ld.name || document.title.replace(/\s*\|\s*eBay.*$/i, "");

    let price = String(offer.price || "").replace(/[^\d.]/g, "");
    let currency = offer.priceCurrency || "";
    if (!price) {
      const p = text(".x-price-primary") || text("[itemprop=price]") || text("#prcIsum");
      price = (p.match(/[\d,]+(\.\d+)?/) || [""])[0].replace(/,/g, "");
      currency = currency || (p.match(/[A-Z]{3}|\$|£|€/) || [""])[0];
    }

    const condition =
      text(".x-item-condition-text .ux-textspans") ||
      text("[data-testid=x-item-condition] .ux-textspans") ||
      text(".x-item-condition-value") ||
      String(ld.itemCondition || offer.itemCondition || "").replace(/^.*\//, "").replace(/Condition$/, "").replace(/([a-z])([A-Z])/g, "$1 $2");

    // Photos: carousel first, then JSON-LD.
    // Only the item's photo gallery (not the seller's logo or other listings), one copy of each photo.
    const imgs = new Map();
    const addImg = (u) => {
      if (!u || !/ebayimg\.com\/(images|\d+\/)/.test(u)) return;
      const id = imageId(u);
      if (id && !imgs.has(id)) imgs.set(id, bigImage(u));
    };
    const gallery = document.querySelector(".ux-image-carousel-container, .ux-image-carousel, [data-testid=ux-image-carousel], #PicturePanel, .x-photos") || null;
    const galleryImgs = gallery
      ? gallery.querySelectorAll("img")
      : document.querySelectorAll(".ux-image-carousel-item img, .ux-image-filmstrip-carousel-item img, .ux-image-grid-item img, #icImg");
    galleryImgs.forEach((img) => {
      if (img.closest("[class*=seller], [class*=store], [class*=avatar], [class*=logo], [class*=similar], [class*=merch]")) return;
      addImg(img.getAttribute("data-zoom-src") || img.getAttribute("data-src") || img.currentSrc || img.src);
    });
    if (!imgs.size) [].concat(ld.image || []).forEach((u) => typeof u === "string" && addImg(u));

    // Item specifics: label → value pairs.
    const specifics = [];
    document.querySelectorAll(".ux-layout-section-evo__item .ux-labels-values, .ux-layout-section__item .ux-labels-values, dl.ux-labels-values").forEach((row) => {
      const k = text(".ux-labels-values__labels", row) || text("dt", row);
      const v = text(".ux-labels-values__values", row) || text("dd", row);
      if (k && v && !/^condition$/i.test(k)) specifics.push([k.replace(/:$/, ""), v.replace(/\s*Read more.*$/i, "")]);
    });

    const category = [...document.querySelectorAll("nav.breadcrumbs a, .seo-breadcrumbs-container a, [data-testid=breadcrumbs] a")]
      .map((a) => a.textContent.trim())
      .filter((t) => t && !/^back to/i.test(t));

    // Description lives in an iframe on another domain: fetch it through the extension.
    let description = "";
    const frame = document.querySelector('#desc_ifr, iframe[src*="vi.vipr"], iframe[src*="ebaydesc"], iframe[src*="itm/desc"]');
    if (frame?.src) {
      const r = await bgFetch("fetchText", frame.src);
      if (r?.ok) {
        const doc = new DOMParser().parseFromString(r.text, "text/html");
        doc.querySelectorAll("script, style, link, meta").forEach((n) => n.remove());
        description = (doc.querySelector("#ds_div") || doc.body)?.innerHTML.trim() || "";
      }
    }

    return { v: 1, title, price, currency, condition, category, specifics, description, images: [...imgs.values()].slice(0, 24), source: location.href.split("?")[0], copiedAt: Date.now() };
  }

  // ---------- filling the sell form ----------
  const visible = (el) => el && el.offsetParent !== null && !el.disabled;
  function setValue(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }
  const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  // Finds an input by name / aria-label / <label> text.
  function field(names, sel = "input, textarea, select") {
    const want = names.map(norm);
    const all = [...document.querySelectorAll(sel)].filter(visible);
    const score = (el) => {
      const lab = el.labels?.[0]?.textContent || document.querySelector(`label[for="${CSS.escape(el.id || "_")}"]`)?.textContent || "";
      const keys = [el.name, el.getAttribute("aria-label"), el.placeholder, lab, el.id].map(norm);
      return keys.some((k) => k && want.includes(k)) ? 2 : keys.some((k) => k && want.some((w) => k.endsWith(w) || k.includes(`attributes${w}`))) ? 1 : 0;
    };
    return all.map((el) => [el, score(el)]).filter(([, s]) => s).sort((a, b) => b[1] - a[1])[0]?.[0];
  }

  async function addPhotos(urls) {
    const input = [...document.querySelectorAll('input[type=file]')].find((i) => !i.accept || /image/.test(i.accept));
    if (!input || !urls.length) return 0;
    const files = [];
    for (const [i, u] of urls.entries()) {
      const r = await bgFetch("fetchImage", u);
      if (!r?.ok) continue;
      const bin = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
      const ext = (r.mime.split("/")[1] || "jpg").replace("jpeg", "jpg");
      files.push(new File([bin], `photo-${i + 1}.${ext}`, { type: r.mime }));
    }
    if (!files.length) return 0;
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return files.length;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim();
  const elText = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();

  // The part of the form under a heading like "Item specifics" or "Description".
  function sectionFor(re) {
    const heads = [...document.querySelectorAll("h1, h2, h3, h4, h5, legend, [role=heading], .section-title, [class*=section__title], [class*=summary__title]")].filter(
      (h) => visible(h) && re.test(elText(h)) && elText(h).length < 60
    );
    for (const h of heads) {
      let c = h.parentElement;
      for (let i = 0; c && i < 6; i++, c = c.parentElement) {
        if (c.querySelector("input, textarea, select, [contenteditable=true], iframe, button[aria-haspopup], [role=combobox]") && c !== document.body) return c;
      }
    }
    return null;
  }

  function keyboard(el, key) {
    for (const type of ["keydown", "keypress", "keyup"]) el.dispatchEvent(new KeyboardEvent(type, { key, code: key, keyCode: key === "Enter" ? 13 : 0, which: key === "Enter" ? 13 : 0, bubbles: true }));
  }

  // Types into a contenteditable editor (works with eBay's rich-text editor, also inside an iframe).
  function typeRich(el, html) {
    const doc = el.ownerDocument;
    el.focus();
    try {
      const sel = doc.getSelection();
      const r = doc.createRange();
      r.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(r);
      if (doc.execCommand("insertHTML", false, html) && el.innerHTML.length > 0) {
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }
    } catch {}
    el.innerHTML = html;
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  async function setDescription(html) {
    if (!html) return false;
    const sec = sectionFor(/^description|item description/i);
    // Plain HTML box (eBay's "HTML" / "Show HTML code" mode).
    const ta = (sec && [...sec.querySelectorAll("textarea")].find(visible)) || field(["description", "itemdescription"], "textarea");
    if (ta) return setValue(ta, html), true;
    // Rich-text editor in an iframe.
    const frames = [...((sec || document).querySelectorAll("iframe"))].concat(sec ? [] : []);
    for (const f of frames.length ? frames : document.querySelectorAll("iframe")) {
      try {
        const d = f.contentDocument;
        if (!d?.body) continue;
        const target = d.body.isContentEditable || d.designMode === "on" ? d.body : d.querySelector("[contenteditable=true]");
        if (target && (sec || /desc|rte|editor/i.test(f.id + f.className + f.title + (f.name || "")))) return typeRich(target, html);
      } catch {}
    }
    // Rich-text editor on the page.
    const editables = [...document.querySelectorAll("[contenteditable=true], [contenteditable=''], .ProseMirror, [role=textbox][aria-multiline=true]")].filter(visible);
    const ce = (sec && editables.find((e) => sec.contains(e))) || editables.find((e) => /desc/i.test((e.getAttribute("aria-label") || "") + e.id + e.className)) || editables.find((e) => e.getBoundingClientRect().height > 80);
    if (ce) return typeRich(ce, html);
    return false;
  }

  // Finds the control that belongs to a label such as "Brand" (input, select, or a drop-down button).
  function controlFor(root, name) {
    const want = norm(name);
    const direct = field([name], "input, select, textarea");
    if (direct) return direct;
    const labels = [...root.querySelectorAll("label, span, div, dt, p, button, legend")].filter((el) => visible(el) && (norm(ownText(el)) === want || (el.children.length <= 2 && norm(elText(el)) === want)));
    for (const lab of labels) {
      if (lab.tagName === "BUTTON" && lab.getAttribute("aria-haspopup")) return lab;
      const forId = lab.getAttribute("for");
      if (forId) {
        const el = document.getElementById(forId);
        if (el && visible(el)) return el;
      }
      let c = lab.parentElement;
      for (let i = 0; c && i < 5; i++, c = c.parentElement) {
        const ctl = [...c.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, button[aria-haspopup], [role=combobox], button[name^='attributes']")].filter((x) => visible(x) && x !== lab);
        if (ctl.length === 1 || (ctl.length && c.querySelectorAll("label").length <= 1)) return ctl[0];
        if (ctl.length > 1) break;
      }
    }
    return null;
  }

  function pickOption(value, scope = document) {
    const want = norm(value);
    const opts = [...scope.querySelectorAll("[role=option], [role=menuitem], [role=menuitemradio], li button, li[role], .menu__item, .listbox__option, [class*=option]")].filter(visible);
    const o = opts.find((x) => norm(elText(x)) === want) || opts.find((x) => norm(elText(x)).startsWith(want));
    if (o) return o.click(), true;
    return false;
  }

  async function setSpecific(el, value) {
    if (el.tagName === "SELECT") {
      const opt = [...el.options].find((o) => norm(o.text) === norm(value)) || [...el.options].find((o) => norm(o.text).startsWith(norm(value)));
      return opt ? (setValue(el, opt.value), true) : false;
    }
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      setValue(el, value);
      await sleep(350);
      if (!pickOption(value)) keyboard(el, "Enter");
      return true;
    }
    // Drop-down button: open it, search/type the value, then pick it (or add it as a custom value).
    el.click();
    await sleep(450);
    const pop = document.querySelector("[role=dialog]:not([hidden]), [role=listbox], .menu__items, [class*=flyout], [class*=popover]") || document;
    if (pickOption(value, pop)) return true;
    const box = [document.activeElement, ...pop.querySelectorAll("input")].find((x) => x && x.tagName === "INPUT" && visible(x));
    if (box) {
      setValue(box, value);
      await sleep(500);
      if (pickOption(value, pop) || pickOption(value)) return true;
      keyboard(box, "Enter");
      await sleep(200);
      const add = [...document.querySelectorAll("button")].find((b) => visible(b) && /^(add|save|done|apply|use)\b/i.test(elText(b)) && b !== el);
      if (add) add.click();
      return true;
    }
    keyboard(document.activeElement || document.body, "Escape");
    return false;
  }

  async function fillSpecifics(specs) {
    if (!specs.length) return 0;
    const sec = sectionFor(/item specifics|item details|^specifics/i);
    // Show the optional specifics too.
    for (const b of [...(sec || document).querySelectorAll("button, a")].filter((b) => visible(b) && /show (more|all)|see all|additional|optional/i.test(elText(b)) && elText(b).length < 40)) {
      if (b.getAttribute("aria-expanded") !== "true") b.click();
    }
    await sleep(300);
    let n = 0;
    for (const [k, v] of specs) {
      const el = controlFor(sec || document, k) || (sec ? controlFor(document, k) : null);
      if (!el) continue;
      try {
        if (await setSpecific(el, v)) n++;
      } catch {}
      await sleep(150);
    }
    return n;
  }

  // What the listing form is made of (names and labels only, never what's typed), to send to support.
  function formReport() {
    const ctl = [...document.querySelectorAll("input, textarea, select, button, [contenteditable=true], iframe, [role=combobox], [role=textbox]")].filter(visible).slice(0, 250);
    const heads = [...document.querySelectorAll("h1, h2, h3, h4, legend, [role=heading]")].filter(visible).map((h) => elText(h).slice(0, 50));
    const rows = ctl.map((e) => [
      e.tagName.toLowerCase(),
      e.type || "",
      e.name || "",
      e.id || "",
      e.getAttribute("aria-label") || "",
      e.getAttribute("role") || "",
      e.getAttribute("aria-haspopup") || "",
      (e.labels?.[0] ? elText(e.labels[0]) : "").slice(0, 40),
      e.tagName === "BUTTON" ? elText(e).slice(0, 40) : "",
      String(e.className || "").slice(0, 60),
    ].join("|"));
    return `HASS form report ${location.pathname}\nheadings: ${heads.join(" / ")}\n` + rows.join("\n");
  }

  function setCondition(cond) {
    if (!cond) return false;
    const want = norm(cond);
    const sel = field(["condition", "itemcondition"], "select");
    if (sel) {
      const opt = [...sel.options].find((o) => norm(o.text) === want) || [...sel.options].find((o) => norm(o.text).startsWith(want) || want.startsWith(norm(o.text)));
      if (opt) return setValue(sel, opt.value), true;
    }
    const btn = [...document.querySelectorAll("button, [role=radio], label")].find((b) => visible(b) && norm(b.textContent) === want);
    if (btn) return btn.click(), true;
    return false;
  }

  // First step of eBay's sell flow: "Tell us what you're selling".
  function fillPrelist(l) {
    const box =
      document.querySelector("input[name=keyword], input[aria-label*='selling' i], input[placeholder*='selling' i], input[placeholder*='brand' i]") ||
      [...document.querySelectorAll("input[type=search], input[type=text]")].find(visible);
    if (!box) return false;
    setValue(box, l.title);
    const go = [...document.querySelectorAll("button")].find((b) => visible(b) && /search|continue|get started|go/i.test(b.textContent));
    setTimeout(() => (go ? go.click() : box.form?.requestSubmit?.()), 400);
    return true;
  }

  let photosAddedFor = null;
  async function fillForm(l) {
    const done = [], missed = [];
    const t = field(["title", "itemtitle"], "input, textarea");
    t ? (setValue(t, l.title.slice(0, 80)), done.push("title")) : missed.push("title");
    const p = field(["price", "buyitnowprice", "startprice", "binprice"], "input");
    l.price && (p ? (setValue(p, l.price), done.push("price")) : missed.push("price"));
    // Condition is usually picked on eBay's first step, so it's only noted when there's a box for it here.
    if (setCondition(l.condition)) done.push("condition");
    const specs = await fillSpecifics(l.specifics);
    if (l.specifics.length) specs ? done.push(`${specs}/${l.specifics.length} item specifics`) : missed.push("item specifics");
    (await setDescription(l.description)) ? done.push("description") : l.description && missed.push("description");
    // Photos only once per page: pasting again (or the auto-paste plus a click) must not add them twice.
    if (photosAddedFor === l.source) done.push("photos already added");
    else {
      const n = await addPhotos(l.images);
      if (n) photosAddedFor = l.source;
      l.images.length && (n ? done.push(`${n} photo${n === 1 ? "" : "s"}`) : missed.push("photos"));
    }
    return { done, missed };
  }

  // ---------- UI ----------
  function ui() {
    const box = document.createElement("div");
    box.style.cssText = "all:initial;position:fixed;z-index:2147483646;left:18px;bottom:18px;";
    const root = box.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        .wrap{font:14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column;align-items:flex-start;gap:8px}
        button{font:inherit;font-weight:650;color:#fff;border:none;border-radius:999px;padding:10px 16px 10px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;
          background:linear-gradient(135deg,#8b5cf6,#6d4aff 60%,#22a6ee);box-shadow:0 10px 28px rgba(124,92,255,.45)}
        button:hover{filter:brightness(1.1)} button:disabled{opacity:.6;cursor:wait}
        .ic{width:22px;height:22px;border-radius:7px;background:rgba(255,255,255,.2);display:grid;place-items:center}
        .msg{max-width:330px;background:#15132a;color:#eeedff;border:1px solid rgba(139,92,246,.5);border-radius:12px;padding:10px 12px;box-shadow:0 12px 30px rgba(0,0,0,.5)}
        .msg b{color:#34d399} .msg i{color:#fca5a5;font-style:normal}
        .msg .rep{margin:6px 0 2px;padding:6px 10px;border-radius:9px;font-size:12px;background:rgba(255,255,255,.1);box-shadow:none;border:1px solid rgba(255,255,255,.2)}
      </style>
      <div class="wrap"><div class="msg" hidden></div><button class="main"><span class="ic">⧉</span><span class="lbl"></span></button></div>`;
    const btn = root.querySelector(".main"), lbl = root.querySelector(".lbl"), msg = root.querySelector(".msg");
    const say = (html, ms = 7000) => {
      msg.innerHTML = html;
      msg.hidden = false;
      clearTimeout(say.t);
      say.t = setTimeout(() => (msg.hidden = true), ms);
    };
    (document.body || document.documentElement).appendChild(box);
    const acts = {};
    msg.addEventListener("click", (e) => {
      if (e.target.closest(".rep") && msg.__report) msg.__report();
      const a = e.target.closest("[data-act]");
      if (a && acts[a.dataset.act]) acts[a.dataset.act]();
    });
    return { btn, lbl, say, onReport: (fn) => (msg.__report = fn), onAct: (name, fn) => (acts[name] = fn), msg };
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  async function getCopied() {
    // Clipboard first (works across browser profiles), then the extension's copy.
    try {
      const t = await navigator.clipboard.readText();
      if (t.startsWith(PREFIX)) return JSON.parse(decodeURIComponent(escape(atob(t.slice(PREFIX.length)))));
    } catch {}
    return (await store.get("copiedListing")).copiedListing || null;
  }

  let pasting = false;
  async function paste(u, auto) {
    if (pasting) return;
    pasting = true;
    try { await pasteNow(u, auto); } finally { pasting = false; }
  }
  async function pasteNow(u, auto) {
    const l = auto || (await getCopied());
    if (!l) return u.say("<i>Nothing copied yet.</i> Open a listing and press <b>Copy listing</b> first.");
    const prelist = !document.querySelector("input[type=file]") && !field(["price", "buyitnowprice", "startprice"], "input");
    const multi = (await send({ type: "multiStatus" }))?.multi || null;
    const who = multi ? `<span style="opacity:.75">Account ${multi.n} of ${multi.total} · ${esc(multi.email)}</span><br>` : "";
    if (prelist) {
      await setAuto(l);
      return fillPrelist(l)
        ? u.say(`${who}Searching for <b>${esc(l.title.slice(0, 60))}</b>…<br>Pick the category and condition. The rest fills in by itself on the next page.`, 12000)
        : u.say("<i>Couldn't find the search box.</i> Open the eBay listing form and press Paste again.");
    }
    u.btn.disabled = true;
    u.lbl.textContent = "Pasting…";
    try {
      const r = await fillForm(l);
      await setAuto(null);
      if (multi) return multiNext(u, r, multi);
      u.say(
        `<b>✓ Filled:</b> ${r.done.join(", ") || "nothing"}${r.missed.length ? `<br><i>Do by hand:</i> ${r.missed.join(", ")}<br><button class="rep">Copy form details</button> and send them to support so this can be fixed.` : ""}<br>eBay keeps it as a draft until you list it.`,
        r.missed.length ? 60000 : 15000
      );
      u.onReport(async () => {
        try {
          await navigator.clipboard.writeText(formReport());
          u.say("<b>✓ Copied the form details.</b> Paste them into the chat. They only list field names, not what you typed.", 10000);
        } catch {
          u.say("<i>Couldn't copy.</i> Allow clipboard access for this extension and try again.");
        }
      });
    } finally {
      u.btn.disabled = false;
      u.lbl.textContent = "Paste listing";
    }
  }

  // Several accounts: after pasting, save the draft and go on to the next account.
  function multiNext(u, r, multi) {
    let left = 20, stopped = false;
    const show = () =>
      u.say(
        `<b>✓ Account ${multi.n} of ${multi.total} pasted</b> (${esc(multi.email)})<br>${r.missed.length ? `<i>Do by hand later:</i> ${r.missed.join(", ")}<br>` : ""}` +
          (multi.next ? `Next: ${esc(multi.next)} in <span class="cd">${left}</span>s` : `Last one. Finishing in <span class="cd">${left}</span>s`) +
          `<br><button class="rep" data-act="next">${multi.next ? "Next now" : "Finish now"}</button> <button class="rep" data-act="stop">Stop here</button>`,
        60000
      );
    const go = async () => {
      if (stopped) return;
      stopped = true;
      clearInterval(t);
      u.say(multi.next ? `Saving the draft for ${esc(multi.email)}, then on to the next account…` : `<b>✓ All ${multi.total} accounts done.</b><br>Each draft is in that account's Seller Hub → Drafts.`, 60000);
      // The background moves on after a few seconds (this page may navigate away when the draft is saved).
      send({ type: "multiNext", delay: 6000 });
      await sleep(300);
      const save = [...document.querySelectorAll("button, a")].find((b) => visible(b) && /^\s*(save for later|save as draft|save draft)\s*$/i.test(b.textContent || ""));
      if (save) save.click();
    };
    u.onAct("next", go);
    u.onAct("stop", async () => {
      stopped = true;
      clearInterval(t);
      await send({ type: "multiStop" });
      u.say(`Stopped. ${multi.n} of ${multi.total} accounts have the draft.`, 30000);
    });
    const t = setInterval(() => {
      if (--left <= 0) go();
      else if (!stopped) {
        const cd = u.msg.querySelector(".cd");
        cd ? (cd.textContent = left) : show();
      }
    }, 1000);
    show();
  }

  function start() {
    if (isItemPage()) {
      const u = ui();
      u.lbl.textContent = "Copy listing";
      u.btn.onclick = async () => {
        u.btn.disabled = true;
        u.lbl.textContent = "Copying…";
        try {
          const l = await readListing();
          await store.set({ copiedListing: l });
          try { await navigator.clipboard.writeText(PREFIX + btoa(unescape(encodeURIComponent(JSON.stringify(l))))); } catch {}
          u.say(`<b>✓ Copied</b> ${esc(l.title.slice(0, 70))}<br>${l.images.length} photos · ${l.specifics.length} item specifics${l.description ? " · description" : ""}<br>Switch to the other eBay account, start a new listing and press <b>Paste listing</b>.`, 12000);
        } catch (e) {
          u.say(`<i>Couldn't copy this listing:</i> ${esc(e.message || e)}`);
        } finally {
          u.btn.disabled = false;
          u.lbl.textContent = "Copy listing";
        }
      };
    } else if (isSellPage()) {
      const u = ui();
      u.lbl.textContent = "Paste listing";
      u.btn.onclick = () => paste(u);
      // Continued from the first sell step: fill the form automatically once it shows up.
      getAutoFull().then((a) => {
        if (!a) return;
        const l = a.listing;
        let tries = 0;
        const t = setInterval(() => {
          const ready = document.querySelector("input[type=file]") || field(["price", "buyitnowprice", "startprice"], "input");
          if (ready) {
            clearInterval(t);
            setTimeout(() => paste(u, l), 800);
          } else if (a.stage !== "searched" && tries >= 3) {
            // Came from "Copy from link": type the title into eBay's first step once.
            clearInterval(t);
            paste(u, l);
          } else if (++tries > 60) clearInterval(t);
        }, 500);
      });
    }
  }

  // The extension popup ("Copy from link") asks an item page opened in the background to read itself.
  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== "readListingHere" || !isItemPage()) return;
    readListing().then((l) => sendResponse({ ok: true, listing: l }), (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
