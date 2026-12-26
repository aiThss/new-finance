import { ArrowDownRight, ArrowUpRight, BellRing, ChevronRight, ClipboardCheck, CreditCard, Eye, EyeOff, NotebookPen, WalletMinimal } from "lucide-react";
import { useMemo } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { cashFlow, totalBalance } from "@/domain/balance";
import { isCloseOf } from "@/domain/daily-close";
import { addMonths, formatDay, formatMonth, monthOf } from "@/domain/dates";
import { debtsAttention, shortCycle } from "@/domain/debts";
import { isDue } from "@/domain/recurring";
import { togglePrivacy, useData } from "@/ui/data";
import { notifyError } from "@/ui/notify";
import { Button, EmptyState, Money, Screen, Section, TextButton } from "@/ui/parts";
import { navigate } from "@/ui/router";
import { UpdateBanner } from "@/update/UpdateCard";
import { openAccountForm } from "./Accounts";
import { openDailyClose } from "./DailyClose";
import { openTransactionForm } from "./TransactionForm";
import { RowGroup, TransactionRow } from "./TransactionRow";

/** Đường chỉ khâu: ngang miệng túi rồi chạy quanh thân. Nửa trên và nửa dưới vẽ riêng vì hai góc bo khác nhau. */
const Stitches = () => (
  <svg aria-hidden className="stitch">
    <svg height="50%">
      <rect x="9" y="9" rx="8" height="300%" style={{ width: "calc(100% - 18px)" }} />
    </svg>
    <svg y="50%" height="50%">
      <rect x="9" y="-100%" rx="32" style={{ width: "calc(100% - 18px)", height: "calc(200% - 9px)" }} />
    </svg>
    {/* Cạnh đáy của một khung cao, chỉ hé ra 4px: rect nhận calc() còn line thì không. */}
    <svg y="44" height="4">
      <rect x="9" y="-100" height="102" style={{ width: "calc(100% - 18px)" }} />
    </svg>
  </svg>
);

