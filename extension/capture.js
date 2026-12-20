// "Save login" bar. Watches sign-in forms on the page; after you sign in it offers to save the
// email + password to Hunter's Account Security System. Shared by the browser extension
// (content script) and the Windows app's eBay windows.
//
// host = {
//   remember(partial) -> Promise   keep {email?, password?, site} for this tab (survives page loads)
//   recall() -> Promise<{email, password, site, t} | null>
//   forget() -> Promise
//   isKnown(login) -> Promise<boolean>   already saved?
//   save(login) -> Promise
// }
function installSaveLogin(host) {
  if (window.__hassSaveLogin) return;
  window.__hassSaveLogin = true;

  const visible = (el) => el && el.offsetParent !== null;
  const userSel = "#userid, input[name=userid], input[type=email], input[autocomplete=username], input[autocomplete=email], input[name*=user i], input[name*=email i], input[name*=login i], input[id*=email i], input[id*=user i]";
  const findUser = (root = document) => [...root.querySelectorAll(userSel)].find((el) => visible(el) && el.type !== "password" && el.type !== "hidden" && el.value.trim());
  const findPass = (root = document) => [...root.querySelectorAll("input[type=password]")].find((el) => el.value);

  let lastSent = "";
  async function capture() {
    const pass = findPass();
    const user = findUser(pass?.form || document) || findUser();
    const site = location.hostname;
    if (!pass) {
      if (user) await host.remember({ email: user.value.trim(), site });
      return;
    }
    const prev = (await host.recall()) || {};
    const login = { email: (user && user.value.trim()) || prev.email || "", password: pass.value, site };
    const key = login.email + "\n" + login.password;
    if (key === lastSent) return;
    lastSent = key;
    await host.remember({ ...login, t: Date.now() });
    // If the page doesn't navigate away (single-page sign-ins), offer straight away.
    setTimeout(() => offer(), 1200);
  }

  document.addEventListener("submit", () => capture(), true);
  document.addEventListener(
    "click",
    (e) => {
      const b = e.target.closest?.("button, input[type=submit], input[type=button], [role=button], a");
      if (!b) return;
      const t = (b.textContent || b.value || b.id || "").toLowerCase();
      if (b.type === "submit" || /sign ?in|log ?in|continue|next|submit|sgnbt/.test(t)) capture();
    },
    true
  );
  document.addEventListener("keydown", (e) => e.key === "Enter" && e.target?.tagName === "INPUT" && capture(), true);

  let shown = false;
  async function offer() {
    if (shown) return;
    const c = await host.recall();
    if (!c || !c.password || !c.t || Date.now() - c.t > 90_000) return;
    // Still looking at the password box with the same password? The sign-in probably failed or hasn't finished.
    const pass = findPass();
    if (pass && pass.value === c.password && visible(pass)) return;
    if (await host.isKnown(c)) {
      await host.forget();
      return;
    }
    shown = true;
    showBar(c);
  }

  function showBar(c) {
    const box = document.createElement("div");
    box.style.cssText = "all:initial;position:fixed;z-index:2147483647;right:18px;bottom:18px;";
    const root = box.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        .bar{font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#eeedff;background:linear-gradient(180deg,#1d1a36,#121122);
          border:1px solid rgba(139,92,246,.55);border-radius:16px;padding:14px 16px;width:320px;box-shadow:0 18px 50px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.04) inset;
          display:flex;flex-direction:column;gap:10px;animation:in .35s cubic-bezier(.34,1.56,.64,1)}
        @keyframes in{from{opacity:0;transform:translateY(16px) scale(.96)}}
        .top{display:flex;gap:10px;align-items:center}
        .logo{width:30px;height:30px;border-radius:9px;flex:none;background:linear-gradient(135deg,#a78bfa,#7c5cff 55%,#22d3ee);display:grid;place-items:center}
        .logo svg{width:18px;height:18px}
        b{font-weight:650;display:block}
        .who{color:#b9a6ff;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:240px}
        .row{display:flex;gap:8px;justify-content:flex-end}
        button{font:inherit;font-weight:600;border-radius:10px;padding:8px 14px;cursor:pointer;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#eeedff}
        button:hover{background:rgba(255,255,255,.12)}
        .save{border:none;color:#fff;background:linear-gradient(135deg,#8b5cf6,#6d4aff);box-shadow:0 6px 18px rgba(124,92,255,.45)}
        .save:hover{filter:brightness(1.1);background:linear-gradient(135deg,#8b5cf6,#6d4aff)}
        .done{color:#34d399;font-weight:650}
      </style>
      <div class="bar" role="dialog" aria-label="Save login">
        <div class="top">
          <div class="logo"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/></svg></div>
          <div><b>Save this login?</b><div class="who"></div></div>
        </div>
        <div class="row"><button class="no">Not now</button><button class="save">Save login</button></div>
      </div>`;
    root.querySelector(".who").textContent = (c.email || "(no email)") + " · " + c.site;
    const close = () => box.remove();
    root.querySelector(".no").onclick = () => { host.forget(); close(); };
    root.querySelector(".save").onclick = async () => {
      await host.save({ email: c.email, password: c.password, site: c.site });
      await host.forget();
      root.querySelector(".row").innerHTML = '<span class="done">✓ Saved to Hunter\'s Account Security System</span>';
      setTimeout(close, 1800);
    };
    (document.body || document.documentElement).appendChild(box);
    setTimeout(close, 45_000);
  }

  // Signed in and landed on the next page: offer to save.
  if (document.readyState === "complete") setTimeout(offer, 600);
  else window.addEventListener("load", () => setTimeout(offer, 600));
}
