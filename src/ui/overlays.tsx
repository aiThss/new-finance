import { X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  createConfirm,
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";

/* ------------------------------ Hộp hỏi lại ------------------------------ */

type Question = { title: string; description?: string; action: string; cancel?: string; destructive?: boolean };
const ask = createConfirm();
let setQuestion: ((q: Question) => void) | undefined;
let asking = false;

export async function confirm(question: Question): Promise<boolean> {
  if (asking) return false;
  asking = true;
  setQuestion?.(question);
  try {
    return await ask();
  } finally {
    asking = false;
  }
}

export function ConfirmHost() {
  const [question, set] = useState<Question>({ title: "", action: "" });
  useEffect(() => {
    setQuestion = set;
    return () => void (setQuestion = undefined);
  }, []);
  return (
    <GlassDialog alert controller={ask.controller}>
      <GlassDialogContent>
        <GlassDialogTitle>{question.title}</GlassDialogTitle>
        {question.description && <GlassDialogDescription>{question.description}</GlassDialogDescription>}
        <GlassDialogFooter>
          <GlassDialogClose>{question.cancel ?? "Hủy"}</GlassDialogClose>
          <GlassDialogClose variant={question.destructive ? "destructive" : "solid"} value="confirm">
            {question.action}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

/* ------------------------------- Tấm trượt ------------------------------- */

type SheetEntry = { id: number; title: string; content: ReactNode; form: boolean; closing: boolean };
let sheets: readonly SheetEntry[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const requests = new Map<number, () => void>();
const CLOSE_MS = 210;

const update = (next: readonly SheetEntry[]) => {
  sheets = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** `form`: đang nhập liệu, nên app không nhắc cập nhật lúc này. */
export function openSheet(title: string, content: ReactNode, { form = false } = {}) {
  update([...sheets, { id: nextId++, title, content, form, closing: false }]);
}

function dropSheet(id: number) {
  if (!sheets.some((s) => s.id === id && !s.closing)) return;
  update(sheets.map((s) => (s.id === id ? { ...s, closing: true } : s)));
  setTimeout(() => update(sheets.filter((s) => s.id !== id)), CLOSE_MS);
}

const openSheets = () => sheets.filter((s) => !s.closing);
let customDismiss: (() => void) | undefined;
const dismissStack: (() => void)[] = [];
/** Cho phép hộp thoại toàn cục (vd: thông báo cập nhật) nhận nút Back trên Android. */
export function registerOverlayDismiss(dismiss?: () => void) {
  customDismiss = dismiss;
}
/** Đẩy lớp phủ tạm (vd: bảng chọn option) lên trên cùng để nhận Back Android và Escape trước Sheet. */
export function pushOverlayDismiss(dismiss: () => void): () => void {
  dismissStack.push(dismiss);
  return () => {
    const index = dismissStack.lastIndexOf(dismiss);
    if (index >= 0) dismissStack.splice(index, 1);
  };
}
export const hasDismissOverlay = () => dismissStack.length > 0 || Boolean(customDismiss);
export const hasOverlay = () => asking || hasDismissOverlay() || openSheets().length > 0;
const hasForm = () => sheets.some((s) => s.form);
export const useFormOpen = () => useSyncExternalStore(subscribe, hasForm);

/** Đóng lớp trên cùng (nút Back của Android). Trả false nếu không có lớp nào đang mở. */
export function closeTopOverlay(): boolean {
  if (asking) {
    ask.controller.close();
    return true;
  }
  const topDismiss = dismissStack.at(-1);
  if (topDismiss) {
    topDismiss();
    return true;
  }
  if (customDismiss) {
    customDismiss();
    return true;
  }
  const top = openSheets().at(-1);
  if (!top) return false;
  requests.get(top.id)?.();
  return true;
}

type SheetApi = { close: () => void; setDirty: (dirty: boolean) => void; keypadSlot: HTMLElement | null };
const SheetContext = createContext<SheetApi>({ close: () => {}, setDirty: () => {}, keypadSlot: null });
export const useSheet = () => useContext(SheetContext);

/** Báo form có thay đổi chưa lưu, để hỏi lại trước khi đóng. */
export function useDirty(dirty: boolean) {
  const { setDirty } = useSheet();
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
}

export function SheetHost() {
  const list = useSyncExternalStore(subscribe, () => sheets);
  const open = list.some((s) => !s.closing);
  useLayoutEffect(() => {
    const root = document.getElementById("root")!;
    root.inert = open;
    document.documentElement.style.overflow = open ? "hidden" : "";
  }, [open]);
  return createPortal(
    list.map((s) => <SheetFrame key={s.id} entry={s} />),
    document.body,
  );
}

function SheetFrame({ entry }: { entry: SheetEntry }) {
  const { id, title, content, closing } = entry;
  const panel = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const [keypadSlot, setKeypadSlot] = useState<HTMLElement | null>(null);
  const drag = useRef<{ y: number; at: number; dy: number } | null>(null);

  const close = useCallback(() => dropSheet(id), [id]);
  const setDirty = useCallback((value: boolean) => void (dirty.current = value), []);
  const request = useCallback(async () => {
    if (dirty.current) {
      const discard = await confirm({
        title: "Bỏ các thay đổi chưa lưu?",
        description: "Nội dung bạn vừa nhập sẽ mất.",
        action: "Bỏ thay đổi",
        cancel: "Nhập tiếp",
        destructive: true,
      });
      if (!discard) return;
    }
    close();
  }, [close]);

  useEffect(() => {
    requests.set(id, () => void request());
    return () => void requests.delete(id);
  }, [id, request]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || asking || hasDismissOverlay() || openSheets().at(-1)?.id !== id) return;
      e.preventDefault();
      void request();
    };
    const onUnload = (e: BeforeUnloadEvent) => dirty.current && e.preventDefault();
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [id, request]);

  const move = (dy: number, animated: boolean) => {
    const el = panel.current;
    if (!el) return;
    el.style.animation = "none";
    el.style.transition = animated ? "transform 320ms cubic-bezier(0.16, 1, 0.3, 1)" : "none";
    el.style.transform = dy ? `translateY(${dy}px)` : "";
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, at: e.timeStamp, dy: 0 };
  };
  const onMove = (e: PointerEvent) => {
    if (!drag.current) return;
    const raw = e.clientY - drag.current.y;
    drag.current.dy = raw > 0 ? raw : raw / 6; // kéo lên chỉ nhúc nhích, như có lực cản
    move(drag.current.dy, false);
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const speed = d.dy / Math.max(1, e.timeStamp - d.at);
    if (d.dy > 120 || (d.dy > 28 && speed > 0.55)) {
      // Có thay đổi chưa lưu: trả tấm về chỗ cũ trong lúc hỏi lại.
      if (dirty.current) move(0, true);
      void request();
    } else move(0, true);
  };

  const api = useMemo(() => ({ close, setDirty, keypadSlot }), [close, setDirty, keypadSlot]);
  return (
    <div className="sheet-root fixed inset-0 z-40 flex items-end justify-center min-[720px]:items-center" data-closing={closing ? "" : undefined} inert={closing}>
      <div className="sheet-scrim absolute inset-0 bg-(--scrim)" onClick={() => void request()} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="sheet-panel relative flex max-h-[calc(100dvh-env(safe-area-inset-top)-20px)] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface shadow-2xl outline-none min-[720px]:max-h-[88dvh] min-[720px]:w-[560px] min-[720px]:rounded-[28px]"
      >
        <div className="shrink-0 cursor-grab touch-none px-5 pt-2.5 pb-3 select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-edge/60 min-[720px]:invisible" />
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[19px] font-bold">{title}</h2>
            <button type="button" aria-label="Đóng" onClick={() => void request()} className="press -mr-1.5 grid size-11 place-items-center rounded-full bg-raised text-muted">
              <X className="size-5" />
            </button>
          </div>
        </div>
        <SheetContext.Provider value={api}>{content}</SheetContext.Provider>
        <div ref={setKeypadSlot} className="shrink-0" />
      </div>
    </div>
  );
}

/** Phần cuộn và phần nút cố định của một tấm trượt. */
export function SheetBody({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 pt-1 pb-5">{children}</div>;
}
export function SheetFooter({ children }: { children: ReactNode }) {
  return <div className="flex shrink-0 gap-2.5 border-t border-line bg-surface px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">{children}</div>;
}
