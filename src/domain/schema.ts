import { z } from "zod";
import { MAX_MONEY } from "./money";
import { isDayKey } from "./dates";

const id = z.uuid("Mã định danh không hợp lệ.");
const stamp = z.iso.datetime({ offset: true, error: "Thời gian không hợp lệ." });
const text = (max: number, label: string) =>
  z.string().trim().min(1, `Nhập ${label}.`).max(max, `${label[0].toUpperCase()}${label.slice(1)} tối đa ${max} ký tự.`);
const money = z
  .int("Số tiền phải là số nguyên đồng.")
  .min(-MAX_MONEY, "Số tiền vượt giới hạn 1.000 tỷ đồng.")
  .max(MAX_MONEY, "Số tiền vượt giới hạn 1.000 tỷ đồng.");
const positiveMoney = money.refine((n) => n > 0, "Số tiền phải lớn hơn 0.");
const day = z.string().refine(isDayKey, "Ngày không hợp lệ.");
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Tháng không hợp lệ.");

export const accountTypes = ["cash", "bank", "ewallet", "savings", "credit"] as const;
export const categoryTypes = ["expense", "income"] as const;
export const transactionTypes = ["expense", "income", "transfer", "adjustment"] as const;
export const frequencies = ["weekly", "monthly", "yearly"] as const;

export const accountSchema = z.object({
  id,
  name: text(80, "tên tài khoản"),
  type: z.enum(accountTypes),
  currency: z.literal("VND"),
  openingBalanceMinor: money,
  archived: z.boolean(),
  order: z.int(),
  createdAt: stamp,
  updatedAt: stamp,
});

export const categorySchema = z.object({
  id,
  type: z.enum(categoryTypes),
  name: text(60, "tên danh mục"),
  archived: z.boolean(),
});

export const transactionSchema = z
  .object({
    id,
    type: z.enum(transactionTypes),
    amountMinor: money,
    accountId: id.optional(),
    fromAccountId: id.optional(),
    toAccountId: id.optional(),
    categoryId: id.optional(),
    title: text(160, "nội dung"),
    merchant: z.string().max(120, "Cửa hàng tối đa 120 ký tự.").optional(),
    note: z.string().max(2000, "Ghi chú tối đa 2000 ký tự.").optional(),
    occurredAt: stamp,
    recurringRuleId: id.optional(),
    recurringOccurrence: z.string().max(80).optional(),
    dailyCloseKey: z.string().max(80).optional(),
    dailyCloseRole: z.enum(["expense", "income", "adjustment"]).optional(),
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: stamp.optional(),
  })
  .superRefine((t, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (t.type !== "adjustment" && t.amountMinor <= 0) issue("amountMinor", "Số tiền phải lớn hơn 0.");
    if (t.type === "transfer") {
      if (!t.fromAccountId) issue("fromAccountId", "Chọn ví chuyển đi.");
      if (!t.toAccountId) issue("toAccountId", "Chọn ví nhận.");
      if (t.fromAccountId && t.fromAccountId === t.toAccountId) issue("toAccountId", "Chọn hai ví khác nhau.");
    } else if (!t.accountId) issue("accountId", "Chọn tài khoản.");
  });

export const budgetSchema = z.object({
  id,
  name: text(80, "tên ngân sách"),
  categoryId: id.optional(),
  period: z.literal("monthly"),
  amountMinor: positiveMoney,
  startMonth: month,
  enabled: z.boolean(),
});

export const recurringSchema = z.object({
  id,
  transactionTemplate: z.object({
    type: z.enum(categoryTypes),
    amountMinor: positiveMoney,
    accountId: id,
    categoryId: id.optional(),
    title: text(160, "nội dung"),
  }),
  frequency: z.enum(frequencies),
  interval: z.int("Khoảng lặp phải là số nguyên.").min(1, "Khoảng lặp từ 1 đến 120.").max(120, "Khoảng lặp từ 1 đến 120."),
  nextDate: day,
  anchorDay: z.int().min(1).max(31).optional(),
  enabled: z.boolean(),
});

export const settingsSchema = z.object({
  theme: z.enum(["system", "light", "dark"]),
  privacy: z.boolean(),
  aiEnabled: z.boolean(),
  aiConsent: z.boolean(),
  firstDay: z.enum(["monday", "sunday"]),
  language: z.literal("vi"),
  currency: z.literal("VND"),
  lastAccountId: id.optional(),
});

export type Account = z.infer<typeof accountSchema>;
export type AccountType = Account["type"];
export type Category = z.infer<typeof categorySchema>;
export type CategoryType = Category["type"];
export type Transaction = z.infer<typeof transactionSchema>;
export type TransactionType = Transaction["type"];
export type Budget = z.infer<typeof budgetSchema>;
export type RecurringRule = z.infer<typeof recurringSchema>;
export type Frequency = RecurringRule["frequency"];
export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  theme: "system",
  privacy: false,
  aiEnabled: false,
  aiConsent: false,
  firstDay: "monday",
  language: "vi",
  currency: "VND",
};

/** Lỗi zod đầu tiên theo từng trường, để hiện cạnh ô nhập. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path.at(-1) ?? "form");
    errors[key] ??= issue.message;
  }
  return errors;
}

export const accountTypeLabels: Record<AccountType, string> = {
  cash: "Tiền mặt",
  bank: "Ngân hàng",
  ewallet: "Ví điện tử",
  savings: "Tiết kiệm",
  credit: "Tín dụng",
};
export const transactionTypeLabels: Record<TransactionType, string> = {
  expense: "Chi tiêu",
  income: "Thu nhập",
  transfer: "Chuyển tiền",
  adjustment: "Điều chỉnh",
};
export const frequencyLabels: Record<Frequency, string> = { weekly: "tuần", monthly: "tháng", yearly: "năm" };
