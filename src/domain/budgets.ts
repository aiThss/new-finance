import { monthOf, type MonthKey } from "./dates";
import { sumMoney, toSafeNumber } from "./money";
import type { Budget, Transaction } from "./schema";

export type BudgetState = "paused" | "over" | "near" | "ok";
export type BudgetStatus = { spent: number; remaining: number; percent: number; state: BudgetState };

export const budgetStateLabels: Record<BudgetState, string> = {
  paused: "Tạm dừng",
  over: "Vượt hạn mức",
  near: "Gần hạn mức",
  ok: "Trong kế hoạch",
};

export function budgetStatus(budget: Budget, transactions: readonly Transaction[], month: MonthKey): BudgetStatus {
  const spent =
    month < budget.startMonth
      ? 0
      : sumMoney(
          transactions
            .filter(
              (t) =>
                !t.deletedAt &&
                t.type === "expense" &&
                (!budget.categoryId || t.categoryId === budget.categoryId) &&
                monthOf(t.occurredAt) === month,
            )
            .map((t) => t.amountMinor),
        );
  const percent = (spent / budget.amountMinor) * 100;
  const state: BudgetState = !budget.enabled ? "paused" : percent >= 100 ? "over" : percent >= 80 ? "near" : "ok";
  return { spent, remaining: toSafeNumber(BigInt(budget.amountMinor) - BigInt(spent)), percent, state };
}

export const visibleBudgets = (budgets: readonly Budget[], month: MonthKey): Budget[] =>
  budgets.filter((b) => b.startMonth <= month);
