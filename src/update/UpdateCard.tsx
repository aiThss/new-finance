import { Download, PackageCheck, RefreshCw, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { APP_VERSION, isAndroid } from "@/lib/platform";
import { notifyError } from "@/ui/notify";
import { registerOverlayDismiss, useFormOpen } from "@/ui/overlays";
import { Button } from "@/ui/parts";
import type { Phase } from "./machine";
import { usePwaUpdateState } from "./pwa";
import { checkForUpdate, downloadUpdate, installUpdate, useUpdate } from "./updater";

const text = (phase: Phase, version = "", reason?: string): string =>
  ({
    idle: `Đang dùng bản ${APP_VERSION}`,
    available: `Có bản ${version}`,
    starting: "Đang chuẩn bị tải",
    downloading: `Đang tải bản ${version}`,
    paused: "Tạm dừng, chờ mạng để tải tiếp",
    downloaded: `Bản ${version} đã sẵn sàng`,
    installing: "Đang chờ bạn xác nhận cài đặt",
    needs_permission: "Cho phép Túi Nhỏ cài ứng dụng, rồi quay lại đây",
    installed: `Đã cập nhật lên bản ${APP_VERSION}`,
    failed: reason ?? "Cập nhật chưa xong",
  })[phase];

const promptDescription = (phase: Phase, version: string, percent?: number, reason?: string): string =>
  ({
    idle: "",
    available: `Bạn đang dùng bản ${APP_VERSION}. Cập nhật lên bản ${version} để có tính năng mới nhất; toàn bộ dữ liệu của bạn được giữ nguyên.`,
    starting: `Đang kết nối để tải Túi Nhỏ bản ${version}.`,
    downloading: `${percent !== undefined ? `Đã tải ${Math.round(percent)}%. ` : ""}Bạn có thể bấm Ẩn để tiếp tục dùng app trong lúc tải nền.`,
    paused: "Đang chờ có mạng ổn định để tiếp tục tải.",
    downloaded: `Bản ${version} đã tải xong. Bấm Cài đặt ngay để nâng cấp từ bản ${APP_VERSION}; dữ liệu của bạn được giữ nguyên.`,
    installing: "Xác nhận trên màn hình cài đặt Android để hoàn tất nâng cấp.",
    needs_permission: "Cấp quyền cài ứng dụng từ nguồn này trong Cài đặt Android, rồi quay lại Túi Nhỏ để tiếp tục.",
    installed: "",
    failed: `${reason ?? "Không tải được bản cập nhật."} Bạn có thể thử tải lại ngay.`,
  })[phase];

const PRIMARY_CAPSULE =
  "inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold whitespace-nowrap outline-none transition-[background-color,scale] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] active:scale-[0.97] motion-reduce:active:scale-100 bg-[#0088ff] text-white hover:brightness-95 group-data-[glass-tone=dark]/glass:bg-[#0091ff] group-data-[glass-tone=dark]/glass:hover:brightness-110 [&_svg]:size-4 [&_svg]:shrink-0";

function Progress() {
  const { phase, percent } = useUpdate();
  if (!["starting", "downloading", "paused"].includes(phase)) return null;
  return (
    <div role="progressbar" aria-label="Tiến độ tải" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent === undefined ? undefined : Math.round(percent)} className="h-2 overflow-hidden rounded-full bg-raised">
      <div className={`h-full rounded-full bg-fill transition-[width] duration-500 ${percent === undefined ? "w-1/4 animate-pulse" : ""}`} style={percent === undefined ? undefined : { width: `${percent}%` }} />
    </div>
  );
}

function UpdateAction({ className }: { className?: string }) {
  const { phase, release } = useUpdate();
  if (phase === "available") {
    return (
      <Button className={className} icon={<Download />} onClick={downloadUpdate}>
        Tải bản mới
      </Button>
    );
  }
  if (phase === "failed" && release) {
    return (
      <Button className={className} icon={<RefreshCw />} onClick={downloadUpdate}>
        Tải lại
      </Button>
    );
  }
  if (phase === "downloaded" || phase === "needs_permission" || phase === "installing") {
    return (
      <Button className={className} icon={<PackageCheck />} onClick={installUpdate}>
        {phase === "downloaded" ? "Cài đặt" : "Mở lại bước cài"}
      </Button>
    );
  }
  return null;
}

/**
 * Hộp thoại thông báo bản mới toàn app: tự bật ngay mỗi khi mở app / quay lại app có bản mới
 * (cả APK Android lẫn Web/PWA). Đợi nếu người dùng đang mở form nhập liệu.
 */
