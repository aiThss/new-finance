import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  HandCoins,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  WalletMinimal,
} from "lucide-react";
import { useMemo, useState } from "react";
import { ZodError } from "zod";
import { GlassTabs } from "@/components/liquid-glass";
import { repo } from "@/db/repo";
import { addMonths, composeIso, dayOf, formatDay, formatMonth, isDayKey, localIso, timeOf, type MonthKey } from "@/domain/dates";
import {
  debtPaymentTitle,
  debtsAttention,
  debtSummary,
  defaultStartCycle,
  dueDateFor,
  latestClosedCycle,
  shortCycle,
  statementDateFor,
  type BillingCycleInfo,
  type DebtSummary,
} from "@/domain/debts";
import { formatMoney, parseMoney, type MoneyError } from "@/domain/money";
import { accountTypeLabels, debtKindLabels, fieldErrors, type Debt, type DebtKind } from "@/domain/schema";
import { rankCategories } from "@/domain/transactions";
import { haptic } from "@/lib/platform";
import { useData } from "@/ui/data";
import { AccountTile, CategoryTile } from "@/ui/icons";
import { emptyMoney, MoneyField, moneyText } from "@/ui/MoneyField";
import { notify, notifyError, notifyInfo } from "@/ui/notify";
import { confirm, openSheet, SheetBody, SheetFooter, useDirty, useSheet } from "@/ui/overlays";
import { Button, DayOfMonthField, EmptyState, Field, IconButton, Money, Notice, Screen, Section, SelectField, TextButton, TextField, type SelectOption } from "@/ui/parts";
import { openAccountForm } from "./Accounts";
import { RowGroup, TransactionRow } from "./TransactionRow";

type BillingPreset = { label: string; name: string; statementDay: number; dueDay: number };
const BILLING_PRESETS: BillingPreset[] = [
  { label: "SPayLater (chốt 24 · hạn 10)", name: "SPayLater", statementDay: 24, dueDay: 10 },
  { label: "Ví trả sau MoMo (chốt 1 · hạn 10)", name: "Ví trả sau MoMo", statementDay: 1, dueDay: 10 },
  { label: "Thẻ tín dụng (chốt 25 · hạn 15)", name: "Thẻ tín dụng", statementDay: 25, dueDay: 15 },
];

const smallTile = "!size-8 !rounded-[10px] [&>svg]:!size-4";

export const openDebtForm = (options?: { edit?: Debt; preset?: BillingPreset }) =>
  openSheet(options?.edit ? "Sửa khoản nợ" : "Khoản nợ mới", <DebtForm edit={options?.edit} preset={options?.preset} />, { form: true });

export const openStatementSheet = (debt: Debt, cycle?: MonthKey) =>
  openSheet(`Chốt số ${debt.name}`, <StatementSheet debt={debt} initialCycle={cycle} />, { form: true });

export const openPayDebtSheet = (debt: Debt, cycle?: MonthKey) =>
  openSheet(`Trả nợ ${debt.name}`, <PayDebtSheet debt={debt} initialCycle={cycle} />, { form: true });

const openDebtDetail = (debtId: string) => openSheet("Chi tiết khoản nợ", <DebtDetailSheet debtId={debtId} />);

function statusBadge(summary: DebtSummary): { text: string; tone: "danger" | "warn" | "income" | "neutral" } {
  const { state, billing, loan } = summary;
  if (state === "overdue") {
    const days = Math.abs(billing ? billing.focusCycle.daysUntilDue : (loan?.daysUntilDue ?? 0));
    return { text: days > 0 ? `Quá hạn ${days} ngày` : "Quá hạn", tone: "danger" };
  }
  if (state === "needs_statement" && billing) {
    return { text: `Chờ chốt kỳ ${shortCycle(billing.focusCycle.cycle)}`, tone: "warn" };
  }
  if (state === "due_soon") {
    const days = billing ? billing.focusCycle.daysUntilDue : (loan?.daysUntilDue ?? 0);
    return { text: days === 0 ? "Hạn hôm nay" : `Còn ${days} ngày đến hạn`, tone: "warn" };
  }
  if (state === "paid") return { text: "Đã trả xong", tone: "income" };
  if (state === "waiting_statement" && billing) {
    return {
      text: billing.daysUntilNextStatement === 0 ? "Chốt số hôm nay" : `Chốt sau ${billing.daysUntilNextStatement} ngày`,
      tone: "neutral",
    };
  }
  return { text: "Đang trả", tone: "neutral" };
}

const badgeClass = {
  danger: "bg-danger-soft text-danger",
  warn: "bg-warn-soft text-warn",
  income: "bg-raised text-income",
  neutral: "bg-raised text-muted",
};

