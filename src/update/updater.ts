import { App } from "@capacitor/app";
import { registerPlugin } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import { APP_VERSION, isAndroid, messageOf } from "@/lib/platform";
import { notify } from "@/ui/notify";
import { nextUpdate, type NativeStatus, type UpdateEvent, type UpdateView } from "./machine";
import { isNewer, latestRelease, releaseFor, type Release } from "./release";

const REPO = __UPDATE_REPO__;
const MEMO = "tui-nho-update";
/** Chống gọi mạng liên tục khi chuyển qua lại giữa các app; mở lại sau 60 giây sẽ kiểm tra mới. */
export const RESUME_COOLDOWN_MS = 60_000;

interface ApkUpdaterPlugin {
  getStatus(): Promise<NativeStatus>;
  start(release: Release): Promise<NativeStatus>;
  install(): Promise<NativeStatus>;
}
const native = registerPlugin<ApkUpdaterPlugin>("ApkUpdater");

type Store = UpdateView & { checking: boolean; checked: boolean; promptNonce: number };
let store: Store = { phase: "idle", checking: false, checked: false, promptNonce: 0 };
let lastNetworkCheckAt = 0;
let started = false;
const listeners = new Set<() => void>();
const patch = (next: Partial<Store>) => {
  store = { ...store, ...next };
  listeners.forEach((l) => l());
};
const isActionable = (phase: UpdateView["phase"]) =>
  phase === "available" || phase === "downloaded" || phase === "needs_permission" || phase === "failed";

const send = (event: UpdateEvent) => {
  const prevPhase = store.phase;
  const prevVersion = store.release?.version;
  const { phase, release, percent, reason } = nextUpdate(store, event);
  const newlyPromptable =
    (phase === "available" && (prevPhase !== "available" || prevVersion !== release?.version)) ||
    (phase === "downloaded" && prevPhase !== "downloaded");
  patch({
    phase,
    release,
    percent,
    reason,
    ...(newlyPromptable ? { promptNonce: store.promptNonce + 1 } : {}),
  });
};
export const getUpdateSnapshot = () => store;
export const useUpdate = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    getUpdateSnapshot,
  );

function readMemo(): { at: number; release: Release | null } | null {
  try {
    return JSON.parse(localStorage.getItem(MEMO) ?? "null") as { at: number; release: Release | null } | null;
  } catch {
    return null;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
function receive(status: NativeStatus) {
  const prevPhase = store.phase;
  send({ type: "native", status, release: status.version ? (store.release?.version === status.version ? store.release : releaseFor(REPO, status.version)) : undefined });
  clearTimeout(timer);
  if (status.state === "downloading" || status.state === "paused") timer = setTimeout(sync, 800);
  if (status.state === "downloaded" && prevPhase !== "downloaded" && store.release) {
    notify(`Bản ${store.release.version} đã tải xong`, {
      description: "Bấm Cài đặt để nâng cấp ngay. Dữ liệu của bạn được giữ nguyên.",
      action: { label: "Cài đặt", run: () => void installUpdate() },
    });
  }
  if (status.state === "installed") notify("Đã cập nhật Túi Nhỏ", { description: `Đang dùng bản ${APP_VERSION}.` });
}
async function sync() {
  try {
    receive(await native.getStatus());
  } catch (error) {
    send({ type: "failed", reason: messageOf(error, "Không đọc được trạng thái tải. Thử lại.") });
  }
}

/**
 * Kiểm tra bản mới từ GitHub Releases.
 * - `force: true` (mở app hoặc người dùng bấm Kiểm tra): luôn gọi mạng ngay, không dùng bộ nhớ tạm cũ.
 * - `force: false` (quay lại app từ nền): chỉ bỏ qua nếu vừa kiểm tra trong vòng 60 giây.
 * - Mất mạng ở lần kiểm tra tự động: vẫn giữ bản mới hơn đã biết trong bộ nhớ tạm (nếu có).
 */
export async function checkForUpdate({ force = false } = {}) {
  if (store.checking) return;
  const memo = readMemo();
  if (!force && lastNetworkCheckAt > 0 && Date.now() - lastNetworkCheckAt < RESUME_COOLDOWN_MS) {
    if (memo?.release && isNewer(memo.release.version, APP_VERSION)) {
      send({ type: "found", release: memo.release });
    }
    return;
  }
  patch({ checking: true });
  try {
    const release = await latestRelease(REPO);
    lastNetworkCheckAt = Date.now();
    try {
      localStorage.setItem(MEMO, JSON.stringify({ at: lastNetworkCheckAt, release }));
    } catch {
      /* bỏ qua nếu storage bị chặn */
    }
    send({ type: "found", release: release && isNewer(release.version, APP_VERSION) ? release : null });
    patch({ checked: true });
  } catch (error) {
    if (!force && memo?.release && isNewer(memo.release.version, APP_VERSION)) {
      send({ type: "found", release: memo.release });
    }
    throw error;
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

/** Nhắc lại thông báo bản mới (gọi mỗi khi mở lại app nếu vẫn đang có bản mới chờ cài). */
export function remindPendingUpdate() {
  if (isActionable(store.phase) && store.release) {
    patch({ promptNonce: store.promptNonce + 1 });
  }
}

export function startUpdater() {
  if (!isAndroid || started) return;
  started = true;

  // Hiện ngay nếu lần trước đã phát hiện bản mới (không phải chờ mạng xong).
  const cached = readMemo();
  if (cached?.release && isNewer(cached.release.version, APP_VERSION)) {
    send({ type: "found", release: cached.release });
  }

  // Mở lại app từ nền: đồng bộ trạng thái cài đặt, luôn nhắc lại nếu còn bản mới và kiểm tra lại nếu đã quá 60 giây.
  void App.addListener("resume", async () => {
    const waiting = store.phase === "needs_permission";
    if (waiting || store.phase === "installing") {
      await sync();
      if (waiting && store.phase === "downloaded") await installUpdate();
      return;
    }
    remindPendingUpdate();
    checkForUpdate().catch(() => {});
  });

  // Có mạng trở lại sau khi mở app lúc ngoại tuyến: tự kiểm tra bản mới ngay.
  if (typeof window !== "undefined") {
    window.addEventListener("online", () => {
      checkForUpdate().catch(() => {});
    });
  }

  // Mở app lần đầu: luôn kiểm tra mạng mới nhất (bỏ qua cache cũ) để thấy bản mới ngay.
  void sync()
    .then(() => checkForUpdate({ force: true }))
    .catch(() => {});
}

/** Chỉ dùng cho unit test để đặt lại trạng thái giữa các ca kiểm thử. */
export function _resetUpdaterForTest() {
  clearTimeout(timer);
  timer = undefined;
  lastNetworkCheckAt = 0;
  started = false;
  store = { phase: "idle", checking: false, checked: false, promptNonce: 0 };
}
