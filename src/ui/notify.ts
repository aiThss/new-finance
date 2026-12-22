import { toast } from "@/components/liquid-glass/glass-toast";
import { messageOf } from "@/lib/platform";

type Action = { label: string; run: () => unknown };

/** Thông báo ngắn. Có `undo` thì ở lại lâu hơn để kịp bấm. */
export function notify(title: string, { description, action }: { description?: string; action?: Action } = {}) {
  toast.success(title, { description, duration: action ? 7000 : 3200, action: action && { label: action.label, onAction: action.run } });
}
export function notifyError(error: unknown, fallback?: string) {
  toast.error(typeof error === "string" ? error : messageOf(error, fallback), { duration: 6000 });
}
export function notifyInfo(title: string, { description, action, id }: { description?: string; action?: Action; id?: string } = {}) {
  toast.info(title, { id, description, duration: action ? 12000 : 4500, action: action && { label: action.label, onAction: action.run } });
}
