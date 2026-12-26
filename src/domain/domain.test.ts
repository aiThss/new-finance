import { describe, expect, it } from "vitest";
import { accountBalances, cashFlow, openingForDesiredBalance, totalBalance } from "./balance";
import { budgetStatus, visibleBudgets } from "./budgets";
import { buildClose, closeLines, closeTotals, inferIncome } from "./daily-close";
import { addMonths, composeIso, dayOf, daysLeftInMonth, isDayKey, localIso, monthEnd, timeOf, weekRange } from "./dates";
import { debtsAttention, debtSummary, defaultStartCycle, dueDateFor, latestClosedCycle, statementDateFor } from "./debts";
import { anchorFor, confirmProblem, isDue, nextOccurrence } from "./recurring";
import { balanceHistory, inPeriod, monthlyFlow, NO_MERCHANT, periodProblem, presetPeriod, reportMonths, spendingByCategory, topMerchants } from "./reports";
import type { Account, Budget, Category, Debt, RecurringRule, Transaction } from "./schema";
import { transactionSchema } from "./schema";
import { emptyFilters, filterTransactions, groupByDay, queryMatcher, quickRange, rankCategories, sortNewest } from "./transactions";

const at = "2026-03-10T09:00:00+07:00";
const account = (id: string, opening = 0, over: Partial<Account> = {}): Account => ({
  id, name: id, type: "cash", currency: "VND", openingBalanceMinor: opening, archived: false, order: 0, createdAt: at, updatedAt: at, ...over,
});
let n = 0;
const tx = (over: Partial<Transaction>): Transaction => ({
  id: `t${++n}`, type: "expense", amountMinor: 1_000, accountId: "a", title: "x", occurredAt: at, createdAt: at, updatedAt: at, ...over,
});
const category = (id: string, name: string, type: Category["type"] = "expense", archived = false): Category => ({ id, name, type, archived });

describe("số dư", () => {
  const accounts = [account("a", 100_000), account("b", -50_000)];
  const history = [
    tx({ amountMinor: 30_000 }),
    tx({ type: "income", amountMinor: 200_000 }),
    tx({ type: "adjustment", amountMinor: -5_000 }),
    tx({ type: "transfer", accountId: undefined, fromAccountId: "a", toAccountId: "b", amountMinor: 60_000 }),
    tx({ amountMinor: 999_000, deletedAt: at }),
  ];
  it("suy ra từ số dư đầu và giao dịch chưa xóa", () => {
    const balances = accountBalances(accounts, history);
    expect([...balances]).toEqual([["a", 205_000], ["b", 10_000]]);
    expect(totalBalance(accounts, balances)).toBe(215_000);
  });
  it("sửa số dư hiện tại chỉ đổi số dư đầu kỳ", () => {
    const opening = openingForDesiredBalance(100_000, 500_000, 205_000);
    expect(accountBalances([account("a", opening)], history).get("a")).toBe(500_000);
  });
  it("dòng tiền bỏ qua chuyển tiền, điều chỉnh và đã xóa", () =>
    expect(cashFlow(history)).toEqual({ income: 200_000, expense: 30_000, net: 170_000 }));
});

