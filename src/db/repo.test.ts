import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { accountBalances } from "../domain/balance";
import { BackupError, csvCell, parseBackup, toCsv, type Backup } from "../domain/backup";
import type { Account } from "../domain/schema";
import { TuiNhoDb } from "./db";
import { createRepo } from "./repo";

let db: TuiNhoDb;
let repo: ReturnType<typeof createRepo>;
let cash: Account;
let bank: Account;
let count = 0;
const today = "2026-12-22";

beforeEach(async () => {
  db = new TuiNhoDb(`test-${++count}`);
  repo = createRepo(db, () => new Date("2026-12-22T20:00:00+07:00"));
  cash = await repo.saveAccount({ name: "Tiền mặt", type: "cash", balance: 500_000 });
  bank = await repo.saveAccount({ name: "Vietcombank", type: "bank", balance: 1_000_000 });
});

const spend = (amountMinor: number, over = {}) =>
  repo.saveTransaction({ type: "expense", amountMinor, accountId: cash.id, title: "Phở", occurredAt: "2026-12-22T12:00:00+07:00", ...over });
const balances = async () => accountBalances(await db.accounts.toArray(), await db.transactions.toArray());
const settings = () => db.settings.get("app");
const categoryId = async (name: string) => (await db.categories.toArray()).find((c) => c.name === name)!.id;

describe("khởi tạo", () => {
  it("có 13 danh mục chi và 3 danh mục thu", async () => {
    const all = await db.categories.toArray();
    expect([all.filter((c) => c.type === "expense").length, all.filter((c) => c.type === "income").length]).toEqual([13, 3]);
    expect(await settings()).toMatchObject({ aiEnabled: false, aiConsent: false, firstDay: "monday" });
  });
});

describe("giao dịch", () => {
  it("ghi cả loạt: một khoản hỏng thì không khoản nào được ghi", async () => {
    const one = { type: "expense" as const, amountMinor: 1000, accountId: cash.id, title: "a", occurredAt: "2026-12-22T12:00:00+07:00" };
    await expect(repo.saveTransactions([one, { ...one, accountId: "khong-co" }])).rejects.toThrow();
    expect(await db.transactions.count()).toBe(0);
    expect(await repo.saveTransactions([one, { ...one, type: "income", accountId: bank.id }])).toHaveLength(2);
    expect(await db.transactions.count()).toBe(2);
  });
  it("lưu chi tiêu mới thì nhớ tài khoản; thu nhập và sửa thì không", async () => {
    const t = await spend(45_000);
    expect((await settings())?.lastAccountId).toBe(cash.id);
    await repo.saveTransaction({ type: "income", amountMinor: 1, accountId: bank.id, title: "x", occurredAt: t.occurredAt });
    await repo.saveTransaction({ ...t, accountId: bank.id });
    expect((await settings())?.lastAccountId).toBe(cash.id);
  });
  it("xóa mềm và hoàn tác", async () => {
    const t = await spend(45_000);
    await repo.trashTransaction(t.id);
    expect((await balances()).get(cash.id)).toBe(500_000);
    await repo.restoreTransaction(t.id);
    expect(await db.transactions.get(t.id)).not.toHaveProperty("deletedAt");
    expect((await balances()).get(cash.id)).toBe(455_000);
  });
  it("ví lưu trữ: chặn giao dịch mới, cho sửa giao dịch cũ", async () => {
    const t = await spend(45_000);
    await repo.archiveAccount(cash.id, true);
    await expect(spend(1)).rejects.toThrow(/lưu trữ/);
    await expect(repo.saveTransaction({ ...t, amountMinor: 50_000 })).resolves.toMatchObject({ amountMinor: 50_000 });
    await repo.archiveAccount(bank.id, true);
    await expect(repo.saveTransaction({ ...t, accountId: bank.id })).rejects.toThrow(/lưu trữ/);
  });
  it("chặn danh mục sai loại", async () => {
    await expect(spend(1, { categoryId: await categoryId("Lương") })).rejects.toThrow(/cùng loại/);
  });
});

