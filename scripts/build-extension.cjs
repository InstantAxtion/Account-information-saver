// Packs the built web app (dist/) into Chrome and Firefox extensions.
// Run: npm run build && node scripts/build-extension.cjs
// Output: release/Hunters-Account-Security-System-Chrome.zip and -Firefox.zip (+ unpacked folders in release/extension-*)
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const pkg = require(path.join(root, "package.json"));
const out = path.join(root, "release");
const NAME = "Hunter's Account Security System";
const FILE = "Hunters-Account-Security-System";
// Chrome needs 1-4 dot-separated integers.
const version = pkg.version.split(".").slice(0, 3).map((n) => String(parseInt(n, 10) || 0)).join(".");

if (!fs.existsSync(path.join(root, "dist/index.html"))) throw new Error("Run `npm run build` first");

// eBay sites where "Copy listing" / "Paste listing" appear.
const EBAY = ["com", "co.uk", "ca", "com.au", "de", "fr", "it", "es", "ie", "at", "ch", "nl", "be", "pl"].map((d) => `https://*.ebay.${d}/*`);

function manifest(browser) {
  const m = {
    manifest_version: 3,
    name: NAME,
    short_name: "Hunter's Security",
    version,
    description: "Your Google accounts and passwords, synced. One-click eBay sign-in, fill and save logins.",
    action: { default_popup: "index.html", default_title: NAME, default_icon: { 16: "icons/16.png", 32: "icons/32.png", 48: "icons/48.png" } },
    icons: { 16: "icons/16.png", 32: "icons/32.png", 48: "icons/48.png", 128: "icons/128.png" },
    permissions: ["storage", "scripting", "activeTab", "tabs", "clipboardRead", "clipboardWrite"],
    host_permissions: ["https://*/*"],
    content_scripts: [
      { matches: ["https://*/*"], js: ["capture.js", "content.js"], run_at: "document_idle", all_frames: false },
      { matches: EBAY, js: ["listing.js"], run_at: "document_idle", all_frames: false },
    ],
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'self'" },
  };
  // One manifest for every browser: Chrome/Edge/Brave run the service worker and ignore "scripts";
  // Firefox (121+) runs "scripts" and ignores the service worker. So either zip works anywhere.
  m.background = { service_worker: "background.js", scripts: ["background.js"] };
  m.browser_specific_settings = { gecko: { id: "hunters-security@accountvault.app", strict_min_version: "121.0" } };
  return m;
}

async function icons(dir) {
  fs.mkdirSync(path.join(dir, "icons"), { recursive: true });
  const src = path.join(root, "build/icon.png");
  const cached = path.join(root, "resources/extension-icons");
  for (const s of [16, 32, 48, 128]) {
    const f = path.join(cached, `${s}.png`);
    if (!fs.existsSync(f)) throw new Error(`missing ${f} (run: node scripts/build-extension.cjs --icons)`);
    fs.copyFileSync(f, path.join(dir, "icons", `${s}.png`));
  }
  return src;
}

function zip(dir, file) {
  fs.rmSync(file, { force: true });
  if (process.platform === "win32") {
    execFileSync("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${dir}\\*' -DestinationPath '${file}'`]);
  } else {
    execFileSync("zip", ["-q", "-r", "-9", file, "."], { cwd: dir });
  }
}

(async () => {
  if (process.argv.includes("--icons")) {
    // One-off: render the app icon at the extension sizes (needs Playwright).
    const { chromium } = require("playwright");
    const svg = fs.readFileSync(path.join(root, "resources/icon.svg"), "utf8");
    const b = await chromium.launch();
    const p = await b.newPage();
    fs.mkdirSync(path.join(root, "resources/extension-icons"), { recursive: true });
    for (const s of [16, 32, 48, 128]) {
      await p.setViewportSize({ width: s, height: s });
      await p.setContent(`<style>html,body{margin:0;background:transparent}svg{width:${s}px;height:${s}px;display:block}</style>${svg}`);
      await p.screenshot({ path: path.join(root, `resources/extension-icons/${s}.png`), omitBackground: true });
    }
    await b.close();
    console.log("icons rendered");
    return;
  }
  fs.mkdirSync(out, { recursive: true });
  for (const browser of ["chrome", "firefox"]) {
    const dir = path.join(out, `extension-${browser}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.cpSync(path.join(root, "dist"), dir, { recursive: true });
    for (const f of ["background.js", "capture.js", "content.js", "listing.js"]) fs.copyFileSync(path.join(root, "extension", f), path.join(dir, f));
    await icons(dir);
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest(browser), null, 2));
    const label = browser === "chrome" ? "Chrome" : "Firefox";
    zip(dir, path.join(out, `${FILE}-${label}.zip`));
    console.log(`built ${FILE}-${label}.zip`);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
