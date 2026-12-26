import { CalendarClock, Check, Plus, Repeat, Trash2 } from "lucide-react";
import { useState } from "react";
import { ZodError } from "zod";
import { GlassTabs } from "@/components/liquid-glass";
import { repo } from "@/db/repo";
import { formatDay } from "@/domain/dates";
import { parseMoney, type MoneyError } from "@/domain/money";
import { isDue } from "@/domain/recurring";
import { accountTypeLabels, fieldErrors, frequencies, frequencyLabels, type CategoryType, type Frequency, type RecurringRule } from "@/domain/schema";
import { rankCategories } from "@/domain/transactions";
import { haptic } from "@/lib/platform";
import { useData } from "@/ui/data";
import { AccountTile, CategoryTile } from "@/ui/icons";
import { emptyMoney, MoneyField, moneyText } from "@/ui/MoneyField";
import { notify, notifyError } from "@/ui/notify";
import { confirm, openSheet, SheetBody, SheetFooter, useDirty, useSheet } from "@/ui/overlays";
import { Button, Choices, EmptyState, IconButton, Money, Notice, Screen, Section, SelectField, TextField, type SelectOption } from "@/ui/parts";
import { Toggle } from "@/ui/Toggle";
import { RowGroup } from "./TransactionRow";

const openForm = (edit?: RecurringRule) => openSheet(edit ? "Sửa lịch định kỳ" : "Lịch định kỳ mới", <RecurringForm edit={edit} />, { form: true });
const cycle = (r: RecurringRule) => `Mỗi ${r.interval > 1 ? `${r.interval} ` : ""}${frequencyLabels[r.frequency]}`;

export function Recurring() {
  const { ready, recurring, today } = useData();
  const due = recurring.filter((r) => isDue(r, today));
  const later = recurring.filter((r) => !isDue(r, today));
  return (
    <Screen title="Định kỳ" back="/them" actions={<IconButton icon={Plus} label="Thêm lịch" onClick={() => openForm()} />}>
      <Notice>Túi Nhỏ không tự trừ tiền. Mỗi khi đến hạn, bạn bấm xác nhận thì khoản đó mới được ghi.</Notice>
      {due.length > 0 && (
        <Section title="Đến hạn">
          <RowGroup>
            {due.map((r) => (
              <RuleRow key={r.id} rule={r} due />
            ))}
          </RowGroup>
        </Section>
      )}
      {later.length > 0 && (
        <Section title="Sắp tới">
          <RowGroup>
            {later.map((r) => (
              <RuleRow key={r.id} rule={r} />
            ))}
          </RowGroup>
        </Section>
      )}
      {ready && !recurring.length && (
        <EmptyState icon={CalendarClock} title="Chưa có lịch nào" action={<Button onClick={() => openForm()}>Tạo lịch</Button>}>
          Tiền nhà, tiền mạng, lương hàng tháng: đặt một lần, đến hạn chỉ cần xác nhận.
        </EmptyState>
      )}
    </Screen>
  );
}

