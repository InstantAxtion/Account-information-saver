const { app, BrowserWindow, shell, Menu, ipcMain } = require("electron");
const path = require("path");

// The app used to be called "Account Vault": keep using its data folder so nobody has to sign in again.
app.setPath("userData", path.join(app.getPath("appData"), "Account Vault"));

// Remember the window size/position and whether it was maximized or full screen.
const fs = require("fs");
const stateFile = () => path.join(app.getPath("userData"), "window-state.json");
function loadState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), "utf8")); } catch { return { maximized: true }; }
}
function saveState(win) {
  try {
    const prev = loadState();
    fs.writeFileSync(stateFile(), JSON.stringify({ ...prev, bounds: win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen(), scale: win.__scale ?? prev.scale }));
  } catch {}
}

function openHttps(url) {
  try {
    const link = new URL(url);
    if (link.protocol === "https:" && !link.username && !link.password) {
      shell.openExternal(link.href).catch(() => {});
    }
  } catch { /* Ignore malformed links. */ }
}

function createWindow() {
  const state = loadState();
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    ...(state.bounds || {}),
    show: false,
    minWidth: 380,
    backgroundColor: "#08080f",
    title: "Hunter's Account Security System",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  mainWindow = win;
  win.once("ready-to-show", () => {
    if (state.fullscreen) win.setFullScreen(true);
    else if (state.maximized) win.maximize();
    win.show();
  });
  win.on("close", () => saveState(win));

  // Scale the whole interface with the window, so it isn't tiny on big / high-resolution screens.
  // userScale comes from Settings → Size (or Ctrl + / Ctrl - / Ctrl 0).
  let userScale = state.scale || 1;
  const applyZoom = () => {
    if (win.isDestroyed()) return;
    const { width, height } = win.getContentBounds();
    const auto = Math.min(1.8, Math.max(1, Math.min(width / 1400, height / 850)));
    win.webContents.setZoomFactor(Math.round(auto * userScale * 100) / 100);
  };
  win.on("resize", applyZoom);
  win.webContents.on("did-finish-load", applyZoom);
  ipcMain.removeHandler("ui-scale");
  ipcMain.handle("ui-scale", (_e, v) => {
    if (typeof v === "number" && v >= 0.6 && v <= 2) {
      userScale = v;
      state.scale = win.__scale = v;
      applyZoom();
    }
    return userScale;
  });
  // F11 toggles full screen.
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (input.control && ["=", "+", "-", "0"].includes(input.key)) {
      e.preventDefault();
      userScale = input.key === "0" ? 1 : Math.min(2, Math.max(0.6, Math.round((userScale + (input.key === "-" ? -0.1 : 0.1)) * 10) / 10));
      state.scale = win.__scale = userScale;
      applyZoom();
      win.webContents.send("ui-scale-changed", userScale);
    }
  });
  win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  // Open external links in the real browser, never inside the vault window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openHttps(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    e.preventDefault();
    openHttps(url);
  });
}

// ---------- eBay quick sign-in ----------
// Each saved account gets its own browser session ("partition"), so it stays signed in to eBay
// separately and switching accounts is one click. The login form is filled in automatically.
const EBAY_SIGNIN = "https://signin.ebay.com/ws/eBayISAPI.dll?SignIn";
const ebayWindows = new Map();

function fillScript(email, password) {
  return `(() => {
    if (location.origin !== "https://signin.ebay.com") return;
    if (window.__vaultFill) return;
    window.__vaultFill = true;
    const email = ${JSON.stringify(email)}, password = ${JSON.stringify(password)};
    const visible = (el) => el && el.offsetParent !== null && !el.disabled;
    const setValue = (el, v) => {
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const click = (sel) => { const b = document.querySelector(sel); if (visible(b)) setTimeout(() => b.click(), 350); };
    let userDone = false, passDone = false, ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      const pass = [...document.querySelectorAll("#pass, input[type=password]")].find(visible);
      const user = [...document.querySelectorAll("#userid, input[name=userid], input[type=email], input[autocomplete=username]")].find(visible);
      if (!userDone && user) {
        userDone = true;
        if (user.value !== email) setValue(user, email);
        if (!pass) click("#signin-continue-btn, button[type=submit]");
      }
      if (!passDone && pass) {
        passDone = true;
        setValue(pass, password);
        click("#sgnBt, button[type=submit]");
      }
      if ((passDone) || ticks > 240) clearInterval(timer);
    }, 250);
  })();`;
}