describe("giao dịch", () => {
  const base = { id: crypto.randomUUID(), title: "x", occurredAt: at, createdAt: at, updatedAt: at };
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
  it.each([
    ["chi tiêu 0 đồng", { type: "expense", amountMinor: 0, accountId: a }, false],
    ["điều chỉnh âm", { type: "adjustment", amountMinor: -5, accountId: a }, true],
    ["chuyển cùng ví", { type: "transfer", amountMinor: 5, fromAccountId: a, toAccountId: a }, false],
    ["chuyển hai ví", { type: "transfer", amountMinor: 5, fromAccountId: a, toAccountId: b }, true],
    ["thiếu tài khoản", { type: "expense", amountMinor: 5 }, false],
    ["số lẻ", { type: "expense", amountMinor: 5.5, accountId: a }, false],
    ["vượt 1.000 tỷ", { type: "expense", amountMinor: 1e12 + 1, accountId: a }, false],
    ["thiếu múi giờ", { type: "expense", amountMinor: 5, accountId: a, occurredAt: "2026-03-10T09:00:00" }, false],
  ])("%s", (_name, over, ok) => expect(transactionSchema.safeParse({ ...base, ...over }).success).toBe(ok));

  it("tìm tiếng Việt không phân biệt hoa thường", () => {
    const t = tx({ title: "Cà Phê Sữa", merchant: "Highlands", note: "Với ĐỒNG nghiệp" });
    for (const q of ["cà phê", "CÀ PHÊ", "highlands", "đồng", "ca phe", "dong nghiep", " "]) expect(queryMatcher(q)(t)).toBe(true);
    for (const q of ["cá phê", "trà"]) expect(queryMatcher(q)(t)).toBe(false);
  });
  it("lọc theo ví khớp cả hai đầu chuyển tiền", () => {
    const list = [tx({}), tx({ type: "transfer", accountId: undefined, fromAccountId: "a", toAccountId: "b" }), tx({ accountId: "c" })];
    expect(filterTransactions(list, { ...emptyFilters, accountId: "b" })).toHaveLength(1);
    expect(filterTransactions(list, { ...emptyFilters, accountId: "a" })).toHaveLength(2);
    expect(filterTransactions(list, { ...emptyFilters, type: "transfer", accountId: "a" })).toHaveLength(1);
  });
  it("khoảng ngày tính cả hai đầu", () => {
    const list = ["2026-03-01T00:00:00+07:00", "2026-03-31T23:59:59+07:00", "2026-04-01T00:00:00+07:00"].map((occurredAt) => tx({ occurredAt }));
    expect(filterTransactions(list, { ...emptyFilters, from: "2026-03-01", to: "2026-03-31" })).toHaveLength(2);
  });
  it("nhóm ngày liền mạch kể cả khi lệch múi giờ", () => {
    const list = sortNewest([
      tx({ occurredAt: "2026-03-10T01:00:00+07:00" }),
      tx({ occurredAt: "2026-03-09T23:00:00-05:00" }),
      tx({ occurredAt: "2026-03-10T08:00:00+07:00" }),
    ]);
    expect(groupByDay(list).map((g) => [g.day, g.items.length])).toEqual([["2026-03-10", 2], ["2026-03-09", 1]]);
  });
  it("xếp danh mục: hay dùng, hàng ngày, chữ cái", () => {
    const list = [category("dl", "Du lịch"), category("cf", "Cà phê"), category("an", "Ăn uống"), category("dn", "Điện nước"), category("gt", "Giải trí"), category("cu", "Cũ", "expense", true), category("lg", "Lương", "income")];
    const history = [tx({ categoryId: "gt" }), tx({ categoryId: "gt" }), tx({ categoryId: "dl", deletedAt: at })];
    expect(rankCategories(list, history, "expense").map((c) => c.id)).toEqual(["gt", "an", "cf", "dl", "dn"]);
  });
});