describe("tài khoản và danh mục", () => {
  it("sửa số dư hiện tại không đụng giao dịch", async () => {
    await spend(45_000);
    const before = await db.transactions.toArray();
    await repo.saveAccount({ id: cash.id, name: "Ví da", type: "cash", balance: 300_000 });
    expect((await balances()).get(cash.id)).toBe(300_000);
    expect((await db.accounts.get(cash.id))?.openingBalanceMinor).toBe(345_000);
    expect(await db.transactions.toArray()).toEqual(before);
  });
  it("đưa lên trên trong nhóm đang dùng", async () => {
    const momo = await repo.saveAccount({ name: "MoMo", type: "ewallet", balance: 0 });
    await repo.archiveAccount(bank.id, true);
    await repo.moveAccountUp(momo.id);
    const order = (await db.accounts.toArray()).sort((a, b) => a.order - b.order).map((a) => a.name);
    expect(order).toEqual(["MoMo", "Tiền mặt", "Vietcombank"]);
  });
  it("đổi loại danh mục chỉ khi chưa được dùng", async () => {
    const id = await categoryId("Cà phê");
    await repo.saveCategory({ id, name: "Cà phê", type: "income" });
    await repo.saveCategory({ id, name: "Cà phê", type: "expense" });
    await repo.saveBudget({ name: "CF", categoryId: id, amountMinor: 1, startMonth: "2026-12", enabled: true });
    await expect(repo.saveCategory({ id, name: "Cà phê", type: "income" })).rejects.toThrow(/đã được dùng/);
    await expect(repo.saveCategory({ id, name: "Trà sữa", type: "expense" })).resolves.toMatchObject({ name: "Trà sữa" });
    await expect(repo.saveCategory({ name: "ăn uống", type: "expense" })).rejects.toThrow(/Đã có/);
  });
});

