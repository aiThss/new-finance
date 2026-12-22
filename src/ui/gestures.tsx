import { Trash2 } from "lucide-react";
import { useRef, type PointerEvent, type ReactNode } from "react";
import { haptic } from "@/lib/platform";

const LOCK = 10;
const DELETE_AT = 96;

type Track = { x: number; y: number; dx: number; axis: "x" | "y" | null; armed: boolean };

/** Vuốt trái một dòng để xóa. Vuốt dọc vẫn cuộn trang; nút Xóa trong form là lối thay thế. */
export function SwipeRow({ onDelete, children }: { onDelete: () => unknown; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const track = useRef<Track | null>(null);
  const swiped = useRef(false);

  const place = (dx: number, animated: boolean) => {
    const el = row.current;
    if (!el) return;
    el.style.transition = animated ? "transform 280ms cubic-bezier(0.16, 1, 0.3, 1)" : "none";
    el.style.transform = dx ? `translateX(${dx}px)` : "";
  };
  const onDown = (e: PointerEvent) => {
    swiped.current = false;
    if (e.pointerType === "mouse") return;
    track.current = { x: e.clientX, y: e.clientY, dx: 0, axis: null, armed: false };
  };
  const onMove = (e: PointerEvent) => {
    const t = track.current;
    if (!t) return;
    const dx = e.clientX - t.x;
    const dy = e.clientY - t.y;
    if (!t.axis) {
      if (Math.hypot(dx, dy) < LOCK) return;
      t.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : "y";
      if (t.axis === "x") {
        swiped.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    }
    if (t.axis !== "x") return;
    t.dx = Math.min(0, dx);
    const armed = t.dx < -DELETE_AT;
    if (armed !== t.armed) {
      t.armed = armed;
      haptic();
      row.current?.parentElement?.toggleAttribute("data-armed", armed);
    }
    place(t.dx, false);
  };
  const onEnd = (e: PointerEvent) => {
    const t = track.current;
    track.current = null;
    row.current?.parentElement?.removeAttribute("data-armed");
    if (t?.axis !== "x") return;
    if (t.armed && e.type === "pointerup") {
      place(-window.innerWidth, true);
      setTimeout(() => void Promise.resolve(onDelete()).catch(() => place(0, true)), 160);
    } else place(0, true);
  };
  return (
    <div className="group relative overflow-hidden bg-danger-soft">
      <span aria-hidden className="absolute inset-y-0 right-0 flex w-24 items-center justify-center text-danger transition-transform duration-200 group-data-armed:scale-125">
        <Trash2 className="size-5" />
      </span>
      <div
        ref={row}
        className="relative touch-pan-y bg-surface"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        // Vuốt xong không được tính là bấm vào dòng.
        onClickCapture={(e) => swiped.current && (e.stopPropagation(), e.preventDefault(), (swiped.current = false))}
      >
        {children}
      </div>
    </div>
  );
}

/** Vuốt ngang một vùng để qua mục trước/sau (đổi tháng). */
export function useSwipe(onPrevious: () => void, onNext: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: PointerEvent) => {
      start.current = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e: PointerEvent) => {
      if (!start.current) return;
      const dx = e.clientX - start.current.x;
      const dy = e.clientY - start.current.y;
      start.current = null;
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      haptic();
      (dx > 0 ? onPrevious : onNext)();
    },
    onPointerCancel: () => void (start.current = null),
    style: { touchAction: "pan-y" } as const,
  };
}
