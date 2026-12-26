import { Calendar, Check, ChevronDown, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { haptic } from "@/lib/platform";
import { pushOverlayDismiss } from "./overlays";
import { Field } from "./parts";

export type SelectOption = {
  value: string;
  label: string;
  description?: ReactNode;
  icon?: ReactNode;
  trailing?: ReactNode;
  disabled?: boolean;
  keywords?: string;
  /** Kẻ đường phân cách nhẹ sau lựa chọn này (vd sau "Tất cả" hoặc "Không chọn"). */
  dividerAfter?: boolean;
};

type SelectFieldProps = {
  label: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  sheetTitle?: string;
};

const CLOSE_MS = 190;

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "D")
    .toLowerCase()
    .trim();

/**
 * Ô chọn tùy chỉnh thay cho `<select>` mặc định của Web / Android WebView:
 * - Mobile: trượt từ dưới lên vừa tầm ngón cái, kéo xuống hoặc chạm nền để đóng.
 * - Desktop: hộp chọn bo tròn ở giữa, điều hướng đủ phím mũi tên, Enter, Escape.
 * - Tự hiện ô tìm kiếm tiếng Việt không dấu khi danh sách dài.
 */
export function SelectField({
  label,
  options,
  value,
  onChange,
  placeholder = "Chọn một mục",
  error,
  hint,
  optional,
  disabled,
  searchable,
  searchPlaceholder = "Tìm nhanh…",
  emptyText = "Không tìm thấy lựa chọn phù hợp.",
  sheetTitle,
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const listId = useId();

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const finishClose = useCallback(() => {
    setOpen(false);
    setClosing(false);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const close = useCallback(() => {
    if (!open || closing) return;
    setClosing(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(finishClose, CLOSE_MS);
  }, [open, closing, finishClose]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const showSearch = searchable ?? options.length >= 8;

  return (
    <Field label={label} error={error} hint={hint} optional={optional}>
      {(a11y) => (
        <>
          <button
            {...a11y}
            ref={triggerRef}
            type="button"
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={open && !closing}
            aria-controls={open ? listId : undefined}
            onClick={() => {
              if (disabled) return;
              window.clearTimeout(timerRef.current);
              setClosing(false);
              setOpen(true);
            }}
            className="control press flex items-center gap-2.5 text-left disabled:cursor-not-allowed disabled:opacity-45"
          >
            {selected?.icon && <span className="shrink-0">{selected.icon}</span>}
            <span className={`min-w-0 flex-1 truncate ${selected ? "text-ink" : "text-muted"}`}>
              {selected ? selected.label : placeholder}
            </span>
            {selected?.trailing && <span className="shrink-0 text-[13px] text-muted">{selected.trailing}</span>}
            <ChevronDown aria-hidden className={`size-5 shrink-0 text-muted transition-transform duration-200 ${open && !closing ? "rotate-180" : ""}`} />
          </button>

          {open && (
            <PickerOverlay
              title={sheetTitle ?? label}
              closing={closing}
              onClose={close}
              listId={listId}
              options={options}
              value={value}
              showSearch={showSearch}
              searchPlaceholder={searchPlaceholder}
              emptyText={emptyText}
              onPick={(next) => {
                haptic();
                onChange(next);
                close();
              }}
            />
          )}
        </>
      )}
    </Field>
  );
}

function PickerOverlay({
  title,
  closing,
  onClose,
  listId,
  options,
  value,
  showSearch,
  searchPlaceholder,
  emptyText,
  onPick,
}: {
  title: string;
  closing: boolean;
  onClose: () => void;
  listId: string;
  options: SelectOption[];
  value: string;
  showSearch: boolean;
  searchPlaceholder: string;
  emptyText: string;
  onPick: (value: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(() => {
    const idx = options.findIndex((o) => o.value === value && !o.disabled);
    return idx >= 0 ? idx : Math.max(0, options.findIndex((o) => !o.disabled));
  });
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const drag = useRef<{ y: number; at: number; dy: number } | null>(null);

  const filtered = useMemo(() => {
    const q = normalize(query);
    if (!q) return options;
    return options.filter((o) => normalize(`${o.label} ${o.keywords ?? ""}`).includes(q));
  }, [options, query]);

  const safeActive = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  useEffect(() => pushOverlayDismiss(onClose), [onClose]);

  useEffect(() => {
    if (showSearch) searchRef.current?.focus({ preventScroll: true });
    else panelRef.current?.focus({ preventScroll: true });
    const selectedIdx = options.findIndex((o) => o.value === value);
    if (selectedIdx >= 0) {
      requestAnimationFrame(() => optionRefs.current[selectedIdx]?.scrollIntoView({ block: "nearest" }));
    }
    // Chỉ chạy một lần khi mở bảng chọn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!filtered.length) return;
      const move = (step: number) => {
        for (let tries = 1; tries <= filtered.length; tries++) {
          const next = (safeActive + step * tries + filtered.length) % filtered.length;
          if (!filtered[next].disabled) {
            setActiveIndex(next);
            optionRefs.current[next]?.scrollIntoView({ block: "nearest" });
            break;
          }
        }
      };
      if (e.key === "ArrowDown") {
        e.preventDefault();
        move(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        move(-1);
      } else if (e.key === "Home") {
        e.preventDefault();
        const first = filtered.findIndex((o) => !o.disabled);
        if (first >= 0) setActiveIndex(first);
      } else if (e.key === "End") {
        e.preventDefault();
        const last = filtered.findLastIndex((o) => !o.disabled);
        if (last >= 0) setActiveIndex(last);
      } else if (e.key === "Enter" && document.activeElement !== searchRef.current) {
        const picked = filtered[safeActive];
        if (picked && !picked.disabled) {
          e.preventDefault();
          onPick(picked.value);
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [filtered, safeActive, onClose, onPick]);

  const movePanel = (dy: number, animated: boolean) => {
    const el = panelRef.current;
    if (!el) return;
    el.style.animation = "none";
    el.style.transition = animated ? "transform 280ms cubic-bezier(0.16, 1, 0.3, 1)" : "none";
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
    drag.current.dy = raw > 0 ? raw : raw / 6;
    movePanel(drag.current.dy, false);
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const speed = d.dy / Math.max(1, e.timeStamp - d.at);
    if (d.dy > 110 || (d.dy > 26 && speed > 0.5)) onClose();
    else movePanel(0, true);
  };

  return createPortal(
    <div className="sheet-root fixed inset-0 z-50 flex items-end justify-center min-[720px]:items-center" data-closing={closing ? "" : undefined} inert={closing}>
      <div className="sheet-scrim absolute inset-0 bg-(--scrim)" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="sheet-panel relative flex max-h-[min(82dvh,600px)] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface shadow-2xl outline-none min-[720px]:w-[460px] min-[720px]:rounded-[28px]"
      >
        <div className="shrink-0 cursor-grab touch-none px-5 pt-2.5 pb-3 select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-edge/60 min-[720px]:invisible" />
          <div className="flex items-center justify-between gap-3">
            <h2 className="truncate text-[18px] font-bold">{title}</h2>
            <button type="button" aria-label="Đóng" onClick={onClose} className="press -mr-1.5 grid size-11 place-items-center rounded-full bg-raised text-muted">
              <X className="size-5" />
            </button>
          </div>
        </div>

        {showSearch && (
          <div className="shrink-0 px-5 pb-3">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-muted" />
              <input
                ref={searchRef}
                type="search"
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filtered[safeActive] && !filtered[safeActive].disabled) {
                    e.preventDefault();
                    onPick(filtered[safeActive].value);
                  }
                }}
                className="control !min-h-11 !rounded-[12px] !py-2 !pl-10 !text-[15px] [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Xóa từ khóa"
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>
        )}

        <div
          id={listId}
          role="listbox"
          aria-label={title}
          className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-3 pb-[calc(14px+env(safe-area-inset-bottom))]"
        >
          {filtered.length > 0 ? (
            filtered.map((o, index) => {
              const selected = o.value === value;
              const active = index === safeActive;
              return (
                <div key={o.value} className="flex flex-col">
                  <button
                    ref={(el) => {
                      optionRefs.current[index] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={o.disabled}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => !o.disabled && onPick(o.value)}
                    className={`press flex min-h-[52px] w-full items-center gap-3 rounded-[16px] px-3.5 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      selected
                        ? "bg-accent-soft text-on-accent-soft"
                        : active
                          ? "bg-raised text-ink"
                          : "text-ink active:bg-raised"
                    }`}
                  >
                    {o.icon && <span className="shrink-0">{o.icon}</span>}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={`truncate text-[15px] ${selected ? "font-semibold" : "font-medium"}`}>{o.label}</span>
                      {o.description && (
                        <span className={`truncate text-[13px] ${selected ? "opacity-85" : "text-muted"}`}>{o.description}</span>
                      )}
                    </span>
                    {o.trailing && (
                      <span className={`shrink-0 text-[13.5px] font-medium ${selected ? "text-on-accent-soft" : "text-muted"}`}>
                        {o.trailing}
                      </span>
                    )}
                    <span
                      aria-hidden
                      className={`grid size-6 shrink-0 place-items-center rounded-full transition-opacity ${
                        selected ? "bg-fill text-on-fill opacity-100" : "opacity-0"
                      }`}
                    >
                      <Check className="size-3.5" strokeWidth={2.75} />
                    </span>
                  </button>
                  {o.dividerAfter && !query && <div className="mx-3 my-1.5 h-px bg-line" />}
                </div>
              );
            })
          ) : (
            <p className="px-4 py-8 text-center text-[14px] text-muted">{emptyText}</p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------ Chọn ngày trong tháng (1–31) ------------------------ */

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/**
 * Bộ chọn ngày trong tháng (1–31) dạng lưới lịch 7 cột.
 * Dùng cho ngày chốt sao kê / ngày hạn trả nợ để chạm 1 phát ăn ngay.
 */
export function DayOfMonthField({
  label,
  value,
  onChange,
  error,
  hint,
  prefix = "Ngày",
  suffix = "hàng tháng",
  sheetTitle,
}: {
  label: string;
  value: number;
  onChange: (day: number) => void;
  error?: string;
  hint?: ReactNode;
  prefix?: string;
  suffix?: string;
  sheetTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | undefined>(undefined);

  const close = useCallback(() => {
    if (!open || closing) return;
    setClosing(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
      triggerRef.current?.focus({ preventScroll: true });
    }, CLOSE_MS);
  }, [open, closing]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  return (
    <Field label={label} error={error} hint={hint}>
      {(a11y) => (
        <>
          <button
            {...a11y}
            ref={triggerRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open && !closing}
            onClick={() => {
              window.clearTimeout(timerRef.current);
              setClosing(false);
              setOpen(true);
            }}
            className="control press flex items-center gap-2.5 text-left"
          >
            <Calendar aria-hidden className="size-4.5 shrink-0 text-accent" />
            <span className="num min-w-0 flex-1 truncate font-medium">
              {prefix} {value}
              {suffix ? ` ${suffix}` : ""}
            </span>
            <ChevronDown aria-hidden className={`size-5 shrink-0 text-muted transition-transform duration-200 ${open && !closing ? "rotate-180" : ""}`} />
          </button>

          {open && (
            <DayGridOverlay
              title={sheetTitle ?? label}
              closing={closing}
              value={value}
              onClose={close}
              onPick={(day) => {
                haptic();
                onChange(day);
                close();
              }}
            />
          )}
        </>
      )}
    </Field>
  );
}

function DayGridOverlay({
  title,
  closing,
  value,
  onClose,
  onPick,
}: {
  title: string;
  closing: boolean;
  value: number;
  onClose: () => void;
  onPick: (day: number) => void;
}) {
  useEffect(() => pushOverlayDismiss(onClose), [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return createPortal(
    <div className="sheet-root fixed inset-0 z-50 flex items-end justify-center min-[720px]:items-center" data-closing={closing ? "" : undefined} inert={closing}>
      <div className="sheet-scrim absolute inset-0 bg-(--scrim)" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="sheet-panel relative flex w-full flex-col overflow-hidden rounded-t-[28px] bg-surface shadow-2xl outline-none min-[720px]:w-[420px] min-[720px]:rounded-[28px]"
      >
        <div className="shrink-0 px-5 pt-2.5 pb-3">
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-edge/60 min-[720px]:invisible" />
          <div className="flex items-center justify-between gap-3">
            <h2 className="truncate text-[18px] font-bold">{title}</h2>
            <button type="button" aria-label="Đóng" onClick={onClose} className="press -mr-1.5 grid size-11 place-items-center rounded-full bg-raised text-muted">
              <X className="size-5" />
            </button>
          </div>
        </div>
        <div className="px-5 pb-[calc(18px+env(safe-area-inset-bottom))]">
          <div role="listbox" aria-label={title} className="grid grid-cols-7 gap-2">
            {DAYS.map((day) => {
              const selected = day === value;
              return (
                <button
                  key={day}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => onPick(day)}
                  className={`press num grid aspect-square min-h-11 place-items-center rounded-[14px] text-[15px] font-semibold transition-colors ${
                    selected ? "bg-fill text-on-fill" : "bg-raised text-ink active:bg-accent-soft"
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[13px] text-muted">Với ngày 29–31, tháng ít ngày hơn sẽ tự lấy ngày cuối tháng.</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
