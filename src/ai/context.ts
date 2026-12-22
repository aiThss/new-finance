import type { AiContext, InsightsSummary } from "../../shared/ai-contract.mjs";
import { cashFlow } from "../domain/balance";
import { budgetStatus, visibleBudgets } from "../domain/budgets";
import { addMonths, localIso, monthOf, type MonthKey } from "../domain/dates";
import { spendingByCategory } from "../domain/reports";
import type { Account, Budget, Category, Transaction } from "../domain/schema";

/** Chỉ tên ví và tên danh mục đang dùng. Không số dư, không giao dịch, không ID. */
export const entryContext = (accounts: readonly Account[], categories: readonly Category[], now = new Date()): AiContext => ({
  now: localIso(now),
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  accounts: accounts.filter((a) => !a.archived).slice(0, 100).map((a) => a.name),
  categories: categories.filter((c) => !c.archived).slice(0, 100).map((c) => c.name),
});

/** Bản tóm tắt gửi cho phần hỏi đáp: chỉ các con số đã cộng gộp. */
export function insightsSummary(data: { transactions: readonly Transaction[]; categories: readonly Category[]; budgets: readonly Budget[] }, month: MonthKey): InsightsSummary {
  const { transactions, categories, budgets } = data;
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const within = (m: MonthKey) => transactions.filter((t) => monthOf(t.occurredAt) === m);
  const pick = ({ income, expense, net }: ReturnType<typeof cashFlow>) => ({ income, expense, net });
  return {
    month,
    current: pick(cashFlow(within(month))),
    previous: pick(cashFlow(within(addMonths(month, -1)))),
    categories: spendingByCategory(within(month)).slice(0, 100).map((s) => ({ name: names.get(s.key) ?? "Chưa chọn danh mục", amount: s.amount })),
    budgets: visibleBudgets(budgets, month)
      .filter((b) => b.enabled)
      .slice(0, 100)
      .map((b) => {
        const { spent, remaining } = budgetStatus(b, transactions, month);
        return { name: b.name, spent, remaining };
      }),
  };
}
