import { sumMoney, toSafeNumber } from "./money";
import type { Account, Transaction } from "./schema";

/** Từng biến động (tài khoản, số tiền) của một giao dịch chưa xóa mềm. */
export function movements(t: Transaction): [accountId: string, amount: number][] {
  if (t.deletedAt) return [];
  switch (t.type) {
    case "transfer":
      return [
        [t.fromAccountId!, -t.amountMinor],
        [t.toAccountId!, t.amountMinor],
      ];
    case "expense":
      return [[t.accountId!, -t.amountMinor]];
    case "income":
    case "adjustment":
      return [[t.accountId!, t.amountMinor]];
  }
}

/** Số dư luôn suy ra từ số dư đầu kỳ và lịch sử, không lưu ở đâu cả. */
export function accountBalances(accounts: readonly Account[], transactions: readonly Transaction[]): Map<string, number> {
  const totals = new Map(accounts.map((a) => [a.id, BigInt(a.openingBalanceMinor)]));
  for (const t of transactions) {
    for (const [id, amount] of movements(t)) {
      const current = totals.get(id);
      if (current !== undefined) totals.set(id, current + BigInt(amount));
    }
  }
  return new Map([...totals].map(([id, total]) => [id, toSafeNumber(total)]));
}

export function totalBalance(accounts: readonly Account[], balances: ReadonlyMap<string, number>): number {
  return sumMoney(accounts.map((a) => balances.get(a.id) ?? 0));
}

/**
 * Số dư đầu kỳ mới để số dư hiện tại khớp `desired`, không đụng tới giao dịch nào.
 */
export function openingForDesiredBalance(oldOpening: number, desired: number, actual: number): number {
  return toSafeNumber(BigInt(oldOpening) + BigInt(desired) - BigInt(actual));
}

export type Flow = { income: number; expense: number; net: number };

export function cashFlow(transactions: Iterable<Transaction>): Flow {
  let income = 0n;
  let expense = 0n;
  for (const t of transactions) {
    if (t.deletedAt) continue;
    if (t.type === "income") income += BigInt(t.amountMinor);
    else if (t.type === "expense") expense += BigInt(t.amountMinor);
  }
  return { income: toSafeNumber(income), expense: toSafeNumber(expense), net: toSafeNumber(income - expense) };
}
