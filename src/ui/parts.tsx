import { ArrowLeft, CircleAlert, WifiOff, type LucideIcon } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";
import { GlassButton, type GlassButtonProps } from "@/components/liquid-glass";
import { formatMoney } from "@/domain/money";
import { useMasked } from "./data";
import { useOnline } from "./online";
import { goBack, type Path } from "./router";

/* ---------------------------------- Tiền ---------------------------------- */

type Tone = "income" | "expense" | "transfer" | "auto" | "none";
const toneClass = { income: "text-income", expense: "text-expense", transfer: "text-transfer", none: "" };

/** Mọi số tiền trên màn hình đi qua đây, nên chế độ che áp dụng ở khắp nơi. */
export function Money({ value, sign = false, tone = "none", className = "" }: { value: number; sign?: boolean; tone?: Tone; className?: string }) {
  const masked = useMasked();
  const resolved = tone === "auto" ? (value < 0 ? "expense" : value > 0 ? "income" : "none") : tone;
  if (masked) {
    return (
      <span className={`num ${className}`}>
        <span aria-hidden>••••••</span>
        <span className="sr-only">Số tiền đang ẩn</span>
      </span>
    );
  }
  return (
    <span className={`num ${toneClass[resolved]} ${className}`}>
      {sign && value > 0 ? "+" : ""}
      {formatMoney(value)}
    </span>
  );
}

/* ------------------------------- Bố cục màn ------------------------------- */

export function Screen({ title, back, actions, children }: { title: string; back?: Path; actions?: ReactNode; children: ReactNode }) {
  const online = useOnline();
  return (
    <main className="screen-in mx-auto flex w-full max-w-[1040px] flex-col gap-5 px-5 pt-[calc(env(safe-area-inset-top)+14px)] pb-[calc(env(safe-area-inset-bottom)+120px)]">
      <header className="flex min-h-12 items-center gap-3">
        {back && <IconButton icon={ArrowLeft} label="Quay lại" onClick={() => goBack(back)} />}
        <h1 className="min-w-0 flex-1 truncate text-[26px] leading-tight font-bold tracking-tight">{title}</h1>
        {!online && (
          <span role="status" className="flex shrink-0 items-center gap-1.5 rounded-full bg-warn-soft px-3 py-1.5 text-[13px] font-medium text-warn">
            <WifiOff aria-hidden className="size-4" />
            Ngoại tuyến
          </span>
        )}
        {actions}
      </header>
      {children}
    </main>
  );
}

