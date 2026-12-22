import { useEffect, useState } from "react";
import { registerSW } from "virtual:pwa-register";
import { isNative } from "@/lib/platform";
import { notifyInfo } from "@/ui/notify";
import { useFormOpen } from "@/ui/overlays";

/** Bản web: có bản mới thì nhắc, nhưng đợi tới khi không còn form nào đang mở. */
export function usePwaUpdate() {
  const [apply, setApply] = useState<(() => void) | null>(null);
  const formOpen = useFormOpen();
  useEffect(() => {
    if (isNative || import.meta.env.DEV) return;
    const update = registerSW({ onNeedRefresh: () => setApply(() => () => void update(true)) });
  }, []);
  useEffect(() => {
    if (apply && !formOpen) notifyInfo("Có bản mới", { id: "pwa-update", description: "Tải lại để dùng bản mới. Dữ liệu được giữ nguyên.", action: { label: "Tải lại", run: apply } });
  }, [apply, formOpen]);
}
