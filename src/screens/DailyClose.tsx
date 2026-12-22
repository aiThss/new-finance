import { ArrowLeftRight, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { repo } from "@/db/repo";
import { closeLines, closeTotals, inferIncome, isCloseOf } from "@/domain/daily-close";
import { formatDay } from "@/domain/dates";
import { tryParseMoney, type MoneyText } from "@/domain/money";
import { haptic } from "@/lib/platform";
import { useData } from "@/ui/data";
import { AccountTile } from "@/ui/icons";
import { MoneyField, moneyText } from "@/ui/MoneyField";
import { notify, notifyError } from "@/ui/notify";
import { openSheet, SheetBody, SheetFooter, useDirty, useSheet } from "@/ui/overlays";
import { Button, Money, Notice } from "@/ui/parts";

export const openDailyClose = () => openSheet("Chốt sổ cuối ngày", <DailyClose />, { form: true });

type Entry = { ending: MoneyText; expense: MoneyText };

function DailyClose() {
  const { accounts, transactions, today } = useData();
  const { close } = useSheet();
  // Ngày được giữ nguyên trong suốt lần mở, kể cả khi đồng hồ qua nửa đêm.
  const [day] = useState(today);
  const lines = useMemo(() => closeLines(accounts, transactions, day), [accounts, transactions, day]);
  const [edits, setEdits] = useState<Record<string, Partial<Entry>>>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  useDirty(Object.keys(edits).length > 0);
  const again = transactions.some((t) => isCloseOf(t, day));

  const rows = lines.map((line) => {
    const { id } = line.account;
    const entry: Entry = { ending: moneyText(line.current), expense: moneyText(line.expense), ...edits[id] };
    const ending = tryParseMoney(entry.ending.text);
    const expense = entry.expense.text ? tryParseMoney(entry.expense.text) : 0;
    const valid = ending !== null && expense !== null && expense >= 0;
    return {
      ...line,
      id,
      entry,
      ending,
      expenseMinor: expense,
      endingError: ending === null && (tried || edits[id]?.ending) ? (entry.ending.text ? "Số dư chưa đúng." : "Nhập số dư cuối ngày.") : undefined,
      expenseError: expense === null || expense < 0 ? "Tổng chi chưa đúng." : undefined,
      inferred: valid ? inferIncome(ending, line.base, expense) : null,
    };
  });
  const complete = rows.every((r) => r.inferred !== null);
  const totals = closeTotals(rows.filter((r) => r.inferred !== null).map((r) => ({ inferred: r.inferred!, expense: r.expenseMinor! })));
  const patch = (id: string, next: Partial<Entry>) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...next } }));

  async function save() {
    setTried(true);
    if (!complete) return;
    setBusy(true);
    try {
      await repo.closeDay(day, rows.map((r) => ({ accountId: r.id, endingBalanceMinor: r.ending!, expenseMinor: r.expenseMinor! })));
      haptic("success");
      notify(again ? "Đã chốt lại sổ" : "Đã chốt sổ", { description: `Ngày ${formatDay(day)}` });
      close();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetBody>
        <p className="text-muted">
          Nhập số dư thực tế của từng ví ngày {formatDay(day)}. Túi Nhỏ tự suy ra phần thu hoặc phần lệch.
          {again && " Lưu lần này sẽ thay lần chốt trước của hôm nay."}
        </p>
        <Notice tone="warn" icon={ArrowLeftRight}>
          Ghi các khoản chuyển tiền giữa ví trước khi chốt, để không bị tính nhầm thành doanh thu.
        </Notice>
        {rows.map((r) => (
          <section key={r.id} aria-label={r.account.name} className="flex flex-col gap-3 rounded-[20px] border border-line p-4">
            <div className="flex items-center gap-3">
              <AccountTile type={r.account.type} />
              <div className="min-w-0 flex-1">
                <h3 className="truncate font-semibold">{r.account.name}</h3>
                <p className="text-[13px] text-muted">
                  Trước khi chốt <Money value={r.base} />
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-3 min-[560px]:flex-row">
              <MoneyField signed label="Số dư cuối ngày" value={r.entry.ending} onChange={(ending) => patch(r.id, { ending })} error={r.endingError} />
              <MoneyField label="Chi chưa ghi" value={r.entry.expense} onChange={(expense) => patch(r.id, { expense })} error={r.expenseError} />
            </div>
            {r.inferred !== null && (
              <p aria-live="polite" className={`flex items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5 text-[14px] font-medium ${r.inferred < 0 ? "bg-danger-soft text-danger" : "bg-accent-soft text-on-accent-soft"}`}>
                <span className="flex items-center gap-2">
                  {r.inferred < 0 && <TriangleAlert aria-hidden className="size-4 shrink-0" />}
                  {r.inferred < 0 ? "Chênh lệch giảm chưa giải thích" : "Doanh thu suy ra"}
                </span>
                <Money value={r.inferred} sign />
              </p>
            )}
          </section>
        ))}
        <dl className="flex flex-col gap-2 rounded-[20px] bg-raised p-4 [&>div]:flex [&>div]:justify-between [&>div]:gap-3">
          <div>
            <dt>Tổng chi</dt>
            <dd className="font-semibold">
              <Money value={totals.expense} />
            </dd>
          </div>
          <div>
            <dt>Tổng thu suy ra</dt>
            <dd className="font-semibold">
              <Money value={totals.income} />
            </dd>
          </div>
          {totals.shortfall < 0 && (
            <div className="text-danger">
              <dt>Tổng chênh lệch giảm</dt>
              <dd className="font-semibold">
                <Money value={totals.shortfall} />
              </dd>
            </div>
          )}
        </dl>
      </SheetBody>
      <SheetFooter>
        <Button className="flex-1" disabled={busy || !rows.length} onClick={save}>
          {again ? "Chốt lại" : "Chốt sổ"}
        </Button>
      </SheetFooter>
    </>
  );
}
