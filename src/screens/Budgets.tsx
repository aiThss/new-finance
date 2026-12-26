import { CircleCheck, CirclePause, CircleX, Plus, Target, Trash2, TriangleAlert, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { ZodError } from "zod";
import { repo } from "@/db/repo";
import { budgetStateLabels, budgetStatus, visibleBudgets, type BudgetState } from "@/domain/budgets";
import { addMonths, daysLeftInMonth } from "@/domain/dates";
import { parseMoney, type MoneyError } from "@/domain/money";
import { fieldErrors, type Budget } from "@/domain/schema";
import { rankCategories } from "@/domain/transactions";
import { useData } from "@/ui/data";
import { useSwipe } from "@/ui/gestures";
import { CategoryTile } from "@/ui/icons";
import { emptyMoney, MoneyField, moneyText } from "@/ui/MoneyField";
import { MonthStepper } from "@/ui/MonthStepper";
import { notify, notifyError } from "@/ui/notify";
import { confirm, openSheet, SheetBody, SheetFooter, useDirty, useSheet } from "@/ui/overlays";
import { Button, EmptyState, IconButton, Money, Screen, SelectField, TextField, type SelectOption } from "@/ui/parts";
import { Toggle } from "@/ui/Toggle";

const looks: Record<BudgetState, { icon: LucideIcon; text: string; bar: string }> = {
  paused: { icon: CirclePause, text: "text-muted", bar: "bg-edge" },
  over: { icon: CircleX, text: "text-danger", bar: "bg-danger" },
  near: { icon: TriangleAlert, text: "text-warn", bar: "bg-warn" },
  ok: { icon: CircleCheck, text: "text-income", bar: "bg-income" },
};

export function Budgets() {
  const { ready, today, budgets, transactions, categoryById } = useData();
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const swipe = useSwipe(
    () => setMonth((m) => addMonths(m, -1)),
    () => setMonth((m) => addMonths(m, 1)),
  );
  const list = useMemo(() => visibleBudgets(budgets, month).map((b) => ({ b, s: budgetStatus(b, transactions, month) })), [budgets, transactions, month]);
  const openForm = (edit?: Budget) => openSheet(edit ? "Sửa ngân sách" : "Ngân sách mới", <BudgetForm edit={edit} month={month} />, { form: true });

  return (
    <Screen title="Ngân sách" back="/them" actions={<IconButton icon={Plus} label="Thêm ngân sách" onClick={() => openForm()} />}>
      <div className="flex min-h-[60dvh] flex-col gap-5" {...swipe}>
        <MonthStepper month={month} onChange={setMonth} detail={month === current ? `Còn ${daysLeftInMonth(today)} ngày` : undefined} />
        {list.length > 0 ? (
          <div className="grid gap-3 min-[720px]:grid-cols-2">
            {list.map(({ b, s }) => {
              const look = looks[s.state];
              const category = b.categoryId ? categoryById.get(b.categoryId) : undefined;
              const scope = category?.name ?? "Tất cả chi tiêu";
              return (
                <button key={b.id} type="button" onClick={() => openForm(b)} className="panel press flex flex-col gap-3.5 p-4 text-left">
                  <span className="flex items-center gap-3">
                    <CategoryTile category={category} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-semibold">{b.name}</span>
                      {scope !== b.name && <span className="truncate text-[13px] text-muted">{scope}</span>}
                    </span>
                    <span className={`flex shrink-0 items-center gap-1.5 text-[13px] font-medium ${look.text}`}>
                      <look.icon aria-hidden className="size-4" />
                      {budgetStateLabels[s.state]}
                    </span>
                  </span>
                  <span role="progressbar" aria-label={`Đã dùng ngân sách ${b.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(s.percent))} className="block h-2.5 overflow-hidden rounded-full bg-raised">
                    <span className={`block h-full rounded-full transition-[width] duration-500 ease-out ${look.bar}`} style={{ width: `${Math.min(100, s.percent)}%` }} />
                  </span>
                  <span className="flex items-end justify-between gap-3">
                    <span className="flex flex-col">
                      <span className="text-[13px] text-muted">{s.remaining >= 0 ? "Còn lại" : "Vượt"}</span>
                      <Money value={Math.abs(s.remaining)} tone={s.remaining < 0 ? "expense" : "none"} className="text-[18px] font-bold" />
                    </span>
                    <span className="text-right text-[13px] text-muted">
                      <span className="num block font-medium text-ink">{Math.round(s.percent).toLocaleString("vi-VN")}%</span>
                      <Money value={s.spent} /> / <Money value={b.amountMinor} />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          ready && (
            <EmptyState icon={Target} title="Chưa có ngân sách cho tháng này" action={<Button onClick={() => openForm()}>Tạo ngân sách</Button>}>
              Đặt một hạn mức cho ăn uống, đi lại hoặc toàn bộ chi tiêu trong tháng.
            </EmptyState>
          )
        )}
      </div>
    </Screen>
  );
}

function BudgetForm({ edit, month }: { edit?: Budget; month: string }) {
  const { categories, transactions } = useData();
  const { close } = useSheet();
  const [initial] = useState(() => ({
    name: edit?.name ?? "",
    amount: edit ? moneyText(edit.amountMinor) : emptyMoney,
    categoryId: edit?.categoryId ?? "",
    startMonth: edit?.startMonth ?? month,
    enabled: edit?.enabled ?? true,
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors({});
  };
  useDirty(JSON.stringify(form) !== JSON.stringify(initial));
  const options = rankCategories(categories, transactions, "expense");
  const archived = categories.find((c) => c.id === form.categoryId && c.archived);
  const placeholder = categories.find((c) => c.id === form.categoryId)?.name ?? "Tất cả chi tiêu";
  const smallTile = "!size-8 !rounded-[10px] [&>svg]:!size-4";
  const categoryOptions: SelectOption[] = [
    { value: "", label: "Tất cả chi tiêu", description: "Tính trên toàn bộ các khoản chi trong tháng", dividerAfter: true },
    ...(archived ? [{ value: archived.id, label: archived.name, description: "Đã lưu trữ", icon: <CategoryTile category={archived} className={smallTile} /> }] : []),
    ...options.map((c) => ({ value: c.id, label: c.name, icon: <CategoryTile category={c} className={smallTile} /> })),
  ];

  async function save() {
    let amountMinor = 0;
    try {
      amountMinor = parseMoney(form.amount.text);
    } catch (e) {
      return setErrors({ amountMinor: form.amount.text ? (e as MoneyError).message : "Nhập hạn mức." });
    }
    try {
      await repo.saveBudget({ id: edit?.id, name: form.name.trim() || placeholder, amountMinor, categoryId: form.categoryId || undefined, startMonth: form.startMonth, enabled: form.enabled });
      notify(edit ? "Đã lưu ngân sách" : "Đã tạo ngân sách");
      close();
    } catch (error) {
      if (error instanceof ZodError) setErrors(fieldErrors(error));
      else notifyError(error);
    }
  }
  async function remove() {
    if (!(await confirm({ title: "Xóa ngân sách này?", description: "Các giao dịch đã ghi không bị ảnh hưởng.", action: "Xóa" }))) return;
    try {
      await repo.deleteBudget(edit!.id);
      notify("Đã xóa ngân sách", { description: edit!.name });
      close();
    } catch (error) {
      notifyError(error);
    }
  }
  return (
    <>
      <SheetBody>
        <MoneyField hero label="Hạn mức mỗi tháng (₫)" value={form.amount} onChange={(amount) => set({ amount })} error={errors.amountMinor} suggest autoFocus={!edit} />
        <SelectField label="Áp dụng cho" value={form.categoryId} onChange={(categoryId) => set({ categoryId })} options={categoryOptions} error={errors.categoryId} />
        <TextField label="Tên ngân sách" value={form.name} onChange={(name) => set({ name })} placeholder={placeholder} error={errors.name} maxLength={80} />
        <div role="group" aria-label="Tháng bắt đầu" className="flex flex-col gap-2">
          <p className="text-[14px] font-medium">Bắt đầu từ</p>
          <MonthStepper month={form.startMonth} onChange={(startMonth) => set({ startMonth })} />
        </div>
        <Toggle label="Đang bật" description="Tạm dừng thì ngân sách vẫn ở đây nhưng không cảnh báo." checked={form.enabled} onChange={(enabled) => set({ enabled })} />
        {edit && (
          <Button kind="danger" className="w-full" icon={<Trash2 />} onClick={remove}>
            Xóa ngân sách
          </Button>
        )}
      </SheetBody>
      <SheetFooter>
        <Button className="flex-1" onClick={save}>
          {edit ? "Lưu thay đổi" : "Tạo ngân sách"}
        </Button>
      </SheetFooter>
    </>
  );
}
