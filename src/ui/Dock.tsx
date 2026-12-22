import { ChartColumn, House, LayoutGrid, Plus, ReceiptText, ScanLine, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { GlassButton, GlassLens } from "@/components/liquid-glass";
import { haptic } from "@/lib/platform";
import { navigate, usePath, type Path } from "./router";

const TABS: { path: Path; label: string; icon: LucideIcon }[] = [
  { path: "/", label: "Tổng quan", icon: House },
  { path: "/giao-dich", label: "Giao dịch", icon: ReceiptText },
  { path: "/bao-cao", label: "Báo cáo", icon: ChartColumn },
  { path: "/them", label: "Thêm", icon: LayoutGrid },
];

/** Thấu kính nhớ màu chữ của lần đứng yên trước, nên đổi theme thì dựng lại để lần trượt kế tiếp không mang màu cũ. */
function useThemeCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const bump = () => setCount((n) => n + 1);
    window.addEventListener("tui-nho-theme", bump);
    return () => window.removeEventListener("tui-nho-theme", bump);
  }, []);
  return count;
}

/** Thanh điều hướng trong tầm ngón cái: thấu kính kính lỏng trượt giữa các tab, nút quét và nút + luôn ở bên phải. */
export function Dock({ onAdd, onScan }: { onAdd: () => void; onScan: () => void }) {
  const path = usePath();
  const themeCount = useThemeCount();
  const active = TABS.find((t) => t.path === path)?.path ?? "/them";
  return (
    <nav aria-label="Điều hướng chính" className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pt-6 pb-[calc(env(safe-area-inset-bottom)+12px)]">
      <span aria-hidden className="absolute inset-0 bg-linear-to-t from-bg via-bg/85 to-transparent" />
      <div className="pointer-events-auto relative flex w-full max-w-[480px] items-center gap-2 max-[374px]:gap-1.5">
        <div role="tablist" aria-label="Màn hình" data-glass-host className="relative isolate grid h-14 max-[374px]:h-13 min-w-0 flex-1 grid-cols-4 rounded-full border border-line bg-surface p-1 shadow-lift">
          <GlassLens key={themeCount} value={active} />
          {TABS.map(({ path: to, label, icon: Icon }) => {
            const on = to === active;
            return (
              <button
                key={to}
                type="button"
                role="tab"
                aria-selected={on}
                aria-current={on ? "page" : undefined}
                onClick={() => {
                  haptic();
                  navigate(to);
                }}
                className={`relative min-w-0 rounded-full ${on ? "text-on-accent-soft" : "text-muted"}`}
              >
                {on && <span data-glass-highlight className="absolute inset-0 rounded-full bg-accent-soft [[data-glass-moving]_&]:opacity-0" />}
                <span className="relative z-20 flex flex-col items-center gap-0.5">
                  <Icon aria-hidden className="size-[21px]" />
                  <span className="text-[11px] max-[409px]:text-[10.5px] max-[374px]:text-[10px] max-[339px]:hidden leading-tight tracking-tight font-medium whitespace-nowrap">{label}</span>
                </span>
              </button>
            );
          })}
        </div>
        <GlassButton
          material="tinted"
          pull={false}
          size="xl"
          aria-label="Quét hóa đơn"
          title="Quét hóa đơn"
          className="!size-14 max-[374px]:!size-13 shrink-0 bg-surface !px-0 text-accent"
          onClick={() => {
            haptic();
            onScan();
          }}
        >
          <ScanLine className="!size-6" />
        </GlassButton>
        <GlassButton
          material="tinted"
          pull={false}
          size="xl"
          aria-label="Ghi giao dịch"
          title="Ghi giao dịch"
          className="!size-14 max-[374px]:!size-13 shrink-0 bg-thread !px-0 text-on-thread"
          onClick={() => {
            haptic();
            onAdd();
          }}
        >
          <Plus className="!size-7" strokeWidth={2.4} />
        </GlassButton>
      </div>
    </nav>
  );
}
