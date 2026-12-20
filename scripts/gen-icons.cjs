// Renders resources/icon.svg into the Windows icon and Android launcher/splash images.
// Run: node scripts/gen-icons.cjs   (needs Playwright + Chromium)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const icon = fs.readFileSync(path.join(root, "resources/icon.svg"), "utf8");
const mark = fs.readFileSync(path.join(root, "resources/mark.svg"), "utf8");
const res = path.join(root, "resources/android/res");
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const splashes = {
  "drawable": [480, 320],
  "drawable-land-mdpi": [480, 320], "drawable-land-hdpi": [800, 480], "drawable-land-xhdpi": [1280, 720],
  "drawable-land-xxhdpi": [1600, 960], "drawable-land-xxxhdpi": [1920, 1280],
  "drawable-port-mdpi": [320, 480], "drawable-port-hdpi": [480, 800], "drawable-port-xhdpi": [720, 1280],
  "drawable-port-xxhdpi": [960, 1600], "drawable-port-xxxhdpi": [1280, 1920],
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  async function render(file, w, h, html) {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;background:transparent">${html}</body></html>`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file, omitBackground: true });
  }
  const sized = (svg, s) => svg.replace("<svg ", `<svg width="${s}" height="${s}" style="display:block" `);

  await render(path.join(root, "build/icon.png"), 512, 512, sized(icon, 512));
  for (const [d, k] of Object.entries(densities)) {
    const dir = path.join(res, `mipmap-${d}`);
    const s = Math.round(48 * k), f = Math.round(108 * k);
    await render(path.join(dir, "ic_launcher.png"), s, s, `<div style="width:${s}px;height:${s}px;border-radius:${s * 0.22}px;overflow:hidden">${sized(icon, s)}</div>`);
    await render(path.join(dir, "ic_launcher_round.png"), s, s, `<div style="width:${s}px;height:${s}px;border-radius:50%;overflow:hidden">${sized(icon, s)}</div>`);
    await render(path.join(dir, "ic_launcher_foreground.png"), f, f, sized(icon, f));
  }
  for (const [d, [w, h]] of Object.entries(splashes)) {
    const m = Math.round(Math.min(w, h) * 0.35);
    await render(path.join(res, d, "splash.png"), w, h,
      `<div style="width:${w}px;height:${h}px;display:grid;place-items:center;background:#0d0c1b">${sized(mark, m)}</div>`);
  }
  fs.mkdirSync(path.join(res, "values"), { recursive: true });
  fs.writeFileSync(path.join(res, "values/ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#121226</color>\n</resources>\n`);
  await browser.close();
  console.log("icons generated");
})();