// ---------- "Save login" bar in the eBay windows ----------
const saveLoginScript =
  fs.readFileSync(path.join(__dirname, "..", "extension", "capture.js"), "utf8") +
  "\n;installSaveLogin(window.hassBridge);";
const candidates = new Map(); // eBay window -> sign-in details typed there (memory only)
let knownLogins = new Set();
let mainWindow = null;
const loginHash = (email, password) =>
  require("crypto").createHash("sha256").update(`${String(email || "").trim().toLowerCase()}\n${password || ""}`).digest("hex").slice(0, 24);

ipcMain.on("known-logins", (_e, hashes) => { knownLogins = new Set(Array.isArray(hashes) ? hashes : []); });
ipcMain.handle("login-remember", (e, partial) => { candidates.set(e.sender.id, { ...(candidates.get(e.sender.id) || {}), ...partial }); });
ipcMain.handle("login-recall", (e) => candidates.get(e.sender.id) || null);
ipcMain.handle("login-forget", (e) => { candidates.delete(e.sender.id); });
ipcMain.handle("login-known", (_e, l) => knownLogins.has(loginHash(l && l.email, l && l.password)));
ipcMain.handle("login-save", (_e, l) => {
  if (!l || !l.password || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("save-login", { email: String(l.email || ""), password: String(l.password), site: String(l.site || "") });
  knownLogins.add(loginHash(l.email, l.password));
});

ipcMain.handle("ebay-signin", (_e, account) => {
  const { id, email, password } = account || {};
  if (!id || !email) return;
  const existing = ebayWindows.get(id);
  if (existing && !existing.isDestroyed()) {
    existing.show();
    existing.focus();
    return;
  }
  const win = new BrowserWindow({
    width: 1200,
    height: 850,
    title: `eBay · ${email}`,
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    webPreferences: {
      partition: `persist:ebay-${id}`,
      preload: path.join(__dirname, "ebay-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // Look like regular Chrome so eBay serves its normal sign-in page.
  win.webContents.setUserAgent(win.webContents.getUserAgent().replace(/\s?(Electron|account-vault)\/\S+/g, ""));
  win.on("page-title-updated", (e) => {
    e.preventDefault();
    win.setTitle(`eBay · ${email}`);
  });
  win.webContents.on("did-finish-load", () => {
    const url = win.webContents.getURL();
    if (!url.startsWith("https://signin.ebay.com/")) return;
    win.webContents.executeJavaScript(fillScript(email, password)).catch(() => {});
    win.webContents.executeJavaScript(saveLoginScript).catch(() => {});
  });
  const isEbay = (url) => /^https:\/\/([a-z0-9-]+\.)*ebay\.com\//i.test(url);
  const guard = (event, url) => {
    if (!isEbay(url)) event.preventDefault();
  };
  win.webContents.on("will-navigate", guard);
  win.webContents.on("will-redirect", guard);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isEbay(url)) {
      win.loadURL(url);
    } else {
      openHttps(url);
    }
    return { action: "deny" };
  });
  const wcId = win.webContents.id;
  win.on("closed", () => { ebayWindows.delete(id); candidates.delete(wcId); });
  ebayWindows.set(id, win);
  win.loadURL(EBAY_SIGNIN);
});

// ---------- In-app updates ----------
// New versions are published as GitHub Releases by CI (see .github/workflows/build.yml).
// The repo is private: the GitHub key saved in Settings → Updates is used to read its releases.
let updater = null;
function getUpdater(token) {
  if (!updater) {
    updater = require("electron-updater").autoUpdater;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = true;
  }
  if (token) updater.setFeedURL({ provider: "github", owner: "InstantAxtion", repo: "Account-information-saver", private: true, token });
  return updater;
}

ipcMain.handle("update-check", async (_e, token) => {
  const current = app.getVersion();
  if (!app.isPackaged) return { available: false, current, error: "Updates only work in the installed app." };
  if (!token) return { available: false, current, error: "Add your GitHub update key in Settings → Updates." };
  try {
    const r = await getUpdater(token).checkForUpdates();
    const version = r && r.updateInfo ? r.updateInfo.version : undefined;
    return { available: Boolean(r && r.isUpdateAvailable), version, current };
  } catch (e) {
    const msg = String((e && e.message) || e);
    const error = /401|bad credentials/i.test(msg)
      ? "Your GitHub update key doesn't work any more. Add a new one in Settings → Updates."
      : /403|404/i.test(msg)
        ? "The update key can't see the app's repository, or nothing is published yet."
        : /latest\.yml/i.test(msg)
          ? "No published updates yet."
          : "Couldn't reach the update server. Check your internet.";
    return { available: false, current, error };
  }
});

ipcMain.handle("update-install", async (e, token) => {
  const u = getUpdater(token);
  const onProgress = (p) => { if (!e.sender.isDestroyed()) e.sender.send("update-progress", Math.round(p.percent)); };
  u.on("download-progress", onProgress);
  try {
    await u.checkForUpdates();
    await u.downloadUpdate();
  } finally {
    u.removeListener("download-progress", onProgress);
  }
  // Closes the app, runs the installer silently and reopens the new version.
  setImmediate(() => u.quitAndInstall(true, true));
});

// ---------- Uninstall ----------
// Runs the Windows uninstaller silently once the app has closed, then removes every bit of local data
// (sign-in, offline cache, eBay sessions, update cache). The synced vault on the server is not touched.
ipcMain.handle("uninstall", () => {
  if (process.platform !== "win32" || !app.isPackaged) return { ok: false, error: "Only the installed Windows app can uninstall itself." };
  const os = require("os");
  const { spawn } = require("child_process");
  const dir = path.dirname(process.execPath);
  const uninstaller = fs.readdirSync(dir).find((f) => /^Uninstall .*\.exe$/i.test(f));
  if (!uninstaller) return { ok: false, error: "Couldn't find the uninstaller. Use Windows Settings → Apps instead." };
  const q = (p) => `"${p.replace(/"/g, "")}"`;
  const script = path.join(os.tmpdir(), `hass-uninstall-${Date.now()}.cmd`);
  fs.writeFileSync(
    script,
    [
      "@echo off",
      `:wait`,
      `tasklist /fi "PID eq ${process.pid}" | find "${process.pid}" >nul && (timeout /t 1 /nobreak >nul & goto wait)`,
      `start "" /wait ${q(path.join(dir, uninstaller))} /S`,
      "timeout /t 6 /nobreak >nul",
      `rmdir /s /q ${q(app.getPath("userData"))}`,
      `rmdir /s /q ${q(path.join(app.getPath("appData"), app.getName()))}`,
      `rmdir /s /q ${q(path.join(process.env.LOCALAPPDATA || "", "account-vault-updater"))}`,
      `rmdir /s /q ${q(dir)}`,
      `del "%~f0"`,
    ].join("\r\n")
  );
  spawn("cmd.exe", ["/c", script], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  setTimeout(() => app.exit(0), 300);
  return { ok: true };
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  app.whenReady().then(() => {
    if (process.platform !== "darwin") Menu.setApplicationMenu(null);
    createWindow();
    app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
  });
  app.on("window-all-closed", () => process.platform !== "darwin" && app.quit());
}
