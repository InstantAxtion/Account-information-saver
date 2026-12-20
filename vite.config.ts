import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// base "./" so the same build works from file:// (Electron) and Capacitor (Android).
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: { outDir: "dist" },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
});
