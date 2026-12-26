import { addMonths, daysInMonth, formatMonth, type DayKey, type MonthKey } from "./dates";
import { sumMoney, toSafeNumber } from "./money";
import type { Debt, Transaction } from "./schema";

export const DUE_SOON_DAYS = 5;

const clampDay = (month: MonthKey, day: number): DayKey => {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return `${month}-${String(Math.min(day, daysInMonth(year, m))).padStart(2, "0")}`;
};

/** Số ngày từ `from` đến `to` (dương nếu `to` ở tương lai, âm nếu đã qua). */
export function diffDays(from: DayKey, to: DayKey): number {
  const toUtc = (d: DayKey) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** Ngày chốt sao kê của kỳ `cycle` (kẹp theo ngày cuối tháng, vd 31/02 -> 28/02). */
export function statementDateFor(cycle: MonthKey, statementDay: number): DayKey {
  return clampDay(cycle, statementDay);
}

/**
 * Ngày hạn thanh toán cho kỳ chốt `cycle`:
 * - Nếu `dueDay <= statementDay` (vd SPayLater chốt 24, hạn 10): hạn rơi vào tháng sau.
 * - Nếu `dueDay > statementDay` (vd chốt 5, hạn 20): hạn trong cùng tháng.
 */
export function dueDateFor(cycle: MonthKey, statementDay: number, dueDay: number): DayKey {
  const dueMonth = dueDay <= statementDay ? addMonths(cycle, 1) : cycle;
  return clampDay(dueMonth, dueDay);
}

/** Kỳ chốt gần nhất đã xảy ra tính đến `today` (tức ngày chốt <= `today`). */
export function latestClosedCycle(statementDay: number, today: DayKey): MonthKey {
  const thisMonth = today.slice(0, 7);
  return today >= statementDateFor(thisMonth, statementDay) ? thisMonth : addMonths(thisMonth, -1);
}

/** Kỳ chốt kế tiếp chưa đến (ngày chốt > `today`). */
export function upcomingCycle(statementDay: number, today: DayKey): MonthKey {
  return addMonths(latestClosedCycle(statementDay, today), 1);
}

/** Ngày chốt sao kê kế tiếp tính từ `today`. */
export function nextStatementDate(statementDay: number, today: DayKey): DayKey {
  return statementDateFor(upcomingCycle(statementDay, today), statementDay);
}

/**
 * Kỳ bắt đầu mặc định khi tạo mới khoản nợ trả sau:
 * - Nếu đã qua ngày chốt tháng này (vd ngày 26 với SPayLater chốt 24): bắt đầu ngay từ kỳ tháng này.
 * - Nếu chưa tới ngày chốt tháng này nhưng vẫn trong hạn trả kỳ tháng trước (vd ngày 5, hạn 10): bắt đầu từ tháng trước.
 * - Nếu đã qua hạn kỳ tháng trước và đang chờ ngày chốt tháng này (vd ngày 20): bắt đầu từ tháng này (chờ chốt).
 */
export function defaultStartCycle(statementDay: number, dueDay: number, today: DayKey): MonthKey {
  const thisMonth = today.slice(0, 7);
  if (today >= statementDateFor(thisMonth, statementDay)) return thisMonth;
  const previous = addMonths(thisMonth, -1);
  return today <= dueDateFor(previous, statementDay, dueDay) ? previous : thisMonth;
}

export type CycleStatus = "needs_statement" | "overdue" | "due_soon" | "open" | "waiting_statement" | "paid";

export type BillingCycleInfo = {
  cycle: MonthKey;
  statementDate: DayKey;
  dueDate: DayKey;
  /** `null` khi chưa chốt số sao kê kỳ này. */
  statementAmountMinor: number | null;
  paidMinor: number;
  remainingMinor: number;
  daysUntilDue: number;
  status: CycleStatus;
};

export type DebtState = "overdue" | "needs_statement" | "due_soon" | "open" | "waiting_statement" | "paid";

export type DebtSummary = {
  debt: Debt;
  state: DebtState;
  /** Tổng còn phải trả ở thời điểm hiện tại. */
  remainingMinor: number;
  /** Tổng đã trả (tính từ lịch sử giao dịch chưa xóa). */
  paidTotalMinor: number;
  /** Tổng nợ gốc (với `loan`) hoặc tổng sao kê kỳ hiện hành (với `billing`). */
  currentTotalMinor: number;
  /** Các giao dịch trả nợ của khoản này (chưa xóa). */
  payments: Transaction[];
  /** Chỉ có khi `kind === "billing"`. */
  billing?: {
    cycles: BillingCycleInfo[];
    /** Kỳ đang cần ưu tiên chú ý nhất (quá hạn -> chờ chốt -> sắp hạn -> đang nợ -> kỳ sắp chốt). */
    focusCycle: BillingCycleInfo;
    /** Danh sách các kỳ đã đến ngày chốt nhưng chưa nhập số sao kê. */
    pendingStatementCycles: BillingCycleInfo[];
    /** Danh sách các kỳ còn số dư chưa trả. */
    unpaidCycles: BillingCycleInfo[];
    nextStatementDay: DayKey;
    daysUntilNextStatement: number;
  };
  /** Chỉ có khi `kind === "loan"`. */
  loan?: {
    principalMinor: number;
    percent: number;
    dueDate?: DayKey;
    daysUntilDue?: number;
  };
};

const cycleRank: Record<CycleStatus, number> = {
  overdue: 0,
  needs_statement: 1,
  due_soon: 2,
  open: 3,
  waiting_statement: 4,
  paid: 5,
};

export const debtStateRank: Record<DebtState, number> = {
  overdue: 0,
  needs_statement: 1,
  due_soon: 2,
  open: 3,
  waiting_statement: 4,
  paid: 5,
};

function sumPayments(list: readonly Transaction[]): number {
  let total = 0n;
  for (const t of list) total += BigInt(t.amountMinor);
  return toSafeNumber(total);
}

/** Suy dẫn trạng thái đầy đủ của một khoản nợ từ cấu hình nợ + lịch sử giao dịch thực tế. */
export function debtSummary(debt: Debt, transactions: readonly Transaction[], today: DayKey): DebtSummary {
  const payments = transactions.filter((t) => !t.deletedAt && t.debtId === debt.id);
  const paidTotalMinor = sumPayments(payments);

  if (debt.kind === "loan") {
    const principalMinor = debt.principalMinor ?? 0;
    const remainingMinor = Math.max(0, principalMinor - paidTotalMinor);
    const percent = principalMinor > 0 ? Math.min(100, (paidTotalMinor / principalMinor) * 100) : 100;
    const daysUntilDue = debt.dueDate ? diffDays(today, debt.dueDate) : undefined;
    let state: DebtState = "open";
    if (remainingMinor === 0) state = "paid";
    else if (daysUntilDue !== undefined && daysUntilDue < 0) state = "overdue";
    else if (daysUntilDue !== undefined && daysUntilDue <= DUE_SOON_DAYS) state = "due_soon";
    return {
      debt,
      state,
      remainingMinor,
      paidTotalMinor,
      currentTotalMinor: principalMinor,
      payments,
      loan: { principalMinor, percent, dueDate: debt.dueDate, daysUntilDue },
    };
  }

  const statementDay = debt.statementDay ?? 24;
  const dueDay = debt.dueDay ?? 10;
  const startCycle = debt.startCycle ?? defaultStartCycle(statementDay, dueDay, today);
  const closedCycle = latestClosedCycle(statementDay, today);
  const nextCycle = upcomingCycle(statementDay, today);

  const statementByCycle = new Map(debt.statements.map((s) => [s.cycle, s.amountMinor]));
  const paidByCycle = new Map<MonthKey, number>();
  for (const p of payments) {
    const key = p.debtCycle ?? closedCycle;
    paidByCycle.set(key, (paidByCycle.get(key) ?? 0) + p.amountMinor);
  }

  // Tập các kỳ cần theo dõi: mọi kỳ đã chốt / đã trả + kỳ chốt gần nhất (nếu >= startCycle) hoặc kỳ sắp chốt.
  const cycleKeys = new Set<MonthKey>();
  for (const c of statementByCycle.keys()) cycleKeys.add(c);
  for (const c of paidByCycle.keys()) cycleKeys.add(c);
  if (closedCycle >= startCycle) cycleKeys.add(closedCycle);
  else cycleKeys.add(startCycle);

  const buildCycle = (cycle: MonthKey): BillingCycleInfo => {
    const statementDate = statementDateFor(cycle, statementDay);
    const dueDate = dueDateFor(cycle, statementDay, dueDay);
    const statementAmountMinor = statementByCycle.has(cycle) ? statementByCycle.get(cycle)! : null;
    const paidMinor = paidByCycle.get(cycle) ?? 0;
    const remainingMinor = statementAmountMinor === null ? 0 : Math.max(0, statementAmountMinor - paidMinor);
    const daysUntilDue = diffDays(today, dueDate);

    let status: CycleStatus;
    if (statementAmountMinor === null) {
      status = today >= statementDate ? "needs_statement" : "waiting_statement";
    } else if (remainingMinor === 0) {
      status = "paid";
    } else if (daysUntilDue < 0) {
      status = "overdue";
    } else if (daysUntilDue <= DUE_SOON_DAYS) {
      status = "due_soon";
    } else {
      status = "open";
    }
    return { cycle, statementDate, dueDate, statementAmountMinor, paidMinor, remainingMinor, daysUntilDue, status };
  };

  const cycles = [...cycleKeys]
    .sort((a, b) => b.localeCompare(a))
    .map(buildCycle);

  const pendingStatementCycles = cycles.filter((c) => c.status === "needs_statement");
  const unpaidCycles = cycles.filter((c) => c.remainingMinor > 0);
  const remainingMinor = sumMoney(unpaidCycles.map((c) => c.remainingMinor));

  // Chọn kỳ nổi bật nhất để hiển thị trên thẻ nợ.
  const focusCycle =
    [...cycles].sort((a, b) => cycleRank[a.status] - cycleRank[b.status] || a.dueDate.localeCompare(b.dueDate))[0] ??
    buildCycle(nextCycle);

  let state: DebtState;
  if (unpaidCycles.some((c) => c.status === "overdue")) state = "overdue";
  else if (pendingStatementCycles.length > 0) state = "needs_statement";
  else if (unpaidCycles.some((c) => c.status === "due_soon")) state = "due_soon";
  else if (remainingMinor > 0) state = "open";
  else state = "waiting_statement";

  const nextStatementDay =
    focusCycle.status === "waiting_statement" ? focusCycle.statementDate : nextStatementDate(statementDay, today);
  const daysUntilNextStatement = Math.max(0, diffDays(today, nextStatementDay));

  return {
    debt,
    state,
    remainingMinor,
    paidTotalMinor,
    currentTotalMinor: focusCycle.statementAmountMinor ?? 0,
    payments,
    billing: {
      cycles,
      focusCycle,
      pendingStatementCycles,
      unpaidCycles,
      nextStatementDay,
      daysUntilNextStatement,
    },
  };
}

export type DebtAttention = {
  summaries: DebtSummary[];
  active: DebtSummary[];
  totalRemainingMinor: number;
  overdue: DebtSummary[];
  needsStatement: DebtSummary[];
  dueSoon: DebtSummary[];
  /** Các khoản cần nhắc người dùng (quá hạn, chờ chốt số sau ngày chốt, hoặc sắp đến hạn). */
  urgent: DebtSummary[];
};

export function debtsAttention(debts: readonly Debt[], transactions: readonly Transaction[], today: DayKey): DebtAttention {
  const summaries = debts.map((d) => debtSummary(d, transactions, today));
  const active = summaries
    .filter((s) => !s.debt.archived)
    .sort((a, b) => debtStateRank[a.state] - debtStateRank[b.state] || b.remainingMinor - a.remainingMinor || a.debt.name.localeCompare(b.debt.name, "vi"));
  const overdue = active.filter((s) => s.state === "overdue");
  const needsStatement = active.filter((s) => s.state === "needs_statement");
  const dueSoon = active.filter((s) => s.state === "due_soon");
  const urgent = active.filter((s) => s.state === "overdue" || s.state === "needs_statement" || s.state === "due_soon");
  const totalRemainingMinor = sumMoney(active.map((s) => s.remainingMinor));
  return { summaries, active, totalRemainingMinor, overdue, needsStatement, dueSoon, urgent };
}

export function debtPaymentTitle(debt: Pick<Debt, "name" | "kind">, cycle?: MonthKey): string {
  if (debt.kind === "billing" && cycle) return `Trả ${debt.name} (${formatMonth(cycle).toLowerCase()})`;
  return `Trả nợ ${debt.name}`;
}

export function shortCycle(cycle: MonthKey): string {
  return `${Number(cycle.slice(5, 7))}/${cycle.slice(0, 4)}`;
}
