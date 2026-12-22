import { App } from "@capacitor/app";
import { registerPlugin } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import { APP_VERSION, isAndroid, messageOf } from "@/lib/platform";
import { notify } from "@/ui/notify";
import { nextUpdate, type NativeStatus, type UpdateEvent, type UpdateView } from "./machine";
import { isNewer, latestRelease, releaseFor, type Release } from "./release";

const REPO = __UPDATE_REPO__;
const MEMO = "tui-nho-update";
const CHECK_EVERY = 6 * 3600_000;

interface ApkUpdaterPlugin {
  getStatus(): Promise<NativeStatus>;
  start(release: Release): Promise<NativeStatus>;
  install(): Promise<NativeStatus>;
}
const native = registerPlugin<ApkUpdaterPlugin>("ApkUpdater");

type Store = UpdateView & { checking: boolean; checked: boolean };
let store: Store = { phase: "idle", checking: false, checked: false };
const listeners = new Set<() => void>();
const patch = (next: Partial<Store>) => {
  store = { ...store, ...next };
  listeners.forEach((l) => l());
};
const send = (event: UpdateEvent) => {
  const { phase, release, percent, reason } = nextUpdate(store, event);
  patch({ phase, release, percent, reason });
};
export const useUpdate = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => store,
  );

let timer: ReturnType<typeof setTimeout> | undefined;
function receive(status: NativeStatus) {
  send({ type: "native", status, release: status.version ? (store.release?.version === status.version ? store.release : releaseFor(REPO, status.version)) : undefined });
  clearTimeout(timer);
  if (status.state === "downloading" || status.state === "paused") timer = setTimeout(sync, 800);
  if (status.state === "installed") notify("Đã cập nhật Túi Nhỏ", { description: `Đang dùng bản ${APP_VERSION}.` });
}
async function sync() {
  try {
    receive(await native.getStatus());
  } catch (error) {
    send({ type: "failed", reason: messageOf(error, "Không đọc được trạng thái tải. Thử lại.") });
  }
}

/** `force`: người dùng tự bấm. Lần tự động chỉ gọi mạng mỗi 6 giờ. */
export async function checkForUpdate({ force = false } = {}) {
  if (store.checking) return;
  let memo: { at: number; release: Release | null } | null = null;
  try {
    memo = JSON.parse(localStorage.getItem(MEMO) ?? "null");
  } catch {
    /* ghi nhớ hỏng thì coi như chưa kiểm tra */
  }
  patch({ checking: true });
  try {
    const fresh = !force && memo && Math.abs(Date.now() - memo.at) < CHECK_EVERY;
    const release = fresh ? memo!.release : await latestRelease(REPO);
    if (!fresh) localStorage.setItem(MEMO, JSON.stringify({ at: Date.now(), release }));
    send({ type: "found", release: release && isNewer(release.version, APP_VERSION) ? release : null });
    patch({ checked: true });
  } finally {
    patch({ checking: false });
  }
}

export async function downloadUpdate() {
  send({ type: "start" });
  if (store.phase !== "starting" || !store.release) return;
  try {
    receive(await native.start(store.release));
  } catch (error) {
    send({ type: "failed", reason: messageOf(error, "Không bắt đầu tải được. Thử lại.") });
  }
}

export async function installUpdate() {
  try {
    receive(await native.install());
  } catch (error) {
    send({ type: "failed", reason: messageOf(error, "Không mở được màn hình cài đặt. Thử lại.") });
  }
}

export function startUpdater() {
  if (!isAndroid) return;
  // Mở lại app: có thể vừa tải xong ở nền, vừa cấp quyền, hoặc vừa đóng hộp cài đặt.
  void App.addListener("resume", async () => {
    const waiting = store.phase === "needs_permission";
    if (waiting || store.phase === "installing") {
      await sync();
      if (waiting && store.phase === "downloaded") await installUpdate();
    } else if (store.phase === "idle") checkForUpdate().catch(() => {});
  });
  void sync().then(() => checkForUpdate()).catch(() => {});
}