export function UpdatePrompt() {
  const android = useUpdate();
  const pwa = usePwaUpdateState();
  const formOpen = useFormOpen();
  const [dismissedAndroidNonce, setDismissedAndroidNonce] = useState(0);
  const [dismissedPwaNonce, setDismissedPwaNonce] = useState(0);

  const hasAndroidUpdate = isAndroid && Boolean(android.release) && android.phase !== "idle" && android.phase !== "installed";
  const showAndroid = hasAndroidUpdate && !formOpen && android.promptNonce > dismissedAndroidNonce;
  const showPwa = !isAndroid && Boolean(pwa.apply) && !formOpen && pwa.promptNonce > dismissedPwaNonce;
  const open = showAndroid || showPwa;

  const dismiss = () => {
    if (showAndroid) setDismissedAndroidNonce(android.promptNonce);
    if (showPwa) setDismissedPwaNonce(pwa.promptNonce);
  };

  useEffect(() => {
    if (!open) return;
    registerOverlayDismiss(dismiss);
    return () => registerOverlayDismiss(undefined);
  });

  if (!open) return null;

  if (showPwa && pwa.apply) {
    const apply = pwa.apply;
    return (
      <GlassDialog open onOpenChange={(next) => !next && dismiss()}>
        <GlassDialogContent>
          <GlassDialogIcon>
            <Sparkles />
          </GlassDialogIcon>
          <GlassDialogTitle>Có bản mới</GlassDialogTitle>
          <GlassDialogDescription>Túi Nhỏ vừa có bản cập nhật mới. Tải lại ngay để dùng phiên bản mới nhất; dữ liệu của bạn được giữ nguyên.</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose onClick={dismiss}>Để sau</GlassDialogClose>
            <GlassDialogClose variant="solid" onClick={apply}>
              <RefreshCw />
              Tải lại ngay
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    );
  }

  const release = android.release!;
  const { phase, percent, reason } = android;
  const busy = phase === "starting" || phase === "downloading" || phase === "paused";
  const readyToInstall = phase === "downloaded" || phase === "needs_permission" || phase === "installing";

  return (
    <GlassDialog open onOpenChange={(next) => !next && dismiss()}>
      <GlassDialogContent>
        <GlassDialogIcon>{readyToInstall ? <PackageCheck /> : busy ? <Download /> : <Sparkles />}</GlassDialogIcon>
        <GlassDialogTitle>
          {text(phase, release.version, reason)}
          {phase === "downloading" && percent !== undefined && <span className="num font-normal opacity-70"> · {Math.round(percent)}%</span>}
        </GlassDialogTitle>
        <GlassDialogDescription>{promptDescription(phase, release.version, percent, reason)}</GlassDialogDescription>
        <Progress />
        <GlassDialogFooter>
          <GlassDialogClose onClick={dismiss}>{busy ? "Tải nền" : "Để sau"}</GlassDialogClose>
          {phase === "available" && (
            <button type="button" data-glass-pick="" className={PRIMARY_CAPSULE} onClick={() => void downloadUpdate()}>
              <Download />
              Tải & cập nhật
            </button>
          )}
          {phase === "failed" && (
            <button type="button" data-glass-pick="" className={PRIMARY_CAPSULE} onClick={() => void downloadUpdate()}>
              <RefreshCw />
              Tải lại
            </button>
          )}
          {readyToInstall && (
            <button type="button" data-glass-pick="" className={PRIMARY_CAPSULE} onClick={() => void installUpdate()}>
              <PackageCheck />
              {phase === "downloaded" ? "Cài đặt ngay" : "Mở lại bước cài"}
            </button>
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

/** Nhắc bản mới ở Tổng quan. Chỉ hiện khi có việc để làm; mở lại app sẽ hiện lại nếu vẫn chưa cập nhật. */
export function UpdateBanner() {
  const { phase, release, percent, reason, promptNonce } = useUpdate();
  const [hiddenNonce, setHiddenNonce] = useState(0);
  if (!isAndroid || hiddenNonce >= promptNonce || phase === "idle" || phase === "installed" || !release) return null;
  return (
    <section aria-label="Cập nhật ứng dụng" className="panel flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">
          {text(phase, release.version, reason)}
          {phase === "downloading" && percent !== undefined && <span className="num font-normal text-muted"> {Math.round(percent)}%</span>}
        </p>
        <button type="button" aria-label="Ẩn nhắc cập nhật" onClick={() => setHiddenNonce(promptNonce)} className="press -m-1.5 grid size-11 shrink-0 place-items-center rounded-full text-muted">
          <X className="size-5" />
        </button>
      </div>
      <Progress />
      <UpdateAction className="w-full" />
    </section>
  );
}

/** Thẻ phiên bản trong Cài đặt. */
export function UpdateCard() {
  const { phase, release, percent, reason, checking, checked } = useUpdate();
  async function check() {
    try {
      await checkForUpdate({ force: true });
    } catch (error) {
      notifyError(error);
    }
  }
  const idle = phase === "idle" || phase === "installed" || (phase === "failed" && !release);
  return (
    <div className="panel flex flex-col gap-3 p-5">
      <div>
        <p className="font-semibold">
          {text(phase, release?.version, reason)}
          {phase === "downloading" && percent !== undefined && <span className="num font-normal text-muted"> {Math.round(percent)}%</span>}
        </p>
        <p className="text-[14px] text-muted">
          {!isAndroid ? "Bản web tự nhắc ngay khi có bản mới." : idle ? (checked ? "Đây là bản mới nhất." : "Tự kiểm tra và nhắc ngay mỗi khi mở app.") : `Đang dùng bản ${APP_VERSION}. Dữ liệu của bạn được giữ nguyên.`}
        </p>
      </div>
      <Progress />
      {isAndroid &&
        (idle || phase === "available" ? (
          <div className="flex flex-wrap gap-2.5">
            <UpdateAction className="flex-1" />
            <Button kind="soft" className="flex-1" disabled={checking} icon={<RefreshCw />} onClick={check}>
              {checking ? "Đang kiểm tra" : "Kiểm tra"}
            </Button>
          </div>
        ) : (
          <UpdateAction className="w-full" />
        ))}
    </div>
  );
}
