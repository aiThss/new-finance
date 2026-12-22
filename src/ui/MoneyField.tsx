import { Delete, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { editMoneyText, formatMoney, groupDigits, parseMoney, suggestAmounts, tryParseMoney, type MoneyText } from "@/domain/money";
import { haptic, messageOf } from "@/lib/platform";
import { useMasked } from "./data";
import { useSheet } from "./overlays";

export const emptyMoney: MoneyText = { text: "", manual: false };
export const moneyText = (value: number): MoneyText => ({ text: groupDigits(value), manual: false });

const touch = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;

type Props = {
  label: string;
  value: MoneyText;
  onChange: (next: MoneyText) => void;
  error?: string;
  hint?: ReactNode;
  hero?: boolean;
  signed?: boolean;
  suggest?: boolean;
  autoFocus?: boolean;
};

/**
 * Ô nhập tiền: tự thêm dấu chấm, hiểu 45k và 1,2m, gợi ý nhanh, xóa nhanh.
 * Trên màn chạm dùng bàn phím số riêng nên bàn phím hệ thống không che form.
 * Ở chế độ che, giá trị chỉ hiện trong lúc đang nhập.
 */
export function MoneyField({ label, value, onChange, error, hint, hero = false, signed = false, suggest = false, autoFocus = false }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const [focused, setFocused] = useState(false);
  const masked = useMasked() && !focused;
  const { keypadSlot } = useSheet();
  const parsed = tryParseMoney(value.text);

  useLayoutEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // Giữ con trỏ theo số ký tự bên phải nó, vì dấu chấm được thêm bớt ở bên trái.
  useLayoutEffect(() => {
    if (caret.current === null || !input.current) return;
    const at = Math.max(0, value.text.length - caret.current);
    input.current.setSelectionRange(at, at);
    caret.current = null;
  }, [value]);

  const edit = (raw: string, position: number) => {
    const next = editMoneyText(value, signed ? raw : raw.replaceAll("-", ""));
    caret.current = raw.length - position;
    onChange(next);
  };
  const type = (key: string) => {
    const el = input.current!;
    haptic();
    const [from, to] = [el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length];
    if (key === "back") {
      if (from !== to) return edit(value.text.slice(0, from) + value.text.slice(to), from);
      if (!from) return;
      // Xóa ngay sau dấu chấm tự thêm thì xóa luôn chữ số đứng trước nó.
      const step = !value.manual && value.text[from - 1] === "." ? 2 : 1;
      return edit(value.text.slice(0, from - step) + value.text.slice(from), from - step);
    }
    edit(value.text.slice(0, from) + key + value.text.slice(to), from + key.length);
  };

  let note: ReactNode = hint;
  if (focused && value.text && /[a-z,]/i.test(value.text)) {
    try {
      note = `= ${formatMoney(parseMoney(value.text))}`;
    } catch (e) {
      note = messageOf(e);
    }
  }
  const suggestions = suggest && !masked ? suggestAmounts(parsed) : [];

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <label htmlFor={id} className={hero ? "text-center text-[14px] text-muted" : "text-[14px] font-medium"}>
        {label}
      </label>
      <div className="relative">
        <input
          ref={input}
          id={id}
          className={hero ? "w-full bg-transparent px-14 py-1 text-center text-[38px] leading-tight font-bold tracking-tight outline-none placeholder:text-edge" : "control num pr-24 text-right font-semibold"}
          value={masked && value.text ? "••••••" : value.text}
          placeholder="0"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          inputMode={touch && keypadSlot ? "none" : "text"}
          enterKeyHint="done"
          aria-invalid={error ? true : undefined}
          aria-describedby={error || note ? `${id}-note` : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            // Rời ô: "2,5m" hiện hẳn thành 2.500.000.
            if (parsed !== null && value.text !== groupDigits(parsed)) onChange(moneyText(parsed));
          }}
          onChange={(e) => edit(e.target.value, e.target.selectionStart ?? e.target.value.length)}
        />
        {!hero && <span aria-hidden className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-muted">₫</span>}
        <div className={`absolute top-1/2 flex -translate-y-1/2 ${hero ? "right-0" : "right-9"}`}>
          {value.text && (
            <button type="button" aria-label="Xóa số tiền" onPointerDown={(e) => e.preventDefault()} onClick={() => (onChange(emptyMoney), input.current?.focus())} className="press grid size-11 place-items-center rounded-full text-muted">
              <X className="size-4.5" />
            </button>
          )}
        </div>
        {signed && (
          <button
            type="button"
            aria-label="Đổi dấu âm dương"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => onChange({ ...value, text: value.text.startsWith("-") ? value.text.slice(1) : `-${value.text}` })}
            className="press absolute top-1/2 left-1 grid size-11 -translate-y-1/2 place-items-center rounded-full text-[17px] font-semibold text-muted"
          >
            ±
          </button>
        )}
      </div>
      {(error || note) && (
        <p id={`${id}-note`} role={error ? "alert" : undefined} className={`text-[13px] ${hero ? "text-center" : ""} ${error ? "text-danger" : "text-muted"}`}>
          {error ?? note}
        </p>
      )}
      {suggestions.length > 0 && (
        <div className={`flex flex-wrap gap-2 ${hero ? "justify-center" : ""}`} aria-label="Gợi ý số tiền" role="group">
          {suggestions.map((n) => (
            <button key={n} type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => (haptic(), onChange(moneyText(n)))} className="press num min-h-11 rounded-full bg-raised px-4 text-[14px] font-medium">
              {groupDigits(n)}
            </button>
          ))}
        </div>
      )}
      {touch && focused && keypadSlot && createPortal(<Keypad onKey={type} onDone={() => input.current?.blur()} />, keypadSlot)}
    </div>
  );
}

const KEYS: { key: string; label: ReactNode; name?: string; soft?: boolean }[] = [
  ...["7", "8", "9"].map((key) => ({ key, label: key })),
  { key: "back", label: <Delete className="size-6" />, name: "Xóa lùi", soft: true },
  ...["4", "5", "6"].map((key) => ({ key, label: key })),
  { key: "k", label: "k", name: "Nghìn", soft: true },
  ...["1", "2", "3"].map((key) => ({ key, label: key })),
  { key: "m", label: "m", name: "Triệu", soft: true },
  { key: ",", label: ",", name: "Dấu phẩy" },
  { key: "0", label: "0" },
  { key: "000", label: "000" },
];

function Keypad({ onKey, onDone }: { onKey: (key: string) => void; onDone: () => void }) {
  return (
    // preventDefault giữ con trỏ ở ô nhập, nên bấm phím không làm form nhảy.
    <div role="group" aria-label="Bàn phím số" className="keypad grid grid-cols-4 gap-1.5 bg-raised px-3 pt-2.5 pb-[calc(10px+env(safe-area-inset-bottom))]" onPointerDown={(e) => e.preventDefault()}>
      {KEYS.map(({ key, label, name, soft }) => (
        <button key={key} type="button" aria-label={name} onClick={() => onKey(key)} className={`press grid h-[52px] place-items-center rounded-[14px] text-[22px] font-medium ${soft ? "bg-accent-soft text-on-accent-soft" : "bg-surface"}`}>
          {label}
        </button>
      ))}
      <button type="button" onClick={onDone} className="press grid h-[52px] place-items-center rounded-[14px] bg-accent text-[16px] font-semibold text-on-accent">
        Xong
      </button>
    </div>
  );
}
