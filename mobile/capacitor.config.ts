import type { CapacitorConfig } from "@capacitor/cli";

// The app is a native shell around the deployed Next.js site (it uses server routes, so it cannot be bundled statically).
// Set CAP_SERVER_URL to your HTTPS frontend URL before `cap sync`, e.g. https://crm.otomater.com
const url = process.env.CAP_SERVER_URL || "";

const config: CapacitorConfig = {
  appId: "com.otomater.crm",
  appName: "Otomater CRM",
  webDir: "www",
  backgroundColor: "#081C2D",
  server: url ? { url, cleartext: url.startsWith("http://"), allowNavigation: [new URL(url).hostname] } : undefined,
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: "#081C2D", showSpinner: false },
    StatusBar: { style: "DARK", backgroundColor: "#081C2D" },
  },
};
export default config;
