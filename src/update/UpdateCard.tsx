import { Download, PackageCheck, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { APP_VERSION, isAndroid } from "@/lib/platform";
import { notifyError } from "@/ui/notify";
import { Button } from "@/ui/parts";
import type { Phase } from "./machine";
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

function Progress() {
  const { phase, percent } = useUpdate();
  if (!["starting", "downloading", "paused"].includes(phase)) return null;
  return (
    <div role="progressbar" aria-label="Tiến độ tải" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent === undefined ? undefined : Math.round(percent)} className="h-2 overflow-hidden rounded-full bg-raised">
      <div className={`h-full rounded-full bg-accent transition-[width] duration-500 ${percent === undefined ? "w-1/4 animate-pulse" : ""}`} style={percent === undefined ? undefined : { width: `${percent}%` }} />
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

/** Nhắc bản mới ở Tổng quan. Chỉ hiện khi có việc để làm. */
export function UpdateBanner() {
  const { phase, release, percent, reason } = useUpdate();
  const [hidden, setHidden] = useState(false);
  if (!isAndroid || hidden || phase === "idle" || phase === "installed" || !release) return null;
  return (
    <section aria-label="Cập nhật ứng dụng" className="panel flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">
          {text(phase, release.version, reason)}
          {phase === "downloading" && percent !== undefined && <span className="num font-normal text-muted"> {Math.round(percent)}%</span>}
        </p>
        <button type="button" aria-label="Ẩn nhắc cập nhật" onClick={() => setHidden(true)} className="press -m-1.5 grid size-11 shrink-0 place-items-center rounded-full text-muted">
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
          {!isAndroid ? "Bản web tự nhắc khi có bản mới." : idle ? (checked ? "Đây là bản mới nhất." : "Tự kiểm tra trên GitHub khi có mạng.") : `Đang dùng bản ${APP_VERSION}. Dữ liệu của bạn được giữ nguyên.`}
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
