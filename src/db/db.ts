import Dexie, { type Table } from "dexie";
import { defaultSettings, type Account, type Budget, type Category, type Debt, type RecurringRule, type Settings, type Transaction } from "../domain/schema";

export type SettingsRow = Settings & { key: "app" };

export class TuiNhoDb extends Dexie {
  accounts!: Table<Account, string>;
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  budgets!: Table<Budget, string>;
  recurring!: Table<RecurringRule, string>;
  debts!: Table<Debt, string>;
  settings!: Table<SettingsRow, string>;

  constructor(name = "tui-nho") {
    super(name);
    this.version(1).stores({
      accounts: "id",
      categories: "id",
      transactions: "id, categoryId, recurringOccurrence, dailyCloseKey",
      budgets: "id",
      recurring: "id",
      settings: "key",
    });
    this.version(2).stores({
      accounts: "id",
      categories: "id",
      transactions: "id, categoryId, recurringOccurrence, dailyCloseKey, debtId",
      budgets: "id",
      recurring: "id",
      debts: "id",
      settings: "key",
    });
    // Lần mở đầu tiên: 16 danh mục mặc định và cài đặt gốc, trong đúng transaction tạo CSDL.
    this.on("populate", (tx) => {
      void tx.table("categories").bulkAdd(seedCategories());
      void tx.table("settings").add({ key: "app", ...defaultSettings });
    });
  }
}

export const SEED = {
  expense: ["Ăn uống", "Cà phê", "Di chuyển", "Mua sắm", "Gia đình", "Tiền nhà", "Điện nước", "Giải trí", "Sức khỏe", "Học tập", "Quà tặng", "Du lịch", "Khác"],
  income: ["Lương", "Thưởng", "Thu nhập khác"],
} as const;

export function seedCategories(): Category[] {
  return (["expense", "income"] as const).flatMap((type) =>
    SEED[type].map((name) => ({ id: crypto.randomUUID(), type, name, archived: false })),
  );
}

export const db = new TuiNhoDb();