export function Section({ title, aside, children, className = "" }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col gap-2.5 ${className}`}>
      {title && (
        <div className="flex min-h-7 items-center justify-between gap-3 px-1">
          <h2 className="text-[17px] font-semibold">{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span aria-hidden className="tile !size-14 !rounded-[20px] [&>svg]:!size-7">
        <Icon />
      </span>
      <p className="text-[17px] font-semibold">{title}</p>
      {children && <p className="max-w-[34ch] text-muted">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", icon: Icon = CircleAlert, children, action }: { tone?: "info" | "warn" | "danger"; icon?: LucideIcon; children: ReactNode; action?: ReactNode }) {
  const look = { info: "bg-accent-soft text-on-accent-soft", warn: "bg-warn-soft text-warn", danger: "bg-danger-soft text-danger" }[tone];
  return (
    <div className={`flex items-start gap-3 rounded-[18px] px-4 py-3 text-[14px] ${look}`} role={tone === "danger" ? "alert" : undefined}>
      <Icon aria-hidden className="mt-0.5 size-[18px] shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

/* ---------------------------------- Nút ---------------------------------- */

/** Nút chính, nút phụ, nút nguy hiểm: cùng kính nhuộm màu của kit, không kéo giãn khi cuộn. */
export function Button({ kind = "primary", size = "lg", className = "", ...rest }: { kind?: "primary" | "soft" | "danger" } & GlassButtonProps) {
  const look = { primary: "bg-accent text-on-accent", soft: "bg-raised text-ink", danger: "bg-danger-soft text-danger" }[kind];
  return <GlassButton material="tinted" pull={false} size={size} iconPosition="start" className={`${look} ${className}`} {...rest} />;
}
export function IconButton({ icon: Icon, label, className = "", ...rest }: { icon: LucideIcon; label: string } & Omit<GlassButtonProps, "icon" | "children">) {
  return (
    <GlassButton material="tinted" pull={false} size="lg" aria-label={label} title={label} className={`w-12 bg-surface !px-0 text-ink ${className}`} {...rest}>
      <Icon />
    </GlassButton>
  );
}
export function TextButton({ className = "", ...rest }: ComponentProps<"button">) {
  return <button type="button" className={`press -my-1.5 min-h-11 rounded-full px-2 text-[14px] font-semibold text-accent disabled:opacity-40 ${className}`} {...rest} />;
}

/* -------------------------------- Ô nhập -------------------------------- */

export function Field({ label, error, hint, optional, children }: { label: string; error?: string; hint?: ReactNode; optional?: boolean; children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId();
  const note = error || hint ? `${id}-note` : undefined;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-medium">
        {label}
        {optional && <span className="font-normal text-muted"> (không bắt buộc)</span>}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": note })}
      {note && (
        <p id={note} className={`text-[13px] ${error ? "text-danger" : "text-muted"}`} role={error ? "alert" : undefined}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

type InputProps = Omit<ComponentProps<"input">, "onChange"> & { label: string; error?: string; hint?: ReactNode; optional?: boolean; onChange: (value: string) => void };
export function TextField({ label, error, hint, optional, onChange, className = "", ...rest }: InputProps) {
  return (
    <Field label={label} error={error} hint={hint} optional={optional}>
      {(a11y) => <input {...a11y} className={`control ${className}`} autoComplete="off" onChange={(e) => onChange(e.target.value)} {...rest} />}
    </Field>
  );
}
type SelectProps = Omit<ComponentProps<"select">, "onChange"> & { label: string; error?: string; hint?: ReactNode; optional?: boolean; onChange: (value: string) => void };
export function SelectField({ label, error, hint, optional, onChange, children, ...rest }: SelectProps) {
  return (
    <Field label={label} error={error} hint={hint} optional={optional}>
      {(a11y) => (
        <select {...a11y} className="control" onChange={(e) => onChange(e.target.value)} {...rest}>
          {children}
        </select>
      )}
    </Field>
  );
}

type Choice = { value: string; label: ReactNode; icon?: ReactNode; detail?: ReactNode };
/** Nhóm lựa chọn dạng thẻ bấm. Dùng radio thật nên bàn phím và trình đọc màn hình chạy sẵn. */
export function Choices({ legend, hideLegend, options, value, onChange, error, wrap = false, clearable = false, trailing }: { legend: string; hideLegend?: boolean; options: Choice[]; value: string; onChange: (value: string) => void; error?: string; wrap?: boolean; clearable?: boolean; trailing?: ReactNode }) {
  const name = useId();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className={hideLegend ? "sr-only" : "mb-2 text-[14px] font-medium"}>{legend}</legend>
      <div className={wrap ? "flex flex-wrap gap-2" : "snap-row"}>
        {options.map((o) => (
          <label
            key={o.value}
            className="press relative flex min-h-11 shrink-0 items-center gap-2 rounded-[14px] border border-line bg-surface px-3.5 py-2 text-[14px] font-medium has-checked:border-accent has-checked:bg-accent-soft has-checked:text-on-accent-soft has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              onClick={() => clearable && o.value === value && onChange("")}
            />
            {o.icon}
            <span className="flex flex-col leading-snug">
              {o.label}
              {o.detail && <span className="text-[12.5px] font-normal opacity-85">{o.detail}</span>}
            </span>
          </label>
        ))}
        {trailing}
      </div>
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
