import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.accountvault.app",
  appName: "Hunter's Account Security System",
  webDir: "dist",
  android: { allowMixedContent: false },
};

export default config;