describe("định kỳ", () => {
  const add = (nextDate: string) =>
    repo.saveRecurring({ transactionTemplate: { type: "expense", amountMinor: 3_000_000, accountId: bank.id, title: "Tiền nhà" }, frequency: "monthly", interval: 1, nextDate, enabled: true });
  it("ghi đúng một lần khi bấm hai lần liền", async () => {
    const rule = await add("2026-11-30");
    const results = await Promise.allSettled([repo.confirmRecurring(rule.id, "2026-11-30", today), repo.confirmRecurring(rule.id, "2026-11-30", today)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [t] = await db.transactions.toArray();
    expect(t).toMatchObject({ occurredAt: "2026-11-30T12:00:00+07:00", recurringRuleId: rule.id, recurringOccurrence: `${rule.id}:2026-11-30` });
    expect((await db.recurring.get(rule.id))?.nextDate).toBe("2026-12-30");
  });
  it("không ghi trùng khi dời ngày về kỳ đã ghi; xóa lịch giữ giao dịch", async () => {
    const rule = await add("2026-11-30");
    const t = await repo.confirmRecurring(rule.id, "2026-11-30", today);
    await repo.trashTransaction(t.id);
    await repo.saveRecurring({ ...rule, nextDate: "2026-11-30" });
    await expect(repo.confirmRecurring(rule.id, "2026-11-30", today)).rejects.toThrow(/Thùng rác/);
    await repo.deleteRecurring(rule.id);
    expect(await db.transactions.count()).toBe(1);
  });
  it("ví đã lưu trữ thì không ghi và không dời lịch", async () => {
    const rule = await add("2026-12-01");
    await repo.archiveAccount(bank.id, true);
    await expect(repo.confirmRecurring(rule.id, "2026-12-01", today)).rejects.toThrow(/lưu trữ/);
    expect((await db.recurring.get(rule.id))?.nextDate).toBe("2026-12-01");
  });
});

describe("chốt sổ", () => {
  const entries = (a: number, b: number, expenseMinor = 0) => [
    { accountId: cash.id, endingBalanceMinor: a, expenseMinor },
    { accountId: bank.id, endingBalanceMinor: b, expenseMinor: 0 },
  ];
  it("chốt lại nhiều lần không nhân đôi", async () => {
    await repo.closeDay(today, entries(700_000, 1_000_000, 50_000));
    await repo.closeDay(today, entries(650_000, 990_000, 20_000));
    expect((await balances()).get(cash.id)).toBe(650_000);
    expect((await balances()).get(bank.id)).toBe(990_000);
    const rows = await db.transactions.toArray();
    expect(rows.map((r) => [r.type, r.amountMinor]).sort()).toEqual([["adjustment", -10_000], ["expense", 20_000], ["income", 170_000]]);
  });
  it("thiếu ví thì không ghi gì", async () => {
    await repo.closeDay(today, entries(700_000, 1_000_000));
    await expect(repo.closeDay(today, entries(1, 1).slice(0, 1))).rejects.toThrow(/Nhập đủ/);
    expect((await balances()).get(cash.id)).toBe(700_000);
  });
});

describe("cài đặt", () => {
  it("tắt AI thì thu lại đồng ý", async () => {
    await repo.updateSettings({ aiEnabled: true, aiConsent: true });
    expect(await settings()).toMatchObject({ aiConsent: true });
    await repo.updateSettings({ aiEnabled: false });
    expect(await settings()).toMatchObject({ aiEnabled: false, aiConsent: false });
  });
});

describe("sao lưu", () => {
  async function sample(): Promise<Backup> {
    await spend(45_000, { categoryId: await categoryId("Ăn uống") });
    await repo.saveBudget({ name: "Ăn", categoryId: await categoryId("Ăn uống"), amountMinor: 9, startMonth: "2026-12", enabled: true });
    await repo.saveRecurring({ transactionTemplate: { type: "income", amountMinor: 1, accountId: bank.id, title: "Lương", categoryId: await categoryId("Lương") }, frequency: "monthly", interval: 1, nextDate: today, enabled: true });
    await repo.updateSettings({ aiEnabled: true, aiConsent: true });
    return repo.exportAll();
  }
  it("xuất rồi khôi phục giữ nguyên dữ liệu, trừ đồng ý AI", async () => {
    const backup = await sample();
    const other = createRepo(new TuiNhoDb(`test-${++count}`));
    await other.replaceAll(parseBackup(JSON.stringify(backup)));
    const again = await other.exportAll();
    const key = (b: Backup) => ({ ...b, exportedAt: "", settings: { ...b.settings, aiConsent: false } });
    for (const table of ["accounts", "categories", "transactions", "budgets", "recurring"] as const) {
      const sort = (b: Backup) => [...key(b)[table]].sort((x, y) => x.id.localeCompare(y.id));
      expect(sort(again)).toEqual(sort(backup));
    }
    expect(again.settings).toEqual({ ...backup.settings, aiConsent: false });
  });
  it.each<[string, (b: Backup) => void]>([
    ["trùng ID", (b) => b.accounts.push(b.accounts[0])],
    ["thiếu tài khoản", (b) => (b.transactions[0].accountId = crypto.randomUUID())],
    ["danh mục sai loại", (b) => (b.transactions[0].categoryId = b.categories.find((c) => c.type === "income")!.id)],
    ["ngân sách theo danh mục thu", (b) => (b.budgets[0].categoryId = b.categories.find((c) => c.type === "income")!.id)],
    ["lịch thiếu tài khoản", (b) => (b.recurring[0].transactionTemplate.accountId = crypto.randomUUID())],
    ["lịch sai danh mục", (b) => (b.recurring[0].transactionTemplate.categoryId = b.categories.find((c) => c.type === "expense")!.id)],
    ["số tiền lẻ", (b) => (b.transactions[0].amountMinor = 0.5)],
    ["sai phiên bản", (b) => ((b as { schemaVersion: number }).schemaVersion = 2)],
  ])("từ chối tệp %s", async (_name, corrupt) => {
    const backup = await sample();
    corrupt(backup);
    expect(() => parseBackup(JSON.stringify(backup))).toThrow(BackupError);
  });
  it("từ chối tệp không phải JSON", () => expect(() => parseBackup("{")).toThrow(/JSON/));

  it("CSV có BOM, CRLF và chặn công thức", async () => {
    const t = await spend(45_000, { title: "=SUM(A1)", note: 'a "b", c' });
    await repo.trashTransaction((await spend(1)).id);
    await repo.saveTransaction({ type: "transfer", amountMinor: 5, fromAccountId: cash.id, toAccountId: bank.id, title: "Rút", occurredAt: t.occurredAt });
    const csv = toCsv(await db.transactions.toArray(), await db.accounts.toArray(), await db.categories.toArray());
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("\uFEFFNgày,Loại,Nội dung,Số tiền (VND),Tài khoản,Tài khoản nhận,Danh mục,Ghi chú");
    expect(lines).toContain(`22/12/2026 12:00,Chi tiêu,'=SUM(A1),45000,Tiền mặt,,,"a ""b"", c"`);
    expect(lines).toContain("22/12/2026 12:00,Chuyển tiền,Rút,5,Tiền mặt,Vietcombank,,");
    expect(lines).toHaveLength(4);
    expect(["=1", "+1", "@a", "-5", "\ta", "\ra", "a=1"].map((c) => csvCell(c)[0])).toEqual(["'", "'", "'", "'", "'", '"', "a"]);
  });
});