export function Home() {
  const { ready, today, settings, masked, activeAccounts, transactions, recurring, debts, balances } = useData();
  const month = today.slice(0, 7);
  const flow = useMemo(() => {
    const previous = addMonths(month, -1);
    return {
      current: cashFlow(transactions.filter((t) => monthOf(t.occurredAt) === month)),
      previous: cashFlow(transactions.filter((t) => monthOf(t.occurredAt) === previous)),
    };
  }, [transactions, month]);
  const closed = useMemo(() => transactions.some((t) => isCloseOf(t, today)), [transactions, today]);
  const due = recurring.filter((r) => isDue(r, today));
  const debtInfo = useMemo(() => debtsAttention(debts, transactions, today), [debts, transactions, today]);
  const debtBanner = useMemo(() => {
    if (!debtInfo.urgent.length) return null;
    const isDanger = debtInfo.overdue.length > 0;
    if (debtInfo.urgent.length > 1) {
      return {
        danger: isDanger,
        text: isDanger
          ? `${debtInfo.overdue.length} khoản nợ quá hạn, ${debtInfo.urgent.length} khoản cần xử lý`
          : `${debtInfo.urgent.length} khoản nợ cần chốt số hoặc sắp đến hạn`,
      };
    }
    const item = debtInfo.urgent[0];
    if (item.state === "overdue") return { danger: true, text: `${item.debt.name} đã quá hạn thanh toán` };
    if (item.state === "needs_statement" && item.billing) {
      return {
        danger: false,
        text: `${item.debt.name} đã chốt ngày ${item.debt.statementDay} — cập nhật số kỳ ${shortCycle(item.billing.focusCycle.cycle)}`,
      };
    }
    const dueDate = item.billing ? item.billing.focusCycle.dueDate : item.loan?.dueDate;
    return {
      danger: false,
      text: `${item.debt.name} sắp đến hạn${dueDate ? ` (${formatDay(dueDate)})` : ""}`,
    };
  }, [debtInfo]);
  // Sổ còn trống: ẩn bảng tháng để nút tạo ví hiện ngay, không phải cuộn.
  const fresh = ready && !activeAccounts.length && !transactions.length;
  const change = flow.current.expense - flow.previous.expense;

  return (
    <Screen
      title="Túi Nhỏ"
      actions={
        <GlassButton
          material="tinted"
          pull={false}
          size="lg"
          className="w-12 bg-surface !px-0 text-ink"
          aria-label={masked ? "Hiện số tiền" : "Ẩn số tiền"}
          aria-pressed={masked}
          disabled={!ready}
          onClick={() => togglePrivacy(settings).catch(notifyError)}
        >
          {masked ? <EyeOff /> : <Eye />}
        </GlassButton>
      }
    >
      <div className="grid gap-5 min-[900px]:grid-cols-[1.1fr_1fr] min-[900px]:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <section aria-label="Tổng số dư" className="hero relative isolate flex flex-col gap-5 px-6 pt-4 pb-7 shadow-lift">
            <Stitches />
            <p className="text-[14px] font-medium text-(--hero-dim)">Tổng số dư</p>
            <div className="mt-2">
              <p className="text-[clamp(28px,9.4vw,40px)] leading-tight font-bold tracking-tight">
                <Money value={totalBalance(activeAccounts, balances)} />
              </p>
              <p className="num mt-1 !whitespace-normal text-[14px] text-(--hero-dim)">
                {activeAccounts.length} tài khoản đang dùng, {transactions.length.toLocaleString("vi-VN")} giao dịch
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {activeAccounts.length > 0 && (
                <GlassButton pull={false} size="lg" tint={0.2} className="!px-4.5 !text-white" icon={<ClipboardCheck />} iconPosition="start" onClick={openDailyClose}>
                  {closed ? "Đã chốt sổ" : "Chốt sổ"}
                </GlassButton>
              )}
              <GlassButton pull={false} size="lg" tint={0.2} className="!px-4.5 !text-white" icon={<WalletMinimal />} iconPosition="start" onClick={() => navigate("/tai-khoan")}>
                Các ví
              </GlassButton>
            </div>
          </section>

          <UpdateBanner />

          {due.length > 0 && (
            <button type="button" onClick={() => navigate("/dinh-ky")} className="press flex items-center gap-3 rounded-[20px] bg-warn-soft px-4 py-3.5 text-left text-warn">
              <BellRing aria-hidden className="size-5 shrink-0" />
              <span className="flex-1 font-medium">
                {due.length === 1 ? `${due[0].transactionTemplate.title} đã đến hạn` : `${due.length} khoản định kỳ đã đến hạn`}
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0" />
            </button>
          )}

          {debtBanner && (
            <button
              type="button"
              onClick={() => navigate("/tra-no")}
              className={`press flex items-center gap-3 rounded-[20px] px-4 py-3.5 text-left ${debtBanner.danger ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn"}`}
            >
              <CreditCard aria-hidden className="size-5 shrink-0" />
              <span className="flex-1 font-medium">{debtBanner.text}</span>
              <ChevronRight aria-hidden className="size-5 shrink-0" />
            </button>
          )}

          {!fresh && (
          <Section title={formatMonth(month)} aside={<TextButton onClick={() => navigate("/bao-cao")}>Xem báo cáo</TextButton>}>
            <div className="panel grid grid-cols-2 gap-x-4 gap-y-4 p-5">
              <div className="min-w-0">
                <p className="text-[14px] text-muted">Thu nhập</p>
                <Money value={flow.current.income} tone="income" className="text-[clamp(16px,4.9vw,20px)] font-semibold" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] text-muted">Chi tiêu</p>
                <Money value={flow.current.expense} tone="expense" className="text-[clamp(16px,4.9vw,20px)] font-semibold" />
              </div>
              <div className="col-span-2 flex items-baseline justify-between gap-3 border-t border-line pt-4">
                <span className="text-muted">Dòng tiền ròng</span>
                <Money value={flow.current.net} sign tone="auto" className="text-[17px] font-bold" />
              </div>
              {flow.previous.expense > 0 && (
                <p className="col-span-2 -mt-1 flex items-center gap-2 text-[14px] text-muted">
                  {change > 0 ? <ArrowUpRight aria-hidden className="size-4 shrink-0 text-expense" /> : <ArrowDownRight aria-hidden className="size-4 shrink-0 text-income" />}
                  {change === 0 ? (
                    "Chi bằng đúng tháng trước."
                  ) : (
                    <span>
                      Chi {change > 0 ? "nhiều hơn" : "ít hơn"} tháng trước <Money value={Math.abs(change)} className="font-semibold text-ink" />
                      {` (${Math.round((Math.abs(change) / flow.previous.expense) * 100)}%)`}
                    </span>
                  )}
                </p>
              )}
            </div>
          </Section>
          )}
        </div>

        {ready && activeAccounts.length === 0 ? (
          <EmptyState icon={WalletMinimal} title="Tạo ví đầu tiên" action={<Button onClick={() => openAccountForm()}>Tạo tài khoản</Button>}>
            Thêm tiền mặt, ngân hàng hoặc ví điện tử cùng số dư hiện có để bắt đầu ghi.
          </EmptyState>
        ) : (
          <Section title="Gần đây" aside={transactions.length > 5 && <TextButton onClick={() => navigate("/giao-dich")}>Xem tất cả</TextButton>}>
            {transactions.length > 0 ? (
              <RowGroup>
                {transactions.slice(0, 5).map((t) => (
                  <TransactionRow key={t.id} t={t} />
                ))}
              </RowGroup>
            ) : (
              ready && (
                <EmptyState icon={NotebookPen} title="Ghi khoản đầu tiên" action={<Button onClick={() => openTransactionForm()}>Ghi giao dịch</Button>}>
                  Một ly cà phê sáng nay cũng được. Gõ 25k là đủ.
                </EmptyState>
              )
            )}
          </Section>
        )}
      </div>
    </Screen>
  );
}
