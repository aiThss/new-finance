import { accountBalances } from "./balance";
import { composeIso, type DayKey } from "./dates";
import { sumMoney, toSafeNumber } from "./money";
import type { Account, Category, Transaction } from "./schema";

export const closeKey = (day: DayKey, accountId: string): string => `${day}:${accountId}`;
export const isCloseOf = (t: Transaction, day: DayKey): boolean => !!t.dailyCloseKey?.startsWith(`${day}:`);

export type CloseEntry = { accountId: string; endingBalanceMinor: number; expenseMinor: number };
export type CloseLine = { account: Account; base: number; current: number; expense: number };

/** Dữ liệu mở màn hình: số dư nền (bỏ các dòng đã chốt hôm nay), số dư hiện tại, tổng chi đã chốt. */
export function closeLines(accounts: readonly Account[], transactions: readonly Transaction[], day: DayKey): CloseLine[] {
  const active = accounts.filter((a) => !a.archived);
  const base = accountBalances(active, transactions.filter((t) => !isCloseOf(t, day)));
  const current = accountBalances(active, transactions);
  return active.map((account) => ({
    account,
    base: base.get(account.id)!,
    current: current.get(account.id)!,
    expense: sumMoney(
      transactions
        .filter((t) => !t.deletedAt && t.dailyCloseRole === "expense" && t.dailyCloseKey === closeKey(day, account.id))
        .map((t) => t.amountMinor),
    ),
  }));
}

export function inferIncome(ending: number, base: number, expense: number): number {
  return toSafeNumber(BigInt(ending) - BigInt(base) + BigInt(expense));
}

export type CloseTotals = { expense: number; income: number; shortfall: number };
export function closeTotals(rows: readonly { inferred: number; expense: number }[]): CloseTotals {
  return {
    expense: sumMoney(rows.map((r) => r.expense)),
    income: sumMoney(rows.map((r) => Math.max(0, r.inferred))),
    shortfall: sumMoney(rows.map((r) => Math.min(0, r.inferred))),
  };
}

export class DailyCloseError extends Error {}

/** Giao dịch mới của lần chốt. Gọi trong cùng transaction CSDL với việc xóa lần chốt cũ. */
export function buildClose(input: {
  day: DayKey;
  entries: readonly CloseEntry[];
  accounts: readonly Account[];
  categories: readonly Category[];
  transactions: readonly Transaction[];
  now: string;
  newId: () => string;
}): Transaction[] {
  const { day, entries, accounts, categories, transactions, now, newId } = input;
  const lines = closeLines(accounts, transactions, day);
  const byAccount = new Map(entries.map((e) => [e.accountId, e]));
  if (!lines.length) throw new DailyCloseError("Chưa có tài khoản đang dùng để chốt.");
  if (entries.length !== lines.length || lines.some((l) => !byAccount.has(l.account.id))) {
    throw new DailyCloseError("Nhập đủ số dư cuối ngày cho mọi tài khoản đang dùng.");
  }
  const category = (type: Category["type"], name: string) =>
    (categories.find((c) => c.type === type && c.name === name && !c.archived) ??
      categories.find((c) => c.type === type && c.name === name))?.id;
  const expenseCategory = category("expense", "Khác");
  const incomeCategory = category("income", "Thu nhập khác");
  const occurredAt = composeIso(day, "23:59:00");

  return lines.flatMap(({ account, base }) => {
    const entry = byAccount.get(account.id)!;
    if (!Number.isSafeInteger(entry.expenseMinor) || entry.expenseMinor < 0) {
      throw new DailyCloseError(`Tổng chi của ${account.name} phải từ 0 trở lên.`);
    }
    const inferred = inferIncome(entry.endingBalanceMinor, base, entry.expenseMinor);
    const row = (role: NonNullable<Transaction["dailyCloseRole"]>, amountMinor: number, title: string, categoryId?: string): Transaction => ({
      id: newId(),
      type: role,
      amountMinor,
      accountId: account.id,
      ...(categoryId ? { categoryId } : {}),
      title,
      occurredAt,
      dailyCloseKey: closeKey(day, account.id),
      dailyCloseRole: role,
      createdAt: now,
      updatedAt: now,
    });
    const rows: Transaction[] = [];
    if (entry.expenseMinor > 0) rows.push(row("expense", entry.expenseMinor, "Chi tiêu chốt ngày", expenseCategory));
    if (inferred > 0) rows.push(row("income", inferred, "Doanh thu chốt ngày", incomeCategory));
    if (inferred < 0) rows.push(row("adjustment", inferred, "Chênh lệch chốt ngày"));
    return rows;
  });
}
