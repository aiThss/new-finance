import { Switch } from "@/components/liquid-glass/controls/Switch";

/** Công tắc kính của kit, nhãn bên trái và công tắc ở mép phải. */
export function Toggle({ label, description, checked, onChange, disabled }: { label: string; description?: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 [&>div]:w-full [&>div]:justify-between">
      <Switch label={label} description={description} labelSide="left" size="md" color="#0b8f6f" checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}
