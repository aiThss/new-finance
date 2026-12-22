import { App } from "@capacitor/app";
import { registerPlugin, SystemBars, SystemBarsStyle } from "@capacitor/core";
import { isAndroid } from "./lib/platform";
import { startUpdater } from "./update/updater";
import { closeTopOverlay } from "./ui/overlays";
import { currentPath, goBack } from "./ui/router";

const WindowAppearance = registerPlugin<{ setBackground(options: { color: string }): Promise<void> }>("WindowAppearance");

/** Nối app với Android: nút Back, màu thanh hệ thống, cập nhật APK. */
export function startNative() {
  if (!isAndroid) return;
  void App.addListener("backButton", () => {
    if (closeTopOverlay()) return;
    if (currentPath() === "/") void App.minimizeApp();
    else goBack();
  });
  window.addEventListener("tui-nho-theme", (event) => {
    const { dark, bg } = (event as CustomEvent<{ dark: boolean; bg: string }>).detail;
    SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
    WindowAppearance.setBackground({ color: bg }).catch(() => {});
  });
  startUpdater();
}
