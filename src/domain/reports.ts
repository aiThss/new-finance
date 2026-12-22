import { movements, type Flow } from "./balance";
import { addMonths, dayOf, isDayKey, monthEnd, monthOf, monthStart, monthsBetween, type DayKey, type MonthKey } from "./dates";
import { toSafeNumber } from "./money";
import type { Account, Transaction } from "./schema";

export type ReportPreset = "this-month" | "last-month" | "3-months" | "6-months" | "this-year" | "custom";
export type Period = { from: DayKey; to: DayKey };
export const MIN_DAY = "1900-01-01";
export const MAX_DAY = "2100-12-31";
export const MAX_REPORT_MONTHS = 24;

export function presetPeriod(preset: Exclude<ReportPreset, "custom">, today: DayKey): Period {
  const month = today.slice(0, 7);
  switch (preset) {
    case "this-month":
      return { from: monthStart(month), to: monthEnd(month) };
    case "last-month":
      return { from: monthStart(addMonths(month, -1)), to: monthEnd(addMonths(month, -1)) };
    case "3-months":
      return { from: monthStart(addMonths(month, -2)), to: monthEnd(month) };
    case "6-months":
      return { from: monthStart(addMonths(month, -5)), to: monthEnd(month) };
    case "this-year":
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  }
}

export function periodProblem(from: string, to: string): string | null {
  if (!isDayKey(from) || !isDayKey(to)) return "Chọn đủ từ ngày và đến ngày hợp lệ.";
  if (from < MIN_DAY || to > MAX_DAY || from > MAX_DAY || to < MIN_DAY) return "Ngày phải từ 01/01/1900 đến 31/12/2100.";
  if (from > to) return "Từ ngày phải trước hoặc bằng đến ngày.";
  return null;
}

export const inPeriod = (transactions: readonly Transaction[], { from, to }: Period): Transaction[] =>
  transactions.filter((t) => {
    if (t.deletedAt) return false;
    const day = dayOf(t.occurredAt);
    return day >= from && day <= to;
  });

/** Các tháng sẽ vẽ: tối đa 24 tháng gần nhất; tháng tương lai chưa có dữ liệu thì bỏ. */
export function reportMonths(period: Period, today: DayKey, items: readonly Transaction[]): { months: MonthKey[]; truncated: boolean } {
  const first = period.from.slice(0, 7);
  let last = period.to.slice(0, 7);
  const current = today.slice(0, 7);
  if (last > current && first <= current) {
    last = items.reduce((max, t) => (monthOf(t.occurredAt) > max ? monthOf(t.occurredAt) : max), current);
  }
  const capped = addMonths(last, -(MAX_REPORT_MONTHS - 1));
  return { months: monthsBetween(first > capped ? first : capped, last), truncated: first < capped };
}

export type MonthFlow = Flow & { month: MonthKey };
export function monthlyFlow(items: readonly Transaction[], months: readonly MonthKey[]): MonthFlow[] {
  const totals = new Map(months.map((m) => [m, { income: 0n, expense: 0n }]));
  for (const t of items) {
    if (t.deletedAt) continue;
    const bucket = totals.get(monthOf(t.occurredAt));
    if (!bucket) continue;
    if (t.type === "income") bucket.income += BigInt(t.amountMinor);
    else if (t.type === "expense") bucket.expense += BigInt(t.amountMinor);
  }
  return [...totals].map(([month, { income, expense }]) => ({
    month,
    income: toSafeNumber(income),
    expense: toSafeNumber(expense),
    net: toSafeNumber(income - expense),
  }));
}

export type Share = { key: string; amount: number; percent: number };
function shares(items: readonly Transaction[], keyOf: (t: Transaction) => string): Share[] {
  const totals = new Map<string, bigint>();
  let total = 0n;
  for (const t of items) {
    if (t.deletedAt || t.type !== "expense") continue;
    const key = keyOf(t);
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(t.amountMinor));
    total += BigInt(t.amountMinor);
  }
  const all = toSafeNumber(total);
  return [...totals]
    .map(([key, amount]) => ({ key, amount: Number(amount), percent: (Number(amount) / all) * 100 }))
    .sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key, "vi"));
}

/** `key` là categoryId, hoặc "" nếu giao dịch chưa chọn danh mục. */
export const spendingByCategory = (items: readonly Transaction[]): Share[] => shares(items, (t) => t.categoryId ?? "");

export const NO_MERCHANT = "Chưa ghi cửa hàng";
export const topMerchants = (items: readonly Transaction[], limit = 8): Share[] =>
  shares(items, (t) => t.merchant?.trim() || NO_MERCHANT).slice(0, limit);

/** Số dư lũy kế cuối mỗi tháng, gồm cả tài khoản đã lưu trữ, hoặc riêng một tài khoản. */
export function balanceHistory(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  months: readonly MonthKey[],
  accountId?: string,
): { month: MonthKey; balance: number }[] {
  const included = new Set(accounts.filter((a) => !accountId || a.id === accountId).map((a) => a.id));
  let running = 0n;
  for (const a of accounts) if (included.has(a.id)) running += BigInt(a.openingBalanceMinor);
  const deltas = new Map<MonthKey, bigint>();
  const first = months[0];
  for (const t of transactions) {
    for (const [id, amount] of movements(t)) {
      if (!included.has(id)) continue;
      const month = monthOf(t.occurredAt);
      if (month < first) running += BigInt(amount);
      else deltas.set(month, (deltas.get(month) ?? 0n) + BigInt(amount));
    }
  }
  return months.map((month) => {
    running += deltas.get(month) ?? 0n;
    return { month, balance: toSafeNumber(running) };
  });
}
