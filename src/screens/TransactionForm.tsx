import { ArrowDownUp, ChevronDown, ScanLine, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { ZodError } from "zod";
import { GlassTabs } from "@/components/liquid-glass";
import { repo, type TransactionDraft } from "@/db/repo";
import { composeIso, dayKey, dayOf, isDayKey, localIso, timeOf } from "@/domain/dates";
import { MoneyError, parseMoney } from "@/domain/money";
import { fieldErrors, transactionTypeLabels, type Account, type Transaction, type TransactionType } from "@/domain/schema";
import { rankCategories } from "@/domain/transactions";
import { haptic } from "@/lib/platform";
import { useData } from "@/ui/data";
import { CategoryGlyph } from "@/ui/icons";
import { emptyMoney, MoneyField, moneyText } from "@/ui/MoneyField";
import { notify, notifyError } from "@/ui/notify";
import { openSheet, SheetBody, SheetFooter, useDirty, useSheet } from "@/ui/overlays";
import { Button, Choices, Field, Money, Notice, TextButton, TextField } from "@/ui/parts";
import { openScan } from "./Scan";

/** Giá trị điền sẵn khi tạo mới: từ lối tắt, hoặc từ bản nháp AI. */
export type TransactionPreset = {
  type?: "expense" | "income" | "transfer";
  amountMinor?: number;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  title?: string;
  merchant?: string;
  note?: string;
  occurredAt?: string;
  /** Lời nhắc của AI về độ tin cậy, hiện ở đầu form. */
  advice?: string;
};

/** `onApply`: chỉ sửa một khoản đang chờ, trả về cho màn gọi chứ chưa ghi vào sổ. */
type FormOptions = { edit?: Transaction; preset?: TransactionPreset; onSaved?: () => void; onApply?: (draft: TransactionDraft) => void };

export function openTransactionForm(options: FormOptions = {}) {
  const title = options.edit ? "Sửa giao dịch" : options.onApply ? "Sửa khoản này" : "Ghi giao dịch";
  openSheet(title, <TransactionForm {...options} />, { form: true });
}

/** Xóa mềm kèm nút hoàn tác. */
export async function trashWithUndo(t: Transaction) {
  try {
    await repo.trashTransaction(t.id);
    notify("Đã chuyển vào Thùng rác", { description: t.title, action: { label: "Hoàn tác", run: () => repo.restoreTransaction(t.id).catch(notifyError) } });
  } catch (error) {
    notifyError(error);
    throw error;
  }
}

const nowParts = () => {
  const iso = localIso();
  return { day: dayOf(iso), time: timeOf(iso) };
};

function TransactionForm({ edit, preset, onSaved, onApply }: FormOptions) {
  const { accounts, activeAccounts, categories, transactions, settings, balances, accountById, debtById } = useData();
  const { close } = useSheet();

  const [initial] = useState(() => {
    const source = edit ?? preset;
    const last = activeAccounts.find((a) => a.id === settings.lastAccountId) ?? activeAccounts[0];
    const accountId = edit?.accountId ?? edit?.fromAccountId ?? preset?.accountId ?? last?.id ?? "";
    return {
      type: (source?.type ?? "expense") as TransactionType,
      amount: source?.amountMinor ? moneyText(source.amountMinor) : emptyMoney,
      accountId,
      toAccountId: edit?.toAccountId ?? preset?.toAccountId ?? activeAccounts.find((a) => a.id !== accountId)?.id ?? "",
      categoryId: source?.categoryId ?? "",
      title: source?.title ?? "",
      merchant: source?.merchant ?? "",
      note: source?.note ?? "",
      ...(source?.occurredAt ? { day: dayOf(source.occurredAt), time: timeOf(source.occurredAt) } : nowParts()),
    };
  });
  const [baseline, setBaseline] = useState(initial);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [round, setRound] = useState(0);
  const [advice, setAdvice] = useState(preset?.advice);
  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !(key in patch))));
  };
  // Bản nháp AI chưa nằm trong sổ, nên đóng form cũng phải hỏi lại.
  useDirty(JSON.stringify(form) !== JSON.stringify(baseline) || Boolean(!onApply && preset?.amountMinor && round === 0));

  // Ảnh vừa quét ghi đè các ô AI đọc được, giữ lại phần còn lại đang gõ.
  const scan = () =>
    openScan(({ amountMinor, occurredAt, advice, ...read }) => {
      set({
        ...Object.fromEntries(Object.entries(read).filter(([, v]) => v !== undefined)),
        ...(amountMinor && { amount: moneyText(amountMinor) }),
        ...(occurredAt && { day: dayOf(occurredAt), time: timeOf(occurredAt) }),
      });
      setAdvice(advice);
    });

  const { type } = form;
  const ranked = useMemo(
    () => (type === "expense" || type === "income" ? rankCategories(categories, transactions, type) : []),
    [categories, transactions, type],
  );
  const selected = categories.find((c) => c.id === form.categoryId);
  const shown = useMemo(() => {
    // Danh mục đã lưu trữ vẫn hiện nếu giao dịch cũ đang dùng nó.
    const all = selected && !ranked.includes(selected) ? [selected, ...ranked] : ranked;
    if (expanded || all.length <= 6) return all;
    const top = all.slice(0, 6);
    return selected && !top.includes(selected) ? [...top.slice(0, 5), selected] : top;
  }, [ranked, selected, expanded]);

  const choices = (current: string, exclude?: string) =>
    (accounts.filter((a) => !a.archived || a.id === edit?.accountId || a.id === edit?.fromAccountId || a.id === edit?.toAccountId) as Account[])
      .filter((a) => a.id !== exclude || a.id === current)
      .map((a) => ({ value: a.id, label: a.archived ? `${a.name} (lưu trữ)` : a.name, detail: <Money value={balances.get(a.id) ?? 0} /> }));

  const fallbackTitle = selected?.name ?? transactionTypeLabels[type];

  async function save(again: boolean) {
    const found: Record<string, string> = {};
    let amountMinor = 0;
    try {
      amountMinor = parseMoney(form.amount.text);
      if (type !== "adjustment" && amountMinor <= 0) found.amount = "Số tiền phải lớn hơn 0.";
    } catch (e) {
      found.amount = form.amount.text ? (e as MoneyError).message : "Nhập số tiền.";
    }
    if (!isDayKey(form.day) || !/^\d{2}:\d{2}/.test(form.time)) found.day = "Chọn ngày và giờ hợp lệ.";
    if (type === "transfer") {
      if (!form.toAccountId || form.toAccountId === form.accountId) found.toAccountId = "Chọn hai ví khác nhau.";
    } else if (!form.accountId) found.accountId = "Chọn tài khoản.";
    if (Object.keys(found).length) {
      setErrors(found);
      return;
    }
    const unchangedTime = edit && dayOf(edit.occurredAt) === form.day && timeOf(edit.occurredAt) === form.time;
    const draft: TransactionDraft = {
      id: edit?.id,
      type,
      amountMinor,
      ...(type === "transfer" ? { fromAccountId: form.accountId, toAccountId: form.toAccountId } : { accountId: form.accountId }),
      ...(type === "expense" || type === "income" ? { categoryId: form.categoryId || undefined } : {}),
      title: form.title.trim() || fallbackTitle,
      merchant: form.merchant.trim() || undefined,
      note: form.note.trim() || undefined,
      occurredAt: unchangedTime ? edit.occurredAt : composeIso(form.day, form.time),
    };
    if (onApply) {
      onApply(draft);
      close();
      return;
    }
    setBusy(true);
    try {
      await repo.saveTransaction(draft);
      haptic("success");
      onSaved?.();
      if (!again) {
        notify(edit ? "Đã lưu thay đổi" : "Đã ghi giao dịch", { description: draft.title });
        close();
        return;
      }
      const next = { ...form, amount: emptyMoney, title: "", merchant: "", note: "", ...nowParts() };
      setForm(next);
      setBaseline(next);
      setErrors({});
      setAdvice(undefined);
      setRound((n) => n + 1);
      notify("Đã ghi, nhập khoản tiếp theo", { description: draft.title });
    } catch (error) {
      if (error instanceof ZodError) {
        const { amountMinor: amount, occurredAt: day, ...rest } = fieldErrors(error);
        setErrors({ ...rest, ...(amount && { amount }), ...(day && { day }) });
      } else notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetBody>
        {type === "adjustment" ? (
          <Notice>Khoản điều chỉnh này sinh ra khi chốt sổ. Số âm làm giảm số dư, số dương làm tăng.</Notice>
        ) : (
          <GlassTabs
            aria-label="Loại giao dịch"
            size="lg"
            className="flex w-full bg-raised *:min-w-0 *:flex-1 max-[359px]:*:px-1 max-[359px]:*:text-[13px]"
            highlightClassName="bg-surface dark:bg-accent-soft"
            value={type}
            onValueChange={(next) => set({ type: next, categoryId: next === type ? form.categoryId : "" })}
            options={(["expense", "income", "transfer"] as const).map((value) => ({ value, label: transactionTypeLabels[value] }))}
          />
        )}

        {advice && (
          <Notice icon={Sparkles} tone={advice.includes("xem lại") ? "warn" : "info"}>
            {advice}
          </Notice>
        )}
        {!edit && !advice && !onApply && (type === "expense" || type === "income") && (
          <button type="button" onClick={scan} className="press flex min-h-12 items-center justify-center gap-2.5 rounded-[16px] border border-dashed border-edge px-4 text-[14px] font-semibold text-accent">
            <ScanLine aria-hidden className="size-5" />
            Quét hóa đơn để điền sẵn
          </button>
        )}

        <MoneyField key={round} hero label="Số tiền (₫)" value={form.amount} onChange={(amount) => set({ amount })} error={errors.amount} suggest={type !== "adjustment"} signed={type === "adjustment"} autoFocus={!edit && !preset?.amountMinor} />

        {(type === "expense" || type === "income") && (
          <Choices
            legend="Danh mục"
            wrap
            clearable
            value={form.categoryId}
            onChange={(categoryId) => set({ categoryId })}
            error={errors.categoryId}
            options={shown.map((c) => ({ value: c.id, label: c.name, icon: <CategoryGlyph category={c} /> }))}
            trailing={
              ranked.length > 6 && (
                <TextButton className="my-0!" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                  <span className="flex items-center gap-1">
                    {expanded ? "Thu gọn" : `Tất cả ${ranked.length}`}
                    <ChevronDown className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
                  </span>
                </TextButton>
              )
            }
          />
        )}

        {type === "transfer" ? (
          <div className="flex flex-col gap-3">
            <Choices legend="Từ ví" value={form.accountId} onChange={(accountId) => set({ accountId })} options={choices(form.accountId)} />
            <TextButton className="self-start" onClick={() => set({ accountId: form.toAccountId, toAccountId: form.accountId })}>
              <span className="flex items-center gap-1.5">
                <ArrowDownUp className="size-4" /> Đổi chiều
              </span>
            </TextButton>
            <Choices legend="Đến ví" value={form.toAccountId} onChange={(toAccountId) => set({ toAccountId })} options={choices(form.toAccountId, form.accountId)} error={errors.toAccountId ?? errors.fromAccountId} />
            {activeAccounts.length < 2 && !edit && <Notice tone="warn">Cần ít nhất hai ví đang dùng để chuyển tiền.</Notice>}
          </div>
        ) : (
          <Choices legend="Tài khoản" value={form.accountId} onChange={(accountId) => set({ accountId })} options={choices(form.accountId)} error={errors.accountId} />
        )}

        <TextField label="Nội dung" value={form.title} onChange={(title) => set({ title })} placeholder={fallbackTitle} maxLength={160} error={errors.title} enterKeyHint="done" />

        <Field label="Thời gian" error={errors.day}>
          {(a11y) => (
            <div className="flex flex-wrap gap-2">
              <input {...a11y} type="date" className="control min-w-0 !pr-2 !pl-3 grow basis-34" value={form.day} max="2100-12-31" min="1900-01-01" onChange={(e) => set({ day: e.target.value })} />
              <input type="time" aria-label="Giờ" className="control min-w-0 !pr-2 !pl-3 grow basis-30" value={form.time} onChange={(e) => set({ time: e.target.value })} />
              {form.day !== dayKey() && (
                <TextButton className="my-0!" onClick={() => set(nowParts())}>
                  Bây giờ
                </TextButton>
              )}
            </div>
          )}
        </Field>

        {type !== "transfer" && type !== "adjustment" && (
          <TextField label={type === "income" ? "Người trả" : "Cửa hàng hoặc người nhận"} optional value={form.merchant} onChange={(merchant) => set({ merchant })} maxLength={120} error={errors.merchant} />
        )}
        <Field label="Ghi chú" optional error={errors.note}>
          {(a11y) => <textarea {...a11y} className="control min-h-22 resize-y" rows={2} maxLength={2000} value={form.note} onChange={(e) => set({ note: e.target.value })} />}
        </Field>

        {edit && (
          <Button kind="danger" className="w-full" icon={<Trash2 />} onClick={() => trashWithUndo(edit).then(close, () => {})}>
            Xóa giao dịch
          </Button>
        )}
        {edit?.debtId && debtById.get(edit.debtId) && (
          <Notice>
            Khoản trả nợ cho <strong className="font-semibold">{debtById.get(edit.debtId)!.name}</strong>
            {edit.debtCycle ? ` (kỳ ${Number(edit.debtCycle.slice(5, 7))}/${edit.debtCycle.slice(0, 4)})` : ""}. Sửa hoặc xóa sẽ tự cập nhật lại số nợ còn lại.
          </Notice>
        )}
        {edit?.accountId && accountById.get(edit.accountId)?.archived && <Notice>Ví của giao dịch này đã lưu trữ. Bạn vẫn sửa được giao dịch cũ.</Notice>}
      </SheetBody>
      <SheetFooter>
        {!edit && !onSaved && !onApply && (
          <Button kind="soft" className="flex-1 !px-3" disabled={busy} onClick={() => save(true)}>
            Lưu & thêm nữa
          </Button>
        )}
        <Button className="flex-1 !px-3" disabled={busy} onClick={() => save(false)}>
          {onApply ? "Xong" : edit ? "Lưu thay đổi" : "Lưu giao dịch"}
        </Button>
      </SheetFooter>
    </>
  );
}