export function Debts() {
  const { ready, debts, transactions, today, activeAccounts } = useData();
  const [view, setView] = useState<"active" | "archived">("active");
  const attention = useMemo(() => debtsAttention(debts, transactions, today), [debts, transactions, today]);
  const archivedList = useMemo(() => attention.summaries.filter((s) => s.debt.archived), [attention.summaries]);

  const urgent = attention.urgent;
  const tracking = attention.active.filter((s) => s.state === "open" || s.state === "waiting_statement");
  const settled = attention.active.filter((s) => s.state === "paid");

  const ensureAccount = (action: () => void) => {
    if (activeAccounts.length) return action();
    notifyInfo("Tạo ví trước đã", { description: "Cần ít nhất một ví để ghi giao dịch trả nợ." });
    openAccountForm();
  };

  const summaryBits = [
    attention.overdue.length && `${attention.overdue.length} quá hạn`,
    attention.needsStatement.length && `${attention.needsStatement.length} chờ chốt số`,
    attention.dueSoon.length && `${attention.dueSoon.length} sắp đến hạn`,
  ].filter(Boolean);

  return (
    <Screen title="Trả nợ" back="/them" actions={<IconButton icon={Plus} label="Thêm khoản nợ" onClick={() => openDebtForm()} />}>
      {archivedList.length > 0 && (
        <GlassTabs
          aria-label="Nhóm khoản nợ"
          size="lg"
          className="flex w-full *:flex-1 min-[720px]:w-90"
          value={view}
          onValueChange={setView}
          options={[
            { value: "active", label: "Đang theo dõi" },
            { value: "archived", label: `Đã lưu trữ (${archivedList.length})` },
          ]}
        />
      )}

      {view === "active" ? (
        <>
          {attention.active.length > 0 && (
            <section aria-label="Tổng dư nợ" className="panel flex flex-col gap-2 p-5">
              <p className="text-[14px] text-muted">Tổng còn phải trả</p>
              <p className="text-[clamp(26px,7.5vw,34px)] leading-tight font-bold tracking-tight">
                <Money value={attention.totalRemainingMinor} tone={attention.totalRemainingMinor > 0 ? "expense" : "none"} />
              </p>
              <p className="text-[14px] text-muted">
                {summaryBits.length > 0
                  ? summaryBits.join(" · ")
                  : `${attention.active.length} khoản đang theo dõi, chưa có khoản nào đến hạn.`}
              </p>
            </section>
          )}

          {urgent.length > 0 && (
            <Section title="Cần xử lý">
              <div className="grid gap-3 min-[720px]:grid-cols-2">
                {urgent.map((s) => (
                  <DebtCard key={s.debt.id} summary={s} onPay={(cycle) => ensureAccount(() => openPayDebtSheet(s.debt, cycle))} />
                ))}
              </div>
            </Section>
          )}

          {tracking.length > 0 && (
            <Section title={urgent.length > 0 ? "Đang theo dõi" : "Các khoản nợ"}>
              <div className="grid gap-3 min-[720px]:grid-cols-2">
                {tracking.map((s) => (
                  <DebtCard key={s.debt.id} summary={s} onPay={(cycle) => ensureAccount(() => openPayDebtSheet(s.debt, cycle))} />
                ))}
              </div>
            </Section>
          )}

          {settled.length > 0 && (
            <Section title="Đã trả xong">
              <div className="grid gap-3 min-[720px]:grid-cols-2">
                {settled.map((s) => (
                  <DebtCard key={s.debt.id} summary={s} onPay={(cycle) => ensureAccount(() => openPayDebtSheet(s.debt, cycle))} />
                ))}
              </div>
            </Section>
          )}

          {ready && attention.active.length === 0 && (
            <EmptyState
              icon={CreditCard}
              title="Chưa có khoản nợ nào"
              action={
                <div className="flex flex-wrap justify-center gap-2.5">
                  <Button onClick={() => openDebtForm()}>Thêm khoản nợ</Button>
                  <Button kind="soft" onClick={() => openDebtForm({ preset: BILLING_PRESETS[0] })}>
                    Thêm nhanh SPayLater
                  </Button>
                </div>
              }
            >
              Theo dõi ví trả sau biến động theo kỳ như SPayLater chốt số sau ngày 24, thẻ tín dụng hoặc các khoản vay cá nhân.
            </EmptyState>
          )}
        </>
      ) : archivedList.length > 0 ? (
        <div className="grid gap-3 min-[720px]:grid-cols-2">
          {archivedList.map((s) => (
            <DebtCard key={s.debt.id} summary={s} onPay={(cycle) => ensureAccount(() => openPayDebtSheet(s.debt, cycle))} />
          ))}
        </div>
      ) : (
        ready && (
          <EmptyState icon={Archive} title="Chưa lưu trữ khoản nợ nào">
            Các khoản nợ đã xong có thể cất gọn vào đây, lịch sử giao dịch vẫn giữ nguyên.
          </EmptyState>
        )
      )}
    </Screen>
  );
}

