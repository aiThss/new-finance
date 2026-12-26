import { useSyncExternalStore } from "react";
import { closeTopOverlay, hasOverlay } from "./overlays";

/** Router theo hash: chạy giống nhau trên web, PWA ngoại tuyến và trong APK. */
export type Path =
  | "/"
  | "/giao-dich"
  | "/thung-rac"
  | "/bao-cao"
  | "/them"
  | "/tai-khoan"
  | "/danh-muc"
  | "/ngan-sach"
  | "/dinh-ky"
  | "/tra-no"
  | "/tro-ly"
  | "/cai-dat";

const listeners = new Set<() => void>();
const read = () => (location.hash.slice(1) || "/") as Path;
let current = read();
let depth = 0;

window.addEventListener("popstate", () => {
  if (hasOverlay() && read() !== current) {
    // Nút Back của trình duyệt khi đang mở form: đóng form, không rời màn hình.
    history.pushState(null, "", `#${current}`);
    closeTopOverlay();
    return;
  }
  if (read() === current) return;
  current = read();
  depth = Math.max(0, depth - 1);
  listeners.forEach((l) => l());
});

export function navigate(path: Path, { replace = false } = {}) {
  if (path === current) {
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  history[replace ? "replaceState" : "pushState"](null, "", `#${path}`);
  if (!replace) depth += 1;
  current = path;
  window.scrollTo(0, 0);
  listeners.forEach((l) => l());
}

export function goBack(fallback: Path = "/") {
  if (depth > 0) history.back();
  else navigate(fallback, { replace: true });
}

export const currentPath = () => current;
export const usePath = (): Path =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
