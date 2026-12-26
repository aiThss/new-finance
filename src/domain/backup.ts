import { z } from "zod";
import { accountBalances } from "./balance";
import { dayOf, formatDay, timeOf } from "./dates";
import {
  accountSchema,
  budgetSchema,
  categorySchema,
  debtSchema,
  recurringSchema,
  settingsSchema,
  transactionSchema,
  transactionTypeLabels,
  type Account,
  type Category,
  type Transaction,
} from "./schema";

export const MAX_BACKUP_BYTES = 30 * 1024 * 1024;
export const RESTORE_PHRASE = "THAY THẾ";

export const backupSchema = z.object({
  schemaVersion: z.literal(1, "Tệp này thuộc phiên bản dữ liệu không được hỗ trợ."),
  exportedAt: z.iso.datetime({ offset: true }),
  accounts: z.array(accountSchema),
  categories: z.array(categorySchema),
  transactions: z.array(transactionSchema),
  budgets: z.array(budgetSchema),
  recurring: z.array(recurringSchema),
  debts: z.array(debtSchema).optional().default([]),
  settings: settingsSchema,
});
export type Backup = z.infer<typeof backupSchema>;

export class BackupError extends Error {}

const TABLES = {
  accounts: "tài khoản",
  categories: "danh mục",
  transactions: "giao dịch",
  budgets: "ngân sách",
  recurring: "lịch định kỳ",
  debts: "khoản nợ",
} as const;

/** Đọc và kiểm tra toàn bộ tệp sao lưu: cấu trúc, ID trùng, tham chiếu giữa các bảng. */
export function parseBackup(text: string): Backup {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new BackupError("Tệp không phải JSON hợp lệ.");
  }
  const parsed = backupSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const [table, index] = issue.path;
    const label = TABLES[table as keyof typeof TABLES];
    const where = label ? ` (${label}${typeof index === "number" ? ` thứ ${index + 1}` : ""})` : "";
    throw new BackupError(`Tệp sao lưu không hợp lệ${where}: ${issue.message}`);
  }
  const backup = parsed.data;

  for (const table of Object.keys(TABLES) as (keyof typeof TABLES)[]) {
    const seen = new Set<string>();
    for (const { id } of backup[table]) {
      if (seen.has(id)) throw new BackupError(`Tệp có ${TABLES[table]} bị trùng mã.`);
      seen.add(id);
    }
  }

  const accounts = new Set(backup.accounts.map((a) => a.id));
  const categories = new Map(backup.categories.map((c) => [c.id, c.type]));
  const debts = new Set(backup.debts.map((d) => d.id));
  for (const t of backup.transactions) {
    const refs = t.type === "transfer" ? [t.fromAccountId, t.toAccountId] : [t.accountId];
    if (refs.some((id) => !id || !accounts.has(id))) throw new BackupError(`Giao dịch "${t.title}" trỏ tới tài khoản không tồn tại.`);
    if (t.categoryId && categories.get(t.categoryId) !== t.type) throw new BackupError(`Giao dịch "${t.title}" có danh mục không tồn tại hoặc sai loại.`);
    if (t.debtId && !debts.has(t.debtId)) throw new BackupError(`Giao dịch "${t.title}" trỏ tới khoản nợ không tồn tại.`);
  }
  for (const { transactionTemplate: t } of backup.recurring) {
    if (!accounts.has(t.accountId)) throw new BackupError(`Lịch định kỳ "${t.title}" trỏ tới tài khoản không tồn tại.`);
    if (t.categoryId && categories.get(t.categoryId) !== t.type) throw new BackupError(`Lịch định kỳ "${t.title}" có danh mục không tồn tại hoặc sai loại.`);
  }
  for (const b of backup.budgets) {
    if (b.categoryId && categories.get(b.categoryId) !== "expense") throw new BackupError(`Ngân sách "${b.name}" phải trỏ tới một danh mục chi tiêu.`);
  }
  for (const d of backup.debts) {
    if (d.payFromAccountId && !accounts.has(d.payFromAccountId)) throw new BackupError(`Khoản nợ "${d.name}" trỏ tới ví thanh toán không tồn tại.`);
    if (d.linkedAccountId && !accounts.has(d.linkedAccountId)) throw new BackupError(`Khoản nợ "${d.name}" trỏ tới ví liên kết không tồn tại.`);
    if (d.categoryId && categories.get(d.categoryId) !== "expense") throw new BackupError(`Khoản nợ "${d.name}" phải trỏ tới một danh mục chi tiêu.`);
  }
  try {
    accountBalances(backup.accounts, backup.transactions);
  } catch {
    throw new BackupError("Tổng số tiền trong tệp vượt giới hạn tính toán an toàn.");
  }
  const { lastAccountId, ...settings } = backup.settings;
  return {
    ...backup,
    settings: { ...settings, ...(lastAccountId && accounts.has(lastAccountId) ? { lastAccountId } : {}), aiConsent: false },
  };
}

/** Ô CSV: chặn công thức (=, +, @, -, tab, CR) rồi mới bọc nháy kép khi cần. */
export function csvCell(value: string | number | undefined): string {
  let cell = String(value ?? "");
  if (/^[=+@\-\t\r]/.test(cell)) cell = `'${cell}`;
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

export function toCsv(transactions: readonly Transaction[], accounts: readonly Account[], categories: readonly Category[]): string {
  const account = new Map(accounts.map((a) => [a.id, a.name]));
  const category = new Map(categories.map((c) => [c.id, c.name]));
  const name = (map: Map<string, string>, id?: string) => (id ? map.get(id) : undefined);
  const rows = transactions
    .filter((t) => !t.deletedAt)
    .map((t) => [
      `${formatDay(dayOf(t.occurredAt))} ${timeOf(t.occurredAt)}`,
      transactionTypeLabels[t.type],
      t.title,
      t.amountMinor,
      name(account, t.type === "transfer" ? t.fromAccountId : t.accountId),
      t.type === "transfer" ? name(account, t.toAccountId) : undefined,
      name(category, t.categoryId),
      t.note,
    ]);
  const header = ["Ngày", "Loại", "Nội dung", "Số tiền (VND)", "Tài khoản", "Tài khoản nhận", "Danh mục", "Ghi chú"];
  return "\uFEFF" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
