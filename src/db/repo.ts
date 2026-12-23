import { accountBalances, openingForDesiredBalance } from "../domain/balance";
import type { Backup } from "../domain/backup";
import { buildClose, type CloseEntry } from "../domain/daily-close";
import { composeIso, localIso, type DayKey } from "../domain/dates";
import { anchorFor, confirmProblem, nextOccurrence, occurrenceKey } from "../domain/recurring";
import {
  accountSchema,
  budgetSchema,
  categorySchema,
  defaultSettings,
  recurringSchema,
  settingsSchema,
  transactionSchema,
  type Account,
  type Budget,
  type Category,
  type RecurringRule,
  type Settings,
  type Transaction,
} from "../domain/schema";
import { db as appDb, type TuiNhoDb } from "./db";

/** Lỗi có lời giải thích cho người dùng. */
export class RepoError extends Error {}

/** Bỏ khóa undefined và chuỗi rỗng tùy chọn, để CSDL và tệp sao lưu không có trường thừa. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== "")) as T;
}

export type TransactionDraft = Omit<Transaction, "id" | "createdAt" | "updatedAt" | "deletedAt"> & { id?: string };
export type AccountDraft = Pick<Account, "name" | "type"> & { id?: string; balance: number };

export function createRepo(db: TuiNhoDb, clock: () => Date = () => new Date()) {
  const now = () => localIso(clock());
  const newId = () => crypto.randomUUID();

  async function assertRefs(next: Transaction, previous?: Transaction) {
    const refs = next.type === "transfer" ? [next.fromAccountId!, next.toAccountId!] : [next.accountId!];
    const known = previous ? [previous.accountId, previous.fromAccountId, previous.toAccountId] : [];
    for (const id of refs) {
      const account = await db.accounts.get(id);
      if (!account) throw new RepoError("Tài khoản không còn tồn tại.");
      // Giao dịch cũ được giữ tài khoản đã lưu trữ; giao dịch mới thì không.
      if (account.archived && !known.includes(id)) throw new RepoError(`${account.name} đã lưu trữ. Chọn tài khoản đang dùng.`);
    }
    if (next.categoryId) {
      const category = await db.categories.get(next.categoryId);
      if (!category) throw new RepoError("Danh mục không còn tồn tại.");
      if (category.type !== next.type) throw new RepoError("Danh mục không cùng loại với giao dịch.");
    }
  }

  const repo = {
    async saveTransaction(draft: TransactionDraft): Promise<Transaction> {
      return db.transaction("rw", db.transactions, db.accounts, db.categories, db.settings, async () => {
        const previous = draft.id ? await db.transactions.get(draft.id) : undefined;
        if (draft.id && !previous) throw new RepoError("Giao dịch không còn tồn tại.");
        const next = transactionSchema.parse(
          compact({
            // Liên kết với lịch định kỳ và lần chốt sổ không mất khi sửa giao dịch.
            recurringRuleId: previous?.recurringRuleId,
            recurringOccurrence: previous?.recurringOccurrence,
            dailyCloseKey: previous?.dailyCloseKey,
            dailyCloseRole: previous?.dailyCloseRole,
            ...draft,
            id: previous?.id ?? newId(),
            createdAt: previous?.createdAt ?? now(),
            updatedAt: now(),
            deletedAt: previous?.deletedAt,
          }),
        );
        await assertRefs(next, previous);
        await db.transactions.put(next);
        if (!previous && next.type === "expense") await db.settings.update("app", { lastAccountId: next.accountId });
        return next;
      });
    },

    /** Ghi nhiều khoản mới một lượt: hỏng một khoản thì không khoản nào được ghi. */
    async saveTransactions(drafts: readonly TransactionDraft[]): Promise<Transaction[]> {
      return db.transaction("rw", db.transactions, db.accounts, db.categories, db.settings, async () => {
        const saved: Transaction[] = [];
        for (const draft of drafts) saved.push(await repo.saveTransaction(draft));
        return saved;
      });
    },

    async trashTransaction(id: string) {
      if (!(await db.transactions.update(id, { deletedAt: now(), updatedAt: now() }))) throw new RepoError("Giao dịch không còn tồn tại.");
    },

    async restoreTransaction(id: string) {
      if (!(await db.transactions.update(id, { deletedAt: undefined, updatedAt: now() }))) throw new RepoError("Giao dịch không còn tồn tại.");
    },

    /** Tạo mới: `balance` là số dư đầu kỳ. Sửa: `balance` là số dư hiện tại mong muốn. */
    async saveAccount(draft: AccountDraft): Promise<Account> {
      return db.transaction("rw", db.accounts, db.transactions, async () => {
        const accounts = await db.accounts.toArray();
        const previous = accounts.find((a) => a.id === draft.id);
        if (draft.id && !previous) throw new RepoError("Tài khoản không còn tồn tại.");
        let opening = draft.balance;
        if (previous) {
          const actual = accountBalances([previous], await db.transactions.toArray()).get(previous.id)!;
          opening = openingForDesiredBalance(previous.openingBalanceMinor, draft.balance, actual);
        }
        const next = accountSchema.parse({
          id: previous?.id ?? newId(),
          name: draft.name,
          type: draft.type,
          currency: "VND",
          openingBalanceMinor: opening,
          archived: previous?.archived ?? false,
          order: previous?.order ?? Math.max(-1, ...accounts.map((a) => a.order)) + 1,
          createdAt: previous?.createdAt ?? now(),
          updatedAt: now(),
        });
        await db.accounts.put(next);
        return next;
      });
    },

    async archiveAccount(id: string, archived: boolean) {
      await db.accounts.update(id, { archived, updatedAt: now() });
    },

    /** Đưa tài khoản lên trên tài khoản liền trước trong cùng nhóm (đang dùng / đã lưu trữ). */
    async moveAccountUp(id: string) {
      await db.transaction("rw", db.accounts, async () => {
        const accounts = (await db.accounts.toArray()).sort(byOrder);
        const target = accounts.find((a) => a.id === id);
        if (!target) return;
        const siblings = accounts.filter((a) => a.archived === target.archived);
        const above = siblings[siblings.indexOf(target) - 1];
        if (!above) return;
        accounts.splice(accounts.indexOf(target), 1);
        accounts.splice(accounts.indexOf(above), 0, target);
        // Đánh số lại cả dãy, nên thứ tự trùng nhau từ bản sao lưu cũ cũng được sửa.
        await Promise.all(accounts.map((a, order) => (a.order === order ? 0 : db.accounts.update(a.id, { order, updatedAt: now() }))));
      });
    },

    async saveCategory(draft: Pick<Category, "name" | "type"> & { id?: string }): Promise<Category> {
      return db.transaction("rw", db.categories, db.transactions, db.recurring, db.budgets, async () => {
        const previous = draft.id ? await db.categories.get(draft.id) : undefined;
        if (draft.id && !previous) throw new RepoError("Danh mục không còn tồn tại.");
        const next = categorySchema.parse({ id: previous?.id ?? newId(), name: draft.name, type: draft.type, archived: previous?.archived ?? false });
        const same = await db.categories.filter((c) => c.id !== next.id && c.type === next.type && sameName(c.name, next.name)).first();
        if (same) throw new RepoError(`Đã có danh mục "${same.name}"${same.archived ? " (đang lưu trữ)" : ""}.`);
        if (previous && previous.type !== next.type && (await repo.categoryInUse(previous.id))) {
          throw new RepoError("Danh mục đã được dùng nên không đổi loại được. Hãy tạo danh mục mới.");
        }
        await db.categories.put(next);
        return next;
      });
    },

    async categoryInUse(id: string): Promise<boolean> {
      return (
        (await db.transactions.where("categoryId").equals(id).count()) > 0 ||
        (await db.recurring.filter((r) => r.transactionTemplate.categoryId === id).count()) > 0 ||
        (await db.budgets.filter((b) => b.categoryId === id).count()) > 0
      );
    },

    async archiveCategory(id: string, archived: boolean) {
      await db.categories.update(id, { archived });
    },

    async saveBudget(draft: Omit<Budget, "id" | "period"> & { id?: string }): Promise<Budget> {
      return db.transaction("rw", db.budgets, db.categories, async () => {
        const next = budgetSchema.parse(compact({ ...draft, id: draft.id ?? newId(), period: "monthly" as const }));
        if (next.categoryId && (await db.categories.get(next.categoryId))?.type !== "expense") {
          throw new RepoError("Ngân sách chỉ áp dụng cho danh mục chi tiêu.");
        }
        await db.budgets.put(next);
        return next;
      });
    },
    async deleteBudget(id: string) {
      await db.budgets.delete(id);
    },

    async saveRecurring(draft: Omit<RecurringRule, "id" | "anchorDay"> & { id?: string }): Promise<RecurringRule> {
      return db.transaction("rw", db.recurring, db.accounts, db.categories, async () => {
        const previous = draft.id ? await db.recurring.get(draft.id) : undefined;
        const next = recurringSchema.parse({
          ...draft,
          transactionTemplate: compact(draft.transactionTemplate),
          id: previous?.id ?? newId(),
          anchorDay: anchorFor(draft.nextDate, previous),
        });
        const account = await db.accounts.get(next.transactionTemplate.accountId);
        if (!account || account.archived) throw new RepoError("Chọn một tài khoản đang dùng.");
        const { categoryId, type } = next.transactionTemplate;
        if (categoryId && (await db.categories.get(categoryId))?.type !== type) throw new RepoError("Danh mục không cùng loại với lịch.");
        await db.recurring.put(next);
        return next;
      });
    },
    async toggleRecurring(id: string, enabled: boolean) {
      await db.recurring.update(id, { enabled });
    },
    async deleteRecurring(id: string) {
      await db.recurring.delete(id);
    },

    /** Ghi một kỳ đã đến hạn và dời lịch sang kỳ sau, trong một transaction nguyên tử. */
    async confirmRecurring(ruleId: string, date: DayKey, today: DayKey): Promise<Transaction> {
      return db.transaction("rw", db.recurring, db.transactions, db.accounts, db.categories, async () => {
        const rule = await db.recurring.get(ruleId);
        const key = occurrenceKey(ruleId, date);
        const problem = confirmProblem(rule, date, today, await db.transactions.where("recurringOccurrence").equals(key).first());
        if (problem || !rule) throw new RepoError(problem ?? "Lịch này không còn tồn tại.");
        const next = transactionSchema.parse({
          ...rule.transactionTemplate,
          id: newId(),
          occurredAt: composeIso(date, "12:00:00"),
          recurringRuleId: ruleId,
          recurringOccurrence: key,
          createdAt: now(),
          updatedAt: now(),
        });
        await assertRefs(next);
        await db.transactions.add(next);
        await db.recurring.update(ruleId, { nextDate: nextOccurrence(rule), anchorDay: rule.anchorDay ?? Number(date.slice(8, 10)) });
        return next;
      });
    },

    /** Chốt sổ: thay toàn bộ dòng chốt cũ của ngày bằng dòng mới, trong một transaction nguyên tử. */
    async closeDay(day: DayKey, entries: readonly CloseEntry[]): Promise<Transaction[]> {
      return db.transaction("rw", db.transactions, db.accounts, db.categories, async () => {
        const rows = buildClose({
          day,
          entries,
          accounts: await db.accounts.toArray(),
          categories: await db.categories.toArray(),
          transactions: await db.transactions.toArray(),
          now: now(),
          newId,
        }).map((row) => transactionSchema.parse(row));
        await db.transactions.where("dailyCloseKey").startsWith(`${day}:`).delete();
        await db.transactions.bulkAdd(rows);
        return rows;
      });
    },

    async updateSettings(patch: Partial<Settings>) {
      await db.transaction("rw", db.settings, async () => {
        const { key: _key, ...current } = (await db.settings.get("app")) ?? { key: "app" as const, ...defaultSettings };
        const next = settingsSchema.parse(compact({ ...current, ...patch }));
        if (!next.aiEnabled) next.aiConsent = false;
        await db.settings.put({ key: "app", ...next });
      });
    },

    async exportAll(): Promise<Backup> {
      return db.transaction("r", db.tables, async () => {
        const { key: _key, ...settings } = (await db.settings.get("app")) ?? { key: "app" as const, ...defaultSettings };
        return {
          schemaVersion: 1,
          exportedAt: now(),
          accounts: await db.accounts.toArray(),
          categories: await db.categories.toArray(),
          transactions: await db.transactions.toArray(),
          budgets: await db.budgets.toArray(),
          recurring: await db.recurring.toArray(),
          settings,
        };
      });
    },

    /** Ghi đè toàn bộ dữ liệu. `backup` phải đi qua parseBackup trước. */
    async replaceAll(backup: Backup) {
      await db.transaction("rw", db.tables, async () => {
        await Promise.all(db.tables.map((t) => t.clear()));
        await db.accounts.bulkAdd(backup.accounts);
        await db.categories.bulkAdd(backup.categories);
        await db.transactions.bulkAdd(backup.transactions);
        await db.budgets.bulkAdd(backup.budgets);
        await db.recurring.bulkAdd(backup.recurring);
        await db.settings.add({ key: "app", ...backup.settings, aiConsent: false });
      });
    },
  };
  return repo;
}

export const byOrder = (a: Account, b: Account): number => a.order - b.order || a.createdAt.localeCompare(b.createdAt);
const sameName = (a: string, b: string) => a.normalize("NFC").toLocaleLowerCase("vi") === b.normalize("NFC").toLocaleLowerCase("vi");

export const repo = createRepo(appDb);
