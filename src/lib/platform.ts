import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { Share } from "@capacitor/share";

export const isNative = Capacitor.isNativePlatform();
export const isAndroid = Capacitor.getPlatform() === "android";
export const APP_VERSION = __APP_VERSION__;

/** Rung nhẹ xác nhận thao tác chạm; thiết bị không hỗ trợ thì im lặng. */
export function haptic(kind: "tap" | "success" = "tap") {
  if (!isNative) return;
  const done = kind === "success" ? Haptics.notification({ type: NotificationType.Success }) : Haptics.impact({ style: ImpactStyle.Light });
  done.catch(() => {});
}

/** Web: tải thẳng. APK: ghi vào Cache rồi mở hộp chia sẻ của Android. Trả false nếu người dùng đóng hộp chia sẻ. */
export async function saveTextFile(name: string, mime: string, text: string): Promise<boolean> {
  if (isNative) {
    const { uri } = await Filesystem.writeFile({ path: `exports/${name}`, data: text, directory: Directory.Cache, encoding: Encoding.UTF8, recursive: true });
    try {
      await Share.share({ title: name, files: [uri] });
      return true;
    } catch (error) {
      if (/cancel/i.test(String((error as Error)?.message))) return false;
      throw error;
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}

export const messageOf = (error: unknown, fallback = "Có lỗi xảy ra. Thử lại nhé."): string =>
  error instanceof Error && error.message && !/^\s*[[{]/.test(error.message) ? error.message : fallback;
