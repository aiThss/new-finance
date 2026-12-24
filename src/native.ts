import { App } from "@capacitor/app";
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from "@capacitor/core";
import { isAndroid } from "./lib/platform";
import { receiveSharedImage, SHARE_FAILED } from "./share/incoming";
import { startUpdater } from "./update/updater";
import { notifyError } from "./ui/notify";
import { closeTopOverlay } from "./ui/overlays";
import { currentPath, goBack } from "./ui/router";

const WindowAppearance = registerPlugin<{ setBackground(options: { color: string }): Promise<void> }>("WindowAppearance");

type SharedImage = { path?: string; type?: string; failed?: boolean };
const ShareTarget = registerPlugin<{
  addListener(event: "image", listener: (image: SharedImage) => void): Promise<unknown>;
  discard(options: { path: string }): Promise<void>;
}>("ShareTarget");

async function readSharedImage({ path, type }: SharedImage) {
  try {
    if (!path) throw new Error("no image");
    const blob = await (await fetch(Capacitor.convertFileSrc(path))).blob();
    receiveSharedImage(new File([blob], "shared", { type }));
  } catch {
    notifyError(SHARE_FAILED);
  }
  if (path) ShareTarget.discard({ path }).catch(() => {});
}

/** Nối app với Android: nút Back, màu thanh hệ thống, ảnh chia sẻ, cập nhật APK. */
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
  void ShareTarget.addListener("image", (image) => void readSharedImage(image));
  startUpdater();
}