describe("ngày", () => {
  it("tuần theo ngày đầu tuần", () => {
    expect(weekRange("2026-12-20", "monday")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(weekRange("2026-12-20", "sunday")).toEqual({ from: "2026-12-20", to: "2026-12-26" });
    expect(quickRange("month", "2024-02-10", "monday")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
  });
  it("ISO giữ ngày trên đồng hồ, chuỗi UTC đổi về giờ máy", () => {
    expect(composeIso("2026-03-10", "12:00:00")).toBe("2026-03-10T12:00:00+07:00");
    expect(dayOf("2026-03-10T18:30:00Z")).toBe("2026-03-11");
    expect(timeOf("2026-03-10T18:30:00Z")).toBe("01:30");
    expect(dayOf("2026-03-10T23:00:00-05:00")).toBe("2026-03-10");
    expect(Date.parse(localIso(new Date(0)))).toBe(0);
  });
  it("kiểm tra ngày và tháng", () => {
    expect([isDayKey("2026-02-29"), isDayKey("2024-02-29"), isDayKey("2026-13-01")]).toEqual([false, true, false]);
    expect([addMonths("2026-01", -1), addMonths("2026-12", 1), monthEnd("2026-02")]).toEqual(["2025-12", "2027-01", "2026-02-28"]);
    expect(daysLeftInMonth("2026-12-22")).toBe(9);
  });
});

describe("ngân sách", () => {
  const budget: Budget = { id: "b", name: "Ăn", categoryId: "an", period: "monthly", amountMinor: 100_000, startMonth: "2026-03", enabled: true };
  const spend = (amountMinor: number, over: Partial<Transaction> = {}) => tx({ amountMinor, categoryId: "an", ...over });
  it.each([
    [79_999, "ok"],
    [80_000, "near"],
    [99_999, "near"],
    [100_000, "over"],
  ])("chi %i là %s", (amount, state) => expect(budgetStatus(budget, [spend(amount)], "2026-03").state).toBe(state));
  it("chỉ tính đúng tháng, danh mục, chưa xóa", () => {
    const list = [spend(150_000), spend(1, { deletedAt: at }), spend(2, { categoryId: "cf" }), spend(4, { occurredAt: "2026-04-01T00:00:00+07:00" }), tx({ type: "income", amountMinor: 8 })];
    expect(budgetStatus(budget, list, "2026-03")).toMatchObject({ spent: 150_000, remaining: -50_000, percent: 150, state: "over" });
    expect(budgetStatus({ ...budget, categoryId: undefined }, list, "2026-03").spent).toBe(150_002);
    expect(budgetStatus({ ...budget, enabled: false }, list, "2026-03").state).toBe("paused");
    expect(budgetStatus(budget, [spend(5, { occurredAt: "2026-02-10T00:00:00+07:00" })], "2026-02").spent).toBe(0);
    expect(visibleBudgets([budget], "2026-02")).toEqual([]);
  });
});

describe("định kỳ", () => {
  const rule = (over: Partial<RecurringRule> = {}): RecurringRule => ({
    id: "r", transactionTemplate: { type: "expense", amountMinor: 1, accountId: "a", title: "Tiền nhà" }, frequency: "monthly", interval: 1, nextDate: "2026-01-31", anchorDay: 31, enabled: true, ...over,
  });
  it("ngày 31 bị kẹp rồi quay lại 31", () => {
    const dates = ["2026-01-31"];
    for (let i = 0; i < 3; i++) dates.push(nextOccurrence(rule({ nextDate: dates.at(-1)! })));
    expect(dates).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  });
  it.each([
    [{ frequency: "weekly", interval: 2, nextDate: "2026-12-25" }, "2027-01-08"],
    [{ frequency: "monthly", interval: 14, nextDate: "2026-12-31" }, "2028-02-29"],
    [{ frequency: "yearly", interval: 1, nextDate: "2024-02-29", anchorDay: 29 }, "2025-02-28"],
    [{ frequency: "yearly", interval: 3, nextDate: "2025-02-28", anchorDay: 29 }, "2028-02-29"],
  ] as [Partial<RecurringRule>, string][])("%o", (over, expected) => expect(nextOccurrence(rule(over))).toBe(expected));
  it("sửa lịch không làm mất ngày gốc", () => {
    expect(anchorFor("2026-02-28", rule({ nextDate: "2026-02-28" }))).toBe(31);
    expect(anchorFor("2026-02-15", rule())).toBe(15);
  });
  it("chỉ ghi kỳ hợp lệ", () => {
    const today = "2026-01-31";
    expect(isDue(rule(), today)).toBe(true);
    expect(confirmProblem(rule(), today, today, undefined)).toBeNull();
    expect(confirmProblem(rule({ enabled: false }), today, today, undefined)).toMatch(/đang tắt/);
    expect(confirmProblem(rule(), "2026-02-28", today, undefined)).toMatch(/đã thay đổi/);
    expect(confirmProblem(rule({ nextDate: "2026-02-01" }), "2026-02-01", today, undefined)).toMatch(/Chưa đến ngày/);
    expect(confirmProblem(rule(), today, today, tx({}))).toMatch(/đã được ghi/);
    expect(confirmProblem(undefined, today, today, undefined)).toMatch(/không còn/);
  });
});

describe("chốt sổ", () => {
  const day = "2026-03-10";
  const accounts = [account("a", 100_000), account("b", 50_000), account("old", 9, { archived: true })];
  const categories = [category("khac", "Khác"), category("tn", "Thu nhập khác", "income")];
  const build = (transactions: Transaction[], entries: { accountId: string; endingBalanceMinor: number; expenseMinor: number }[]) =>
    buildClose({ day, entries, accounts, categories, transactions, now: at, newId: () => `n${++n}` });

  it("suy ra doanh thu, chi và chênh lệch", () => {
    const rows = build([], [
      { accountId: "a", endingBalanceMinor: 180_000, expenseMinor: 20_000 },
      { accountId: "b", endingBalanceMinor: 45_000, expenseMinor: 0 },
    ]);
    expect(rows.map((r) => [r.type, r.amountMinor, r.title, r.categoryId, r.dailyCloseKey])).toEqual([
      ["expense", 20_000, "Chi tiêu chốt ngày", "khac", `${day}:a`],
      ["income", 100_000, "Doanh thu chốt ngày", "tn", `${day}:a`],
      ["adjustment", -5_000, "Chênh lệch chốt ngày", undefined, `${day}:b`],
    ]);
    expect(rows[0].occurredAt).toBe("2026-03-10T23:59:00+07:00");
    const balances = accountBalances(accounts, rows);
    expect([balances.get("a"), balances.get("b")]).toEqual([180_000, 45_000]);
  });
  it("chốt lại dùng số dư nền chưa tính lần chốt trước", () => {
    const first = build([], [
      { accountId: "a", endingBalanceMinor: 180_000, expenseMinor: 20_000 },
      { accountId: "b", endingBalanceMinor: 50_000, expenseMinor: 0 },
    ]);
    const [line] = closeLines(accounts, first, day);
    expect(line).toMatchObject({ base: 100_000, current: 180_000, expense: 20_000 });
    expect(inferIncome(line.current, line.base, line.expense)).toBe(100_000);
  });
  it("bắt buộc đủ mọi ví đang dùng và chi không âm", () => {
    expect(() => build([], [{ accountId: "a", endingBalanceMinor: 0, expenseMinor: 0 }])).toThrow(/Nhập đủ/);
    expect(() => build([], [{ accountId: "a", endingBalanceMinor: 0, expenseMinor: -1 }, { accountId: "b", endingBalanceMinor: 0, expenseMinor: 0 }])).toThrow(/từ 0/);
  });
  it("tổng hợp trước khi lưu", () =>
    expect(closeTotals([{ inferred: 100, expense: 20 }, { inferred: -30, expense: 5 }])).toEqual({ expense: 25, income: 100, shortfall: -30 }));
});

describe("báo cáo", () => {
  const today = "2026-12-22";
  it("khoảng thời gian chọn sẵn", () => {
    expect(presetPeriod("last-month", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(presetPeriod("3-months", today)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(presetPeriod("6-months", today).from).toBe("2026-07-01");
    expect(presetPeriod("this-year", today)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
  });
  it("kiểm tra khoảng tùy chọn", () => {
    expect(periodProblem("2026-01-01", "2026-01-01")).toBeNull();
    for (const [from, to] of [["", "2026-01-01"], ["1899-12-31", "2026-01-01"], ["2026-01-01", "2101-01-01"], ["2026-02-01", "2026-01-01"], ["2026-02-30", "2026-03-01"]]) expect(periodProblem(from, to)).toBeTruthy();
  });
  it("giới hạn 24 tháng gần nhất của kỳ, tổng vẫn tính đủ", () => {
    const list = [tx({ occurredAt: "2020-01-05T00:00:00+07:00", amountMinor: 7 }), tx({ occurredAt: "2026-12-05T00:00:00+07:00", amountMinor: 5 })];
    const period = { from: "2020-01-01", to: "2026-12-31" };
    const { months, truncated } = reportMonths(period, today, list);
    expect([months.length, months[0], months.at(-1), truncated]).toEqual([24, "2025-01", "2026-12", true]);
    expect(cashFlow(inPeriod(list, period)).expense).toBe(12);
    expect(monthlyFlow(list, months).at(-1)).toEqual({ month: "2026-12", income: 0, expense: 5, net: -5 });
  });
  it("bỏ tháng tương lai trống", () =>
    expect(reportMonths({ from: "2026-01-01", to: "2026-12-31" }, "2026-03-10", []).months).toEqual(["2026-01", "2026-02", "2026-03"]));
  it("danh mục và cửa hàng giảm dần kèm phần trăm", () => {
    const list = [tx({ categoryId: "an", amountMinor: 25, merchant: "A" }), tx({ categoryId: "cf", amountMinor: 75, merchant: " " }), tx({ type: "income", amountMinor: 999 })];
    expect(spendingByCategory(list)).toEqual([{ key: "cf", amount: 75, percent: 75 }, { key: "an", amount: 25, percent: 25 }]);
    expect(topMerchants(list)[0].key).toBe(NO_MERCHANT);
    expect(topMerchants(Array.from({ length: 12 }, (_, i) => tx({ merchant: `m${i}` })))).toHaveLength(8);
  });
  it("lịch sử số dư cộng dồn cả ví lưu trữ", () => {
    const accounts = [account("a", 100), account("z", 50, { archived: true })];
    const list = [
      tx({ occurredAt: "2025-12-31T23:59:00+07:00", amountMinor: 10 }),
      tx({ occurredAt: "2026-01-15T00:00:00+07:00", type: "income", amountMinor: 40 }),
      tx({ occurredAt: "2026-02-01T00:00:00+07:00", type: "transfer", accountId: undefined, fromAccountId: "a", toAccountId: "z", amountMinor: 30 }),
    ];
    const months = ["2026-01", "2026-02"];
    expect(balanceHistory(accounts, list, months).map((p) => p.balance)).toEqual([180, 180]);
    expect(balanceHistory(accounts, list, months, "z").map((p) => p.balance)).toEqual([50, 80]);
  });
});

describe("trả nợ", () => {
  const spay = (over: Partial<Debt> = {}): Debt => ({
    id: "d-spay",
    name: "SPayLater",
    kind: "billing",
    statementDay: 24,
    dueDay: 10,
    startCycle: "2026-12",
    statements: [],
    archived: false,
    createdAt: at,
    updatedAt: at,
    ...over,
  });

  it("tính ngày chốt, hạn trả tháng sau/cùng tháng và kẹp cuối tháng", () => {
    expect(statementDateFor("2026-12", 24)).toBe("2026-12-24");
    expect(dueDateFor("2026-12", 24, 10)).toBe("2027-01-10");
    expect(dueDateFor("2026-12", 5, 20)).toBe("2026-12-20");
    expect(statementDateFor("2026-02", 31)).toBe("2026-02-28");
    expect(statementDateFor("2024-02", 31)).toBe("2024-02-29");
    expect(latestClosedCycle(24, "2026-12-23")).toBe("2026-11");
    expect(latestClosedCycle(24, "2026-12-24")).toBe("2026-12");
  });

  it("chọn kỳ bắt đầu hợp lý theo ngày tạo khoản trả sau", () => {
    expect(defaultStartCycle(24, 10, "2026-12-26")).toBe("2026-12");
    expect(defaultStartCycle(24, 10, "2026-12-05")).toBe("2026-11");
    expect(defaultStartCycle(24, 10, "2026-12-20")).toBe("2026-12");
  });

  it("SPayLater chốt sau ngày 24: nhắc chốt số, trả một phần, tất toán và chờ kỳ sau", () => {
    const d0 = spay();
    expect(debtSummary(d0, [], "2026-12-20").state).toBe("waiting_statement");
    const need = debtSummary(d0, [], "2026-12-26");
    expect(need.state).toBe("needs_statement");
    expect(need.billing?.pendingStatementCycles.map((c) => c.cycle)).toEqual(["2026-12"]);

    const d1 = spay({ statements: [{ cycle: "2026-12", amountMinor: 1_850_000, updatedAt: at }] });
    const partial = tx({ amountMinor: 1_000_000, debtId: d1.id, debtCycle: "2026-12" });
    const afterPartial = debtSummary(d1, [partial], "2026-12-28");
    expect([afterPartial.state, afterPartial.remainingMinor]).toEqual(["open", 850_000]);
    expect(debtSummary(d1, [partial], "2027-01-08").state).toBe("due_soon");
    expect(debtSummary(d1, [partial], "2027-01-11").state).toBe("overdue");

    const rest = tx({ amountMinor: 850_000, debtId: d1.id, debtCycle: "2026-12" });
    const paid = debtSummary(d1, [partial, rest], "2027-01-09");
    expect([paid.state, paid.remainingMinor, paid.billing?.nextStatementDay]).toEqual(["waiting_statement", 0, "2027-01-24"]);
    // Đã sang 24/01 -> tự nhắc chốt số kỳ mới.
    expect(debtSummary(d1, [partial, rest], "2027-01-24").state).toBe("needs_statement");
  });

  it("chốt 0đ khi không phát sinh và ưu tiên báo quá hạn kỳ cũ", () => {
    const zero = spay({ statements: [{ cycle: "2026-12", amountMinor: 0, updatedAt: at }] });
    expect(debtSummary(zero, [], "2026-12-26").state).toBe("waiting_statement");

    const oldUnpaid = spay({
      startCycle: "2026-11",
      statements: [{ cycle: "2026-11", amountMinor: 500_000, updatedAt: at }],
    });
    const summary = debtSummary(oldUnpaid, [tx({ amountMinor: 200_000, debtId: oldUnpaid.id, debtCycle: "2026-11" })], "2026-12-26");
    expect([summary.state, summary.remainingMinor]).toEqual(["overdue", 300_000]);
    expect(summary.billing?.pendingStatementCycles.map((c) => c.cycle)).toEqual(["2026-12"]);
  });

  it("nợ cố định theo dõi tiến độ, quá hạn và tổng hợp cảnh báo", () => {
    const loan: Debt = {
      id: "d-loan",
      name: "Nợ Minh",
      kind: "loan",
      principalMinor: 5_000_000,
      dueDate: "2026-12-28",
      statements: [],
      archived: false,
      createdAt: at,
      updatedAt: at,
    };
    const p1 = tx({ amountMinor: 2_000_000, debtId: loan.id });
    const s1 = debtSummary(loan, [p1], "2026-12-26");
    expect([s1.state, s1.remainingMinor, s1.loan?.percent]).toEqual(["due_soon", 3_000_000, 40]);

    const sDone = debtSummary(loan, [p1, tx({ amountMinor: 3_000_000, debtId: loan.id })], "2026-12-26");
    expect([sDone.state, sDone.remainingMinor]).toEqual(["paid", 0]);

    const att = debtsAttention([spay(), loan], [p1], "2026-12-26");
    expect([att.totalRemainingMinor, att.needsStatement.length, att.dueSoon.length, att.urgent.length]).toEqual([3_000_000, 1, 1, 2]);
  });
});
