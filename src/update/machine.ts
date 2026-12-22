import type { Release } from "./release";

export type Phase = "idle" | "available" | "starting" | "downloading" | "paused" | "downloaded" | "installing" | "needs_permission" | "installed" | "failed";
export type NativeStatus = { state: Exclude<Phase, "available" | "starting">; version?: string; percent?: number; reason?: string };
export type UpdateView = { phase: Phase; release?: Release; percent?: number; reason?: string };
export type UpdateEvent =
  | { type: "found"; release: Release | null }
  | { type: "start" }
  | { type: "native"; status: NativeStatus; release?: Release }
  | { type: "failed"; reason: string };

const BUSY: readonly Phase[] = ["starting", "downloading", "paused", "installing", "needs_permission"];
export const isBusy = (phase: Phase) => BUSY.includes(phase);

/** idle → available → starting → downloading/paused → downloaded → installing/needs_permission → installed, hoặc failed rồi thử lại. */
export function nextUpdate(view: UpdateView, event: UpdateEvent): UpdateView {
  switch (event.type) {
    case "found":
      // Đang tải hoặc đang cài thì không để lần kiểm tra mới chen ngang.
      if (isBusy(view.phase)) return view;
      if (view.phase === "downloaded" && (!event.release || event.release.version === view.release?.version)) return view;
      return event.release ? { phase: "available", release: event.release } : { phase: "idle" };
    case "start":
      return view.release && ["available", "failed"].includes(view.phase) ? { phase: "starting", release: view.release } : view;
    case "failed":
      return { phase: "failed", release: view.release, reason: event.reason };
    case "native": {
      const { state, percent, reason } = event.status;
      const release = event.release ?? view.release;
      if (state === "idle") {
        // Máy không còn tệp tải nào: quay về chỗ có thể bấm tải.
        return view.phase === "available" ? view : release ? { phase: "available", release } : { phase: "idle" };
      }
      return { phase: state, release, ...(percent !== undefined && { percent }), ...(reason && { reason }) };
    }
  }
}
