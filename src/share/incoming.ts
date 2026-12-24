import { useSyncExternalStore } from "react";
import { notifyError } from "@/ui/notify";

/** Khớp với public/share-target.js. */
const CACHE = "tui-nho-share";
const KEY = "/shared-image";

export const SHARE_FAILED = "Không nhận được ảnh vừa chia sẻ. Thử chia sẻ lại nhé.";

let image: File | null = null;
const listeners = new Set<() => void>();
const set = (next: File | null) => {
  image = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Ảnh từ app khác, chờ đến khi mở được màn Quét. Ảnh mới thay ảnh cũ. */
export const receiveSharedImage = (file: File) => set(file);

/** Lấy ảnh đang chờ. Mỗi ảnh chỉ lấy được một lần. */
export function takeSharedImage(): File | null {
  const taken = image;
  if (taken) set(null);
  return taken;
}

export const useSharedImage = () => useSyncExternalStore(subscribe, () => image);

/** Bản PWA: service worker cất ảnh vào cache rồi mở app kèm ?share=1 (hoặc 0 nếu không đọc được ảnh). */
export async function receivePwaShare() {
  const status = new URLSearchParams(location.search).get("share");
  if (status === null) return;
  history.replaceState(null, "", `${location.pathname}${location.hash}`);
  try {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(KEY);
    if (!saved) throw new Error("no image");
    const blob = await saved.blob();
    await caches.delete(CACHE);
    receiveSharedImage(new File([blob], "shared", { type: saved.headers.get("content-type") ?? blob.type }));
  } catch {
    notifyError(SHARE_FAILED);
  }
}
