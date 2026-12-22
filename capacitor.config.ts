import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.aithss.tuinho",
  appName: "Túi Nhỏ",
  webDir: "dist",
  loggingBehavior: "none",
  server: { androidScheme: "https" },
  plugins: { SystemBars: { insetsHandling: "native", initialViewportFitValueHint: "cover" } },
};
export default config;