function DebtCard({ summary, onPay }: { summary: DebtSummary; onPay: (cycle?: MonthKey) => void }) {
  const { debt, state, remainingMinor, billing, loan } = summary;
  const badge = statusBadge(summary);
  const Icon = debt.kind === "billing" ? CreditCard : HandCoins;
  const hue = debt.kind === "billing" ? 35 : 210;

  const progress = useMemo(() => {
    if (loan) return loan.percent;
    if (!billing) return null;
    const c = billing.focusCycle;
    if (c.statementAmountMinor === null || c.statementAmountMinor <= 0) return null;
    return Math.min(100, (c.paidMinor / c.statementAmountMinor) * 100);
  }, [billing, loan]);

  const subtitle = useMemo(() => {
    if (billing) {
      const f = billing.focusCycle;
      if (state === "needs_statement") return `Đã qua ngày chốt ${formatDay(f.statementDate)} · Hạn ${formatDay(f.dueDate)}`;
      if (f.remainingMinor > 0) return `Kỳ ${shortCycle(f.cycle)} · Hạn trả ${formatDay(f.dueDate)}`;
      return `Chốt ngày ${debt.statementDay} · Hạn ngày ${debt.dueDay} · Kỳ tới ${formatDay(billing.nextStatementDay)}`;
    }
    const parts = [debt.lender, loan?.dueDate && `Hạn ${formatDay(loan.dueDate)}`].filter(Boolean);
    return parts.length ? parts.join(" · ") : debtKindLabels[debt.kind];
  }, [billing, debt.dueDay, debt.kind, debt.lender, debt.statementDay, loan?.dueDate, state]);

  const pendingCycle = billing?.pendingStatementCycles[0]?.cycle;
  const payCycle = billing?.unpaidCycles[0]?.cycle;

  return (
    <article className="panel flex flex-col gap-3.5 p-4">
      <button type="button" onClick={() => openDebtDetail(debt.id)} className="press flex items-start gap-3 text-left">
        <span aria-hidden className="tile" style={{ "--h": hue } as React.CSSProperties}>
          <Icon />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold">{debt.name}</span>
          </span>
          <span className="truncate text-[13px] text-muted">{subtitle}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${badgeClass[badge.tone]}`}>
          {badge.text}
        </span>
      </button>

      {progress !== null && (
        <div role="progressbar" aria-label={`Tiến độ trả ${debt.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} className="h-2 overflow-hidden rounded-full bg-raised">
          <div
            className={`h-full rounded-full transition-[width] duration-500 ease-out ${state === "paid" ? "bg-income" : state === "overdue" ? "bg-danger" : "bg-fill"}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-[13px] text-muted">
            {state === "needs_statement" && remainingMinor === 0
              ? `Kỳ ${shortCycle(billing!.focusCycle.cycle)}`
              : state === "waiting_statement"
                ? "Kỳ hiện tại"
                : "Còn phải trả"}
          </span>
          {state === "needs_statement" && remainingMinor === 0 ? (
            <span className="text-[17px] font-bold text-warn">Chưa chốt số</span>
          ) : state === "waiting_statement" ? (
            <span className="text-[17px] font-semibold text-income">Không có nợ kỳ này</span>
          ) : (
            <Money value={remainingMinor} tone={remainingMinor > 0 ? "expense" : "income"} className="text-[19px] font-bold" />
          )}
        </div>
        {loan && (
          <div className="text-right text-[13px] text-muted">
            <span className="num block font-medium text-ink">{Math.round(loan.percent)}%</span>
            <Money value={summary.paidTotalMinor} /> / <Money value={loan.principalMinor} />
          </div>
        )}
        {billing && billing.focusCycle.statementAmountMinor !== null && billing.focusCycle.statementAmountMinor > 0 && (
          <div className="text-right text-[13px] text-muted">
            <span className="block">Sao kê kỳ {shortCycle(billing.focusCycle.cycle)}</span>
            <Money value={billing.focusCycle.statementAmountMinor} className="font-medium text-ink" />
          </div>
        )}
      </div>

      {!debt.archived && (
        <div className="flex flex-wrap gap-2">
          {pendingCycle && (
            <Button size="md" className="flex-1 !px-3" icon={<ReceiptText />} onClick={() => openStatementSheet(debt, pendingCycle)}>
              Chốt số kỳ {shortCycle(pendingCycle)}
            </Button>
          )}
          {remainingMinor > 0 && (
            <Button size="md" kind={pendingCycle ? "soft" : "primary"} className="flex-1 !px-3" icon={<CheckCircle2 />} onClick={() => onPay(payCycle)}>
              Trả nợ
            </Button>
          )}
          {debt.kind === "billing" && !pendingCycle && (
            <Button
              size="md"
              kind="soft"
              className="flex-1 !px-3"
              icon={<ReceiptText />}
              onClick={() => openStatementSheet(debt, billing?.focusCycle.cycle)}
            >
              {billing?.focusCycle.statementAmountMinor !== null ? "Sửa số chốt" : "Chốt sớm"}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

/* ----------------------------- Chi tiết khoản nợ ----------------------------- */

function DebtDetailSheet({ debtId }: { debtId: string }) {
  const { debts, transactions, today, accountById, categoryById, activeAccounts } = useData();
  const { close } = useSheet();
  const debt = debts.find((d) => d.id === debtId);
  if (!debt) {
    return (
      <SheetBody>
        <p className="text-muted">Khoản nợ không còn tồn tại.</p>
      </SheetBody>
    );
  }
  const summary = debtSummary(debt, transactions, today);
  const payAccount = debt.payFromAccountId ? accountById.get(debt.payFromAccountId) : undefined;
  const linkedAccount = debt.linkedAccountId ? accountById.get(debt.linkedAccountId) : undefined;
  const category = debt.categoryId ? categoryById.get(debt.categoryId) : undefined;

  const ensureAccount = (action: () => void) => {
    if (activeAccounts.length) return action();
    notifyInfo("Tạo ví trước đã", { description: "Cần ít nhất một ví để ghi giao dịch trả nợ." });
    openAccountForm();
  };

  async function addMorePrincipal() {
    openSheet(`Vay thêm · ${debt!.name}`, <AddPrincipalSheet debt={debt!} />, { form: true });
  }

  return (
    <>
      <SheetBody>
        <div className="flex items-start justify-between gap-3 rounded-[20px] bg-raised p-4">
          <div className="min-w-0">
            <p className="text-[13px] text-muted">{debtKindLabels[debt.kind]}</p>
            <h3 className="truncate text-[19px] font-bold">{debt.name}</h3>
            {debt.lender && <p className="text-[14px] text-muted">Chủ nợ: {debt.lender}</p>}
          </div>
          <div className="text-right">
            <p className="text-[13px] text-muted">Còn phải trả</p>
            <Money value={summary.remainingMinor} tone={summary.remainingMinor > 0 ? "expense" : "income"} className="text-[20px] font-bold" />
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-2.5 text-[14px]">
          {debt.kind === "billing" ? (
            <>
              <div className="rounded-[14px] border border-line px-3.5 py-2.5">
                <dt className="text-[13px] text-muted">Ngày chốt số</dt>
                <dd className="num font-semibold">Ngày {debt.statementDay} hàng tháng</dd>
              </div>
              <div className="rounded-[14px] border border-line px-3.5 py-2.5">
                <dt className="text-[13px] text-muted">Ngày hạn trả</dt>
                <dd className="num font-semibold">
                  Ngày {debt.dueDay} {debt.dueDay! <= debt.statementDay! ? "(tháng sau)" : "(cùng tháng)"}
                </dd>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-[14px] border border-line px-3.5 py-2.5">
                <dt className="text-[13px] text-muted">Tổng nợ gốc</dt>
                <dd className="font-semibold">
                  <Money value={summary.loan?.principalMinor ?? 0} />
                </dd>
              </div>
              <div className="rounded-[14px] border border-line px-3.5 py-2.5">
                <dt className="text-[13px] text-muted">Đã trả</dt>
                <dd className="font-semibold">
                  <Money value={summary.paidTotalMinor} tone="income" />
                </dd>
              </div>
            </>
          )}
          {payAccount && (
            <div className="rounded-[14px] border border-line px-3.5 py-2.5">
              <dt className="text-[13px] text-muted">Ví trả mặc định</dt>
              <dd className="truncate font-semibold">{payAccount.name}</dd>
            </div>
          )}
          {linkedAccount ? (
            <div className="rounded-[14px] border border-line px-3.5 py-2.5">
              <dt className="text-[13px] text-muted">Ví nợ liên kết</dt>
              <dd className="truncate font-semibold">{linkedAccount.name}</dd>
            </div>
          ) : (
            category && (
              <div className="rounded-[14px] border border-line px-3.5 py-2.5">
                <dt className="text-[13px] text-muted">Danh mục</dt>
                <dd className="truncate font-semibold">{category.name}</dd>
              </div>
            )
          )}
        </dl>

        {debt.note && <p className="rounded-[16px] bg-raised px-4 py-3 text-[14px] text-muted">{debt.note}</p>}

        {summary.billing && (
          <Section
            title="Các kỳ sao kê"
            aside={
              <TextButton onClick={() => openStatementSheet(debt, summary.billing!.focusCycle.cycle)}>
                Chốt / sửa số
              </TextButton>
            }
          >
            <RowGroup>
              {summary.billing.cycles.map((c) => (
                <CycleRow key={c.cycle} cycle={c} onEdit={() => openStatementSheet(debt, c.cycle)} />
              ))}
            </RowGroup>
          </Section>
        )}

        <Section title={`Lịch sử trả nợ (${summary.payments.length})`}>
          {summary.payments.length > 0 ? (
            <RowGroup>
              {summary.payments.map((t) => (
                <TransactionRow key={t.id} t={t} />
              ))}
            </RowGroup>
          ) : (
            <p className="px-1 text-[14px] text-muted">Chưa có giao dịch trả nợ nào.</p>
          )}
        </Section>
      </SheetBody>

      <SheetFooter>
        <Button kind="soft" icon={<Pencil />} onClick={() => (close(), openDebtForm({ edit: debt }))}>
          Sửa
        </Button>
        {debt.kind === "loan" && !debt.archived && (
          <Button kind="soft" icon={<Plus />} onClick={addMorePrincipal}>
            Vay thêm
          </Button>
        )}
        {!debt.archived && (
          <Button
            className="flex-1"
            icon={<CheckCircle2 />}
            onClick={() => ensureAccount(() => openPayDebtSheet(debt, summary.billing?.unpaidCycles[0]?.cycle ?? summary.billing?.focusCycle.cycle))}
          >
            Trả nợ
          </Button>
        )}
      </SheetFooter>
    </>
  );
}

function CycleRow({ cycle, onEdit }: { cycle: BillingCycleInfo; onEdit: () => void }) {
  const statusText = {
    needs_statement: "Chờ chốt số",
    waiting_statement: `Chốt ngày ${formatDay(cycle.statementDate)}`,
    overdue: `Quá hạn (${formatDay(cycle.dueDate)})`,
    due_soon: `Hạn ${formatDay(cycle.dueDate)}`,
    open: `Hạn ${formatDay(cycle.dueDate)}`,
    paid: cycle.statementAmountMinor === 0 ? "Không phát sinh" : "Đã trả đủ",
  }[cycle.status];
  const tone =
    cycle.status === "overdue"
      ? "text-danger"
      : cycle.status === "needs_statement" || cycle.status === "due_soon"
        ? "text-warn"
        : cycle.status === "paid"
          ? "text-income"
          : "text-muted";

  return (
    <button type="button" onClick={onEdit} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors active:bg-raised">
      <span className="min-w-0">
        <span className="block font-medium">{formatMonth(cycle.cycle)}</span>
        <span className={`block text-[13px] ${tone}`}>{statusText}</span>
      </span>
      <span className="shrink-0 text-right">
        {cycle.statementAmountMinor === null ? (
          <span className="text-[14px] font-semibold text-accent">Nhập số</span>
        ) : (
          <>
            <Money value={cycle.statementAmountMinor} className="block font-semibold" />
            {cycle.remainingMinor > 0 && cycle.paidMinor > 0 && (
              <span className="block text-[12.5px] text-muted">
                Còn <Money value={cycle.remainingMinor} tone="expense" />
              </span>
            )}
          </>
        )}
      </span>
    </button>
  );
}

/* ---------------------------- Chốt số sao kê kỳ ---------------------------- */

function StatementSheet({ debt, initialCycle }: { debt: Debt; initialCycle?: MonthKey }) {
  const { today, balances, accountById } = useData();
  const { close } = useSheet();
  const statementDay = debt.statementDay ?? 24;
  const dueDay = debt.dueDay ?? 10;
  const latest = latestClosedCycle(statementDay, today);
  const nextMonth = addMonths(latest, 1);

  const cycleOptions: SelectOption[] = useMemo(() => {
    const keys = new Set<MonthKey>([nextMonth, latest, addMonths(latest, -1), addMonths(latest, -2), ...debt.statements.map((s) => s.cycle)]);
    if (initialCycle) keys.add(initialCycle);
    return [...keys]
      .sort((a, b) => b.localeCompare(a))
      .map((c) => {
        const existing = debt.statements.find((s) => s.cycle === c);
        return {
          value: c,
          label: formatMonth(c),
          description: `Chốt ${formatDay(statementDateFor(c, statementDay))} · Hạn ${formatDay(dueDateFor(c, statementDay, dueDay))}`,
          trailing: existing ? <Money value={existing.amountMinor} /> : "Chưa chốt",
        };
      });
  }, [debt.statements, dueDay, initialCycle, latest, nextMonth, statementDay]);

  const [cycle, setCycle] = useState<MonthKey>(initialCycle ?? latest);
  const currentSaved = debt.statements.find((s) => s.cycle === cycle);
  const [amount, setAmount] = useState(() => (currentSaved ? moneyText(currentSaved.amountMinor) : emptyMoney));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const linkedAccount = debt.linkedAccountId ? accountById.get(debt.linkedAccountId) : undefined;
  const linkedOwed = linkedAccount ? Math.max(0, -(balances.get(linkedAccount.id) ?? 0)) : 0;

  const switchCycle = (next: MonthKey) => {
    setCycle(next);
    const saved = debt.statements.find((s) => s.cycle === next);
    setAmount(saved ? moneyText(saved.amountMinor) : emptyMoney);
    setError(undefined);
  };

  async function save(explicitMinor?: number) {
    let amountMinor = explicitMinor ?? 0;
    if (explicitMinor === undefined) {
      try {
        amountMinor = amount.text ? parseMoney(amount.text) : 0;
        if (amountMinor < 0) return setError("Số tiền sao kê không được âm.");
      } catch (e) {
        return setError((e as MoneyError).message);
      }
    }
    setBusy(true);
    try {
      await repo.recordDebtStatement(debt.id, cycle, amountMinor);
      haptic("success");
      notify(amountMinor === 0 ? "Đã chốt 0₫ cho kỳ này" : "Đã cập nhật số sao kê", {
        description: `${debt.name} · ${formatMonth(cycle)}: ${formatMoney(amountMinor)}`,
      });
      close();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetBody>
        <Notice icon={CalendarClock}>
          Chốt ngày {formatDay(statementDateFor(cycle, statementDay))} · Hạn trả {formatDay(dueDateFor(cycle, statementDay, dueDay))}. Số sao kê có thể sửa lại bất cứ lúc nào nếu thay đổi.
        </Notice>
        <SelectField label="Kỳ sao kê" value={cycle} onChange={switchCycle} options={cycleOptions} />
        <MoneyField
          hero
          label="Tổng tiền cần trả kỳ này (₫)"
          value={amount}
          onChange={(next) => (setAmount(next), setError(undefined))}
          error={error}
          suggest
          autoFocus
        />
        {linkedAccount && linkedOwed > 0 && (
          <Button
            kind="soft"
            size="md"
            icon={<WalletMinimal />}
            onClick={() => (setAmount(moneyText(linkedOwed)), setError(undefined))}
          >
            Lấy theo số dư âm của {linkedAccount.name} ({formatMoney(linkedOwed)})
          </Button>
        )}
      </SheetBody>
      <SheetFooter>
        <Button kind="soft" className="flex-1 !px-3" disabled={busy} onClick={() => save(0)}>
          0₫ · Không nợ
        </Button>
        <Button className="flex-1 !px-3" disabled={busy} onClick={() => save()}>
          Lưu số chốt
        </Button>
      </SheetFooter>
    </>
  );
}

/* ------------------------------ Sheet trả nợ ------------------------------ */

function PayDebtSheet({ debt, initialCycle }: { debt: Debt; initialCycle?: MonthKey }) {
  const { activeAccounts, accounts, categories, transactions, settings, balances, today, accountById } = useData();
  const { close } = useSheet();
  const summary = useMemo(() => debtSummary(debt, transactions, today), [debt, transactions, today]);

  const billingCycles = useMemo(() => summary.billing?.cycles ?? [], [summary.billing]);
  const defaultCycle = initialCycle ?? summary.billing?.unpaidCycles[0]?.cycle ?? summary.billing?.focusCycle.cycle;

  const [cycle, setCycle] = useState<MonthKey | undefined>(debt.kind === "billing" ? defaultCycle : undefined);
  const targetRemaining = useMemo(() => {
    if (debt.kind === "loan") return summary.remainingMinor;
    return billingCycles.find((c) => c.cycle === cycle)?.remainingMinor ?? summary.remainingMinor;
  }, [billingCycles, cycle, debt.kind, summary.remainingMinor]);

  const defaultFrom =
    activeAccounts.find((a) => a.id === debt.payFromAccountId && a.id !== debt.linkedAccountId)?.id ??
    activeAccounts.find((a) => a.id === settings.lastAccountId && a.id !== debt.linkedAccountId)?.id ??
    activeAccounts.find((a) => a.id !== debt.linkedAccountId)?.id ??
    activeAccounts[0]?.id ??
    "";

  const linkedAccount = debt.linkedAccountId ? accountById.get(debt.linkedAccountId) : undefined;
  const canTransfer = Boolean(linkedAccount && !linkedAccount.archived && linkedAccount.id !== defaultFrom);
  const [useLinkedTransfer, setUseLinkedTransfer] = useState(canTransfer);

  const nowIso = localIso();
  const [form, setForm] = useState(() => ({
    amount: targetRemaining > 0 ? moneyText(targetRemaining) : emptyMoney,
    fromAccountId: defaultFrom,
    categoryId: debt.categoryId ?? "",
    day: dayOf(nowIso),
    time: timeOf(nowIso),
    note: "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors({});
  };

  const expenseCategories = useMemo(() => rankCategories(categories, transactions, "expense"), [categories, transactions]);
  const accountOptions: SelectOption[] = useMemo(
    () =>
      activeAccounts.map((a) => ({
        value: a.id,
        label: a.name,
        description: accountTypeLabels[a.type],
        icon: <AccountTile type={a.type} className={smallTile} />,
        trailing: <Money value={balances.get(a.id) ?? 0} />,
      })),
    [activeAccounts, balances],
  );
  const categoryOptions: SelectOption[] = useMemo(
    () => [
      { value: "", label: "Không chọn danh mục", dividerAfter: true },
      ...expenseCategories.map((c) => ({
        value: c.id,
        label: c.name,
        icon: <CategoryTile category={c} className={smallTile} />,
      })),
    ],
    [expenseCategories],
  );
  const cycleOptions: SelectOption[] = useMemo(
    () =>
      billingCycles.map((c) => ({
        value: c.cycle,
        label: formatMonth(c.cycle),
        description: `Hạn ${formatDay(c.dueDate)}`,
        trailing:
          c.statementAmountMinor === null ? (
            "Chưa chốt"
          ) : c.remainingMinor > 0 ? (
            <Money value={c.remainingMinor} tone="expense" />
          ) : (
            "Đã trả đủ"
          ),
      })),
    [billingCycles],
  );

  const transferActive = Boolean(linkedAccount && !linkedAccount.archived && useLinkedTransfer && linkedAccount.id !== form.fromAccountId);

  let parsedAmount = 0;
  try {
    if (form.amount.text) parsedAmount = parseMoney(form.amount.text);
  } catch {
    parsedAmount = 0;
  }
  const afterPay = targetRemaining > 0 && parsedAmount > 0 ? Math.max(0, targetRemaining - parsedAmount) : null;

  async function submit() {
    let amountMinor = 0;
    try {
      amountMinor = parseMoney(form.amount.text);
      if (amountMinor <= 0) return setErrors({ amount: "Số tiền phải lớn hơn 0." });
    } catch (e) {
      return setErrors({ amount: form.amount.text ? (e as MoneyError).message : "Nhập số tiền trả." });
    }
    if (!form.fromAccountId) return setErrors({ fromAccountId: "Chọn ví thanh toán." });
    if (!isDayKey(form.day) || !/^\d{2}:\d{2}/.test(form.time)) return setErrors({ day: "Chọn ngày và giờ hợp lệ." });

    setBusy(true);
    try {
      const saved = await repo.payDebt({
        debtId: debt.id,
        amountMinor,
        fromAccountId: form.fromAccountId,
        toAccountId: transferActive ? linkedAccount!.id : undefined,
        categoryId: transferActive ? undefined : form.categoryId || undefined,
        cycle,
        title: debtPaymentTitle(debt, cycle),
        note: form.note,
        occurredAt: composeIso(form.day, form.time),
      });
      haptic("success");
      notify("Đã ghi trả nợ", {
        description: `${saved.title} · ${formatMoney(amountMinor)}`,
        action: { label: "Hoàn tác", run: () => repo.trashTransaction(saved.id).catch(notifyError) },
      });
      close();
    } catch (err) {
      if (err instanceof ZodError) setErrors(fieldErrors(err));
      else notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetBody>
        {debt.kind === "billing" && cycleOptions.length > 0 && (
          <SelectField
            label="Trả cho kỳ"
            value={cycle ?? ""}
            onChange={(next) => {
              setCycle(next);
              const found = billingCycles.find((c) => c.cycle === next);
              if (found && found.remainingMinor > 0) set({ amount: moneyText(found.remainingMinor) });
            }}
            options={cycleOptions}
          />
        )}

        <MoneyField
          hero
          label="Số tiền trả (₫)"
          value={form.amount}
          onChange={(amount) => set({ amount })}
          error={errors.amount}
          hint={
            afterPay !== null
              ? afterPay === 0
                ? "Trả xong sẽ tất toán hết khoản này."
                : `Sau lần này còn nợ ${formatMoney(afterPay)}.`
              : targetRemaining > 0
                ? `Còn phải trả ${formatMoney(targetRemaining)}. Có thể trả một phần.`
                : undefined
          }
          suggest
          autoFocus
        />

        <SelectField
          label="Trả từ ví"
          value={form.fromAccountId}
          onChange={(fromAccountId) => set({ fromAccountId })}
          options={accountOptions}
          error={errors.fromAccountId}
          placeholder="Chọn ví thanh toán"
        />

        {linkedAccount && !linkedAccount.archived && (
          <Notice icon={ArrowLeftRight}>
            <div className="flex flex-col gap-1.5">
              <span>
                {transferActive
                  ? `Ghi chuyển tiền sang ví ${linkedAccount.name} để tránh tính chi tiêu 2 lần.`
                  : "Đang ghi như khoản chi tiêu thông thường."}
              </span>
              {accounts.length >= 2 && linkedAccount.id !== form.fromAccountId && (
                <TextButton className="self-start" onClick={() => setUseLinkedTransfer((v) => !v)}>
                  {transferActive ? "Đổi sang ghi Chi tiêu" : `Đổi sang chuyển vào ${linkedAccount.name}`}
                </TextButton>
              )}
            </div>
          </Notice>
        )}

        {!transferActive && (
          <SelectField
            label="Danh mục chi tiêu"
            optional
            value={form.categoryId}
            onChange={(categoryId) => set({ categoryId })}
            options={categoryOptions}
          />
        )}

        <Field label="Thời gian" error={errors.day}>
          {(a11y) => (
            <div className="flex flex-wrap gap-2">
              <input {...a11y} type="date" className="control min-w-0 !pr-2 !pl-3 grow basis-34" value={form.day} max="2100-12-31" min="1900-01-01" onChange={(e) => set({ day: e.target.value })} />
              <input type="time" aria-label="Giờ" className="control min-w-0 !pr-2 !pl-3 grow basis-30" value={form.time} onChange={(e) => set({ time: e.target.value })} />
            </div>
          )}
        </Field>

        <TextField label="Ghi chú" optional value={form.note} onChange={(note) => set({ note })} placeholder="Ví dụ: Trả đợt 1" maxLength={500} />
      </SheetBody>
      <SheetFooter>
        <Button className="flex-1" icon={<CheckCircle2 />} disabled={busy} onClick={submit}>
          Xác nhận trả nợ
        </Button>
      </SheetFooter>
    </>
  );
}

/* ----------------------------- Vay thêm (loan) ----------------------------- */

function AddPrincipalSheet({ debt }: { debt: Debt }) {
  const { close } = useSheet();
  const [amount, setAmount] = useState(emptyMoney);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    let delta = 0;
    try {
      delta = parseMoney(amount.text);
      if (delta <= 0) return setError("Số tiền phải lớn hơn 0.");
    } catch (e) {
      return setError(amount.text ? (e as MoneyError).message : "Nhập số tiền vay thêm.");
    }
    setBusy(true);
    try {
      await repo.addDebtPrincipal(debt.id, delta);
      haptic("success");
      notify("Đã cộng thêm vào nợ gốc", { description: `${debt.name} +${formatMoney(delta)}` });
      close();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetBody>
        <MoneyField hero label="Số tiền vay thêm (₫)" value={amount} onChange={(v) => (setAmount(v), setError(undefined))} error={error} suggest autoFocus />
      </SheetBody>
      <SheetFooter>
        <Button className="flex-1" disabled={busy} onClick={save}>
          Cộng vào nợ gốc
        </Button>
      </SheetFooter>
    </>
  );
}

/* ---------------------------- Form thêm/sửa nợ ---------------------------- */

function DebtForm({ edit, preset }: { edit?: Debt; preset?: BillingPreset }) {
  const { activeAccounts, categories, transactions, settings, balances, today } = useData();
  const { close } = useSheet();

  const [initial] = useState(() => ({
    kind: (edit?.kind ?? "billing") as DebtKind,
    name: edit?.name ?? preset?.name ?? "",
    statementDay: edit?.statementDay ?? preset?.statementDay ?? 24,
    dueDay: edit?.dueDay ?? preset?.dueDay ?? 10,
    firstStatementAmount: emptyMoney,
    principal: edit?.principalMinor ? moneyText(edit.principalMinor) : emptyMoney,
    dueDate: edit?.dueDate ?? "",
    lender: edit?.lender ?? "",
    payFromAccountId: edit?.payFromAccountId ?? activeAccounts.find((a) => a.id === settings.lastAccountId)?.id ?? activeAccounts[0]?.id ?? "",
    linkedAccountId: edit?.linkedAccountId ?? "",
    categoryId: edit?.categoryId ?? "",
    note: edit?.note ?? "",
  }));

  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors({});
  };
  useDirty(JSON.stringify(form) !== JSON.stringify(initial));

  const expenseCategories = useMemo(() => rankCategories(categories, transactions, "expense"), [categories, transactions]);
  const keptCategory = categories.find((c) => c.id === form.categoryId && c.archived);

  const payAccountOptions: SelectOption[] = useMemo(
    () => [
      { value: "", label: "Chọn khi trả nợ", dividerAfter: true },
      ...activeAccounts.map((a) => ({
        value: a.id,
        label: a.name,
        description: accountTypeLabels[a.type],
        icon: <AccountTile type={a.type} className={smallTile} />,
        trailing: <Money value={balances.get(a.id) ?? 0} />,
      })),
    ],
    [activeAccounts, balances],
  );

  const linkedAccountOptions: SelectOption[] = useMemo(
    () => [
      { value: "", label: "Không liên kết (ghi Chi tiêu khi trả)", dividerAfter: true },
      ...activeAccounts
        .filter((a) => a.id !== form.payFromAccountId)
        .map((a) => ({
          value: a.id,
          label: a.name,
          description: `${accountTypeLabels[a.type]} · ghi Chuyển tiền khi trả`,
          icon: <AccountTile type={a.type} className={smallTile} />,
          trailing: <Money value={balances.get(a.id) ?? 0} />,
        })),
    ],
    [activeAccounts, balances, form.payFromAccountId],
  );

  const categoryOptions: SelectOption[] = useMemo(
    () => [
      { value: "", label: "Không chọn", dividerAfter: true },
      ...(keptCategory ? [{ value: keptCategory.id, label: `${keptCategory.name} (lưu trữ)`, icon: <CategoryTile category={keptCategory} className={smallTile} /> }] : []),
      ...expenseCategories.map((c) => ({
        value: c.id,
        label: c.name,
        icon: <CategoryTile category={c} className={smallTile} />,
      })),
    ],
    [expenseCategories, keptCategory],
  );

  const previewCycle = defaultStartCycle(form.statementDay, form.dueDay, today);
  const previewStatement = formatDay(statementDateFor(previewCycle, form.statementDay));
  const previewDue = formatDay(dueDateFor(previewCycle, form.statementDay, form.dueDay));

  async function save() {
    let principalMinor: number | undefined;
    let firstAmount: number | undefined;
    if (form.kind === "loan") {
      try {
        principalMinor = parseMoney(form.principal.text);
        if (principalMinor <= 0) return setErrors({ principalMinor: "Số tiền nợ phải lớn hơn 0." });
      } catch (e) {
        return setErrors({ principalMinor: form.principal.text ? (e as MoneyError).message : "Nhập số tiền nợ." });
      }
    } else if (!edit && form.firstStatementAmount.text) {
      try {
        firstAmount = parseMoney(form.firstStatementAmount.text);
        if (firstAmount < 0) return setErrors({ firstStatementAmount: "Số tiền không được âm." });
      } catch (e) {
        return setErrors({ firstStatementAmount: (e as MoneyError).message });
      }
    }

    setBusy(true);
    try {
      const startCycle = edit?.kind === "billing" && edit.startCycle ? edit.startCycle : defaultStartCycle(form.statementDay, form.dueDay, today);
      const saved = await repo.saveDebt({
        id: edit?.id,
        name: form.name,
        kind: form.kind,
        statementDay: form.kind === "billing" ? form.statementDay : undefined,
        dueDay: form.kind === "billing" ? form.dueDay : undefined,
        startCycle: form.kind === "billing" ? startCycle : undefined,
        principalMinor,
        dueDate: form.kind === "loan" ? form.dueDate || undefined : undefined,
        payFromAccountId: form.payFromAccountId || undefined,
        linkedAccountId: form.linkedAccountId || undefined,
        categoryId: form.linkedAccountId ? undefined : form.categoryId || undefined,
        lender: form.lender.trim() || undefined,
        note: form.note.trim() || undefined,
      });
      if (!edit && form.kind === "billing" && firstAmount !== undefined) {
        await repo.recordDebtStatement(saved.id, startCycle, firstAmount);
      }
      haptic("success");
      notify(edit ? "Đã lưu khoản nợ" : "Đã tạo khoản nợ", { description: saved.name });
      close();
    } catch (err) {
      if (err instanceof ZodError) setErrors(fieldErrors(err));
      else notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive() {
    try {
      await repo.archiveDebt(edit!.id, !edit!.archived);
      notify(edit!.archived ? "Đã đưa về Đang theo dõi" : "Đã lưu trữ khoản nợ", { description: edit!.name });
      close();
    } catch (err) {
      notifyError(err);
    }
  }

  async function remove() {
    if (!(await confirm({ title: "Xóa khoản nợ này?", description: "Các giao dịch đã trả trong sổ vẫn được giữ nguyên.", action: "Xóa", destructive: true }))) return;
    try {
      await repo.deleteDebt(edit!.id);
      notify("Đã xóa khoản nợ", { description: edit!.name });
      close();
    } catch (err) {
      notifyError(err);
    }
  }

  return (
    <>
      <SheetBody>
        {!edit && (
          <GlassTabs
            aria-label="Loại khoản nợ"
            size="lg"
            className="flex w-full bg-raised *:flex-1"
            highlightClassName="bg-surface dark:bg-accent-soft"
            value={form.kind}
            onValueChange={(kind) => set({ kind })}
            options={[
              { value: "billing", label: "Trả sau / Sao kê" },
              { value: "loan", label: "Vay / Nợ cố định" },
            ]}
          />
        )}

        {!edit && form.kind === "billing" && (
          <div className="flex flex-col gap-1.5">
            <p className="text-[13px] font-medium text-muted">Mẫu phổ biến</p>
            <div className="flex flex-wrap gap-2">
              {BILLING_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => set({ name: p.name, statementDay: p.statementDay, dueDay: p.dueDay })}
                  className="press rounded-full border border-line bg-raised px-3 py-1.5 text-[13px] font-medium text-ink"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <TextField
          label="Tên khoản nợ"
          value={form.name}
          onChange={(name) => set({ name })}
          error={errors.name}
          placeholder={form.kind === "billing" ? "Ví dụ: SPayLater, Ví trả sau MoMo" : "Ví dụ: Nợ Minh, Trả góp laptop"}
          maxLength={80}
          autoFocus={!edit && !preset}
        />

        {form.kind === "billing" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <DayOfMonthField
                label="Ngày chốt số"
                sheetTitle="Chọn ngày chốt số"
                value={form.statementDay}
                onChange={(statementDay) => set({ statementDay })}
                suffix=""
                error={errors.statementDay}
              />
              <DayOfMonthField
                label="Ngày hạn trả"
                sheetTitle="Chọn ngày hạn trả"
                value={form.dueDay}
                onChange={(dueDay) => set({ dueDay })}
                suffix=""
                error={errors.dueDay}
              />
            </div>
            <p className="-mt-2 text-[13px] text-muted">
              Kỳ {shortCycle(previewCycle)}: chốt số <span className="num font-medium text-ink">{previewStatement}</span>, hạn trả{" "}
              <span className="num font-medium text-ink">{previewDue}</span>
              {form.dueDay <= form.statementDay ? " (tháng sau)" : " (cùng tháng)"}.
            </p>
            {!edit && (
              <MoneyField
                label={`Số tiền kỳ ${shortCycle(previewCycle)} (nếu đã chốt)`}
                value={form.firstStatementAmount}
                onChange={(firstStatementAmount) => set({ firstStatementAmount })}
                error={errors.firstStatementAmount}
                hint="Để trống nếu chưa có sao kê; sau ngày chốt Túi Nhỏ sẽ nhắc bạn cập nhật."
                suggest
              />
            )}
          </>
        ) : (
          <>
            <MoneyField
              hero
              label="Tổng số tiền nợ (₫)"
              value={form.principal}
              onChange={(principal) => set({ principal })}
              error={errors.principalMinor}
              suggest
            />
            <TextField label="Người cho vay / Đơn vị" optional value={form.lender} onChange={(lender) => set({ lender })} placeholder="Ví dụ: Anh Minh, FE Credit" maxLength={80} />
            <TextField label="Hạn trả" optional type="date" value={form.dueDate} onChange={(dueDate) => set({ dueDate })} error={errors.dueDate} />
          </>
        )}

        <SelectField
          label="Ví thanh toán mặc định"
          optional
          value={form.payFromAccountId}
          onChange={(payFromAccountId) => set({ payFromAccountId, linkedAccountId: form.linkedAccountId === payFromAccountId ? "" : form.linkedAccountId })}
          options={payAccountOptions}
          error={errors.payFromAccountId}
        />

        {activeAccounts.length > 0 && (
          <SelectField
            label="Ví nợ liên kết"
            optional
            value={form.linkedAccountId}
            onChange={(linkedAccountId) => set({ linkedAccountId })}
            options={linkedAccountOptions}
            error={errors.linkedAccountId}
            hint="Chọn nếu bạn có tạo ví Tín dụng/SPayLater riêng trong mục Tài khoản để ghi từng đơn mua."
          />
        )}

        {!form.linkedAccountId && (
          <SelectField
            label="Danh mục chi tiêu mặc định"
            optional
            value={form.categoryId}
            onChange={(categoryId) => set({ categoryId })}
            options={categoryOptions}
            error={errors.categoryId}
          />
        )}

        <TextField label="Ghi chú" optional value={form.note} onChange={(note) => set({ note })} maxLength={1000} />

        {edit && (
          <div className="flex flex-col gap-2.5">
            <Button kind="soft" className="w-full" icon={edit.archived ? <ArchiveRestore /> : <Archive />} onClick={toggleArchive}>
              {edit.archived ? "Dùng lại khoản nợ" : "Lưu trữ khoản nợ"}
            </Button>
            <Button kind="danger" className="w-full" icon={<Trash2 />} onClick={remove}>
              Xóa khoản nợ
            </Button>
          </div>
        )}
      </SheetBody>
      <SheetFooter>
        <Button className="flex-1" disabled={busy} onClick={save}>
          {edit ? "Lưu thay đổi" : "Tạo khoản nợ"}
        </Button>
      </SheetFooter>
    </>
  );
}