function RuleRow({ rule, due = false }: { rule: RecurringRule; due?: boolean }) {
  const { today, categoryById, accountById } = useData();
  const [busy, setBusy] = useState(false);
  const { transactionTemplate: t } = rule;
  const account = accountById.get(t.accountId);
  async function record() {
    setBusy(true);
    try {
      const saved = await repo.confirmRecurring(rule.id, rule.nextDate, today);
      haptic("success");
      notify("Đã ghi khoản định kỳ", { description: `${saved.title}, kỳ ${formatDay(rule.nextDate)}` });
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col">
      <button type="button" onClick={() => openForm(rule)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors active:bg-raised">
        <CategoryTile category={t.categoryId ? categoryById.get(t.categoryId) : undefined} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{t.title}</span>
          <span className="truncate text-[13px] text-muted">
            {cycle(rule)} · {account?.name}
            {account?.archived && " (lưu trữ)"}
          </span>
          <span className="num text-[13px] text-muted">{rule.enabled ? `Kỳ tới ${formatDay(rule.nextDate)}` : "Đang tắt"}</span>
        </span>
        <Money value={t.type === "expense" ? -t.amountMinor : t.amountMinor} sign tone={t.type} className="font-semibold" />
      </button>
      {due && (
        <div className="px-4 pb-4">
          <Button className="w-full" size="lg" icon={<Check />} disabled={busy} onClick={record}>
            Xác nhận kỳ {formatDay(rule.nextDate)}
          </Button>
        </div>
      )}
    </div>
  );
}

function RecurringForm({ edit }: { edit?: RecurringRule }) {
  const { activeAccounts, categories, transactions, settings, balances, today } = useData();
  const { close } = useSheet();
  const t = edit?.transactionTemplate;
  const [initial] = useState(() => ({
    type: (t?.type ?? "expense") as CategoryType,
    amount: t ? moneyText(t.amountMinor) : emptyMoney,
    title: t?.title ?? "",
    accountId: activeAccounts.find((a) => a.id === (t?.accountId ?? settings.lastAccountId))?.id ?? (t ? "" : (activeAccounts[0]?.id ?? "")),
    categoryId: t?.categoryId ?? "",
    frequency: (edit?.frequency ?? "monthly") as Frequency,
    interval: String(edit?.interval ?? 1),
    nextDate: edit?.nextDate ?? today,
    enabled: edit?.enabled ?? true,
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors({});
  };
  useDirty(JSON.stringify(form) !== JSON.stringify(initial));
  const options = rankCategories(categories, transactions, form.type);
  const kept = categories.find((c) => c.id === form.categoryId && c.archived);
  const placeholder = categories.find((c) => c.id === form.categoryId)?.name;
  const smallTile = "!size-8 !rounded-[10px] [&>svg]:!size-4";
  const categoryOptions: SelectOption[] = [
    { value: "", label: "Không chọn", dividerAfter: true },
    ...(kept ? [{ value: kept.id, label: kept.name, description: "Đã lưu trữ", icon: <CategoryTile category={kept} className={smallTile} /> }] : []),
    ...options.map((c) => ({ value: c.id, label: c.name, icon: <CategoryTile category={c} className={smallTile} /> })),
  ];
  const accountOptions: SelectOption[] = activeAccounts.map((a) => ({
    value: a.id,
    label: a.name,
    description: accountTypeLabels[a.type],
    icon: <AccountTile type={a.type} className={smallTile} />,
    trailing: <Money value={balances.get(a.id) ?? 0} />,
  }));

  async function save() {
    let amountMinor = 0;
    try {
      amountMinor = parseMoney(form.amount.text);
    } catch (e) {
      return setErrors({ amountMinor: form.amount.text ? (e as MoneyError).message : "Nhập số tiền." });
    }
    if (!form.accountId) return setErrors({ accountId: "Chọn một tài khoản đang dùng." });
    try {
      await repo.saveRecurring({
        id: edit?.id,
        transactionTemplate: { type: form.type, amountMinor, accountId: form.accountId, categoryId: form.categoryId || undefined, title: form.title.trim() || placeholder || "" },
        frequency: form.frequency,
        interval: Number(form.interval),
        nextDate: form.nextDate,
        enabled: form.enabled,
      });
      notify(edit ? "Đã lưu lịch định kỳ" : "Đã tạo lịch định kỳ");
      close();
    } catch (error) {
      if (error instanceof ZodError) setErrors(fieldErrors(error));
      else notifyError(error);
    }
  }
  async function remove() {
    if (!(await confirm({ title: "Xóa lịch định kỳ này?", description: "Những khoản đã ghi trước đó vẫn được giữ.", action: "Xóa" }))) return;
    try {
      await repo.deleteRecurring(edit!.id);
      notify("Đã xóa lịch định kỳ", { description: t!.title });
      close();
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <>
      <SheetBody>
        <GlassTabs
          aria-label="Loại"
          size="lg"
          className="flex w-full bg-raised *:flex-1"
          highlightClassName="bg-surface dark:bg-accent-soft"
          value={form.type}
          onValueChange={(type) => set({ type, categoryId: "" })}
          options={[
            { value: "expense", label: "Chi tiêu" },
            { value: "income", label: "Thu nhập" },
          ]}
        />
        <MoneyField hero label="Số tiền mỗi kỳ (₫)" value={form.amount} onChange={(amount) => set({ amount })} error={errors.amountMinor} suggest autoFocus={!edit} />
        <TextField label="Nội dung" value={form.title} onChange={(title) => set({ title })} error={errors.title} placeholder={placeholder ?? "Ví dụ: Tiền nhà"} maxLength={160} />
        <SelectField label="Danh mục" optional value={form.categoryId} onChange={(categoryId) => set({ categoryId })} options={categoryOptions} error={errors.categoryId} />
        <SelectField label="Tài khoản" value={form.accountId} onChange={(accountId) => set({ accountId })} options={accountOptions} placeholder="Chọn tài khoản" error={errors.accountId} />
        <div className="flex items-end gap-3">
          <div className="w-28 shrink-0">
            <TextField label="Lặp mỗi" type="number" inputMode="numeric" min={1} max={120} value={form.interval} onChange={(interval) => set({ interval })} aria-invalid={errors.interval ? true : undefined} />
          </div>
          <Choices legend="Chu kỳ" hideLegend value={form.frequency} onChange={(f) => set({ frequency: f as Frequency })} options={frequencies.map((value) => ({ value, label: frequencyLabels[value] }))} />
        </div>
        {errors.interval && (
          <p role="alert" className="-mt-3 text-[13px] text-danger">
            {errors.interval}
          </p>
        )}
        <TextField label="Ngày đến hạn kế tiếp" type="date" value={form.nextDate} onChange={(nextDate) => set({ nextDate })} error={errors.nextDate} />
        <Toggle label="Đang bật" description="Tắt thì lịch không nhắc và không ghi được." checked={form.enabled} onChange={(enabled) => set({ enabled })} />
        {edit && (
          <Button kind="danger" className="w-full" icon={<Trash2 />} onClick={remove}>
            Xóa lịch
          </Button>
        )}
      </SheetBody>
      <SheetFooter>
        <Button className="flex-1" icon={edit ? undefined : <Repeat />} onClick={save}>
          {edit ? "Lưu thay đổi" : "Tạo lịch"}
        </Button>
      </SheetFooter>
    </>
  );
}
