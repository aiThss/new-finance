import { useRef, useState, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { GlassButton } from "@/components/liquid-glass";
import { haptic } from "@/lib/platform";
import { navigate, usePath } from "./router";

type Spot = { side: "left" | "right"; y: number };
const KEY = "tui-nho-ai-spot";
const SIZE = 52;
const DRAG_FROM = 8;
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), Math.max(min, max));

function savedSpot(): Spot {
  try {
    const spot = JSON.parse(localStorage.getItem(KEY) ?? "null") as Spot | null;
    if (spot && (spot.side === "left" || spot.side === "right") && spot.y >= 0 && spot.y <= 1) return { side: spot.side, y: spot.y };
  } catch {
    /* bộ nhớ bị chặn hoặc dữ liệu hỏng: về chỗ mặc định */
  }
  return { side: "right", y: 1 };
}

/** Nút AI nổi trên mọi màn: chạm để mở Trợ lý AI, kéo để dời; thả tay thì dính vào mép gần nhất và nhớ chỗ. */
export function AiBubble() {
  const path = usePath();
  const [spot, setSpot] = useState(savedSpot);
  const rail = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  if (path === "/tro-ly") return null;

  function grab(e: PointerEvent) {
    const el = bubble.current;
    const bounds = rail.current?.getBoundingClientRect();
    if (!el || !bounds || !e.isPrimary || e.button !== 0) return;
    dragged.current = false;
    const start = el.getBoundingClientRect();
    const { clientX, clientY, pointerId } = e;
    const listening = new AbortController();
    const { signal } = listening;

    const move = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      const dx = m.clientX - clientX;
      const dy = m.clientY - clientY;
      if (!dragged.current && Math.hypot(dx, dy) < DRAG_FROM) return;
      dragged.current = true;
      const x = clamp(start.left + dx, bounds.left, bounds.right - SIZE) - start.left;
      const y = clamp(start.top + dy, bounds.top, bounds.bottom - SIZE) - start.top;
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };
    const drop = (u: globalThis.PointerEvent) => {
      if (u.pointerId !== pointerId) return;
      listening.abort();
      if (!dragged.current) return;
      const from = el.getBoundingClientRect();
      const next: Spot = {
        side: from.left + SIZE / 2 < bounds.left + bounds.width / 2 ? "left" : "right",
        y: clamp((from.top - bounds.top) / Math.max(1, bounds.height - SIZE), 0, 1),
      };
      el.style.transform = "";
      flushSync(() => setSpot(next));
      const to = el.getBoundingClientRect();
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        el.animate([{ transform: `translate3d(${from.left - to.left}px, ${from.top - to.top}px, 0)` }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
      }
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* không nhớ được chỗ thì lần sau về mặc định */
      }
    };
    window.addEventListener("pointermove", move, { signal });
    window.addEventListener("pointerup", drop, { signal });
    window.addEventListener("pointercancel", drop, { signal });
  }

  return (
    <div ref={rail} className="ai-rail pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+12px)] bottom-[calc(env(safe-area-inset-bottom)+80px)] z-20">
      <div
        ref={bubble}
        onPointerDown={grab}
        // Vừa kéo xong thì lần nhấc tay đó không tính là chạm.
        onClickCapture={(e) => {
          if (!dragged.current) return;
          dragged.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        className="pointer-events-auto absolute size-13 touch-none select-none"
        style={{ [spot.side]: 0, top: `calc(${spot.y} * (100% - ${SIZE}px))` }}
      >
        <GlassButton
          material="tinted"
          pull={false}
          size="xl"
          aria-label="Mở Trợ lý AI"
          title="Mở Trợ lý AI"
          className="!size-13 touch-none bg-(--hero) !px-0 text-(--hero-ink)"
          onClick={() => {
            haptic();
            navigate("/tro-ly");
          }}
        >
          <span aria-hidden className="ai-mark">
            <svg className="ai-ring !size-full" viewBox="0 0 52 52">
              <circle cx="26" cy="26" r="21.5" pathLength="120" />
            </svg>
            <span className="ai-word">AI</span>
            <Star className="ai-star !size-2.5 top-2.5 right-2.5" />
            <Star className="ai-star !size-1.5 bottom-2.5 left-2.5 [animation-delay:-1.4s]" />
          </span>
        </GlassButton>
      </div>
    </div>
  );
}

const Star = ({ className }: { className: string }) => (
  <svg className={className} viewBox="0 0 24 24">
    <path d="M12 0c1 7.2 4.8 11 12 12-7.2 1-11 4.8-12 12-1-7.2-4.8-11-12-12 7.2-1 11-4.8 12-12Z" />
  </svg>
);
