import { useEffect, useSyncExternalStore } from "react";
import { registerSW } from "virtual:pwa-register";
import { isNative } from "@/lib/platform";

const CHECK_COOLDOWN_MS = 60_000;

type PwaState = { apply: (() => void) | null; promptNonce: number };
let state: PwaState = { apply: null, promptNonce: 0 };
let registered = false;
let lastCheckAt = 0;
const listeners = new Set<() => void>();
const setState = (next: Partial<PwaState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

/** Bản web/PWA: tự kiểm tra bản mới khi mở app và khi quay lại tab; luôn hiện nhắc nếu có bản mới. */
export function usePwaUpdate() {
  useEffect(() => {
    if (isNative || import.meta.env.DEV || registered) return;
    registered = true;
    let registration: ServiceWorkerRegistration | undefined;
    const check = (force = false) => {
      if (!registration) return;
      const now = Date.now();
      if (!force && now - lastCheckAt < CHECK_COOLDOWN_MS) return;
      lastCheckAt = now;
      void registration.update().catch(() => {});
    };
    const update = registerSW({
      onRegisteredSW: (_url, reg) => {
        registration = reg;
        check(true);
      },
      onNeedRefresh: () => {
        setState({ apply: () => void update(true), promptNonce: state.promptNonce + 1 });
      },
    });
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (state.apply) setState({ promptNonce: state.promptNonce + 1 });
      check(false);
    };
    const onOnline = () => check(false);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, []);
}

export const usePwaUpdateState = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => state,
  );
