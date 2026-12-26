import { useLiveQuery } from "dexie-react-hooks";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { db } from "@/db/db";
import { byOrder, repo } from "@/db/repo";
import { accountBalances } from "@/domain/balance";
import { dayKey, type DayKey } from "@/domain/dates";
import { defaultSettings, type Account, type Budget, type Category, type Debt, type RecurringRule, type Settings, type Transaction } from "@/domain/schema";
import { sortNewest } from "@/domain/transactions";

type Data = {
  ready: boolean;
  today: DayKey;
  settings: Settings;
  /** Che số tiền. Mặc định che cho tới khi đọc xong cài đặt. */
  masked: boolean;
  accounts: Account[];
  activeAccounts: Account[];
  categories: Category[];
  /** Chưa xóa mềm, mới nhất trước. */
  transactions: Transaction[];
  trash: Transaction[];
  budgets: Budget[];
  recurring: RecurringRule[];
  debts: Debt[];
  balances: ReadonlyMap<string, number>;
  accountById: ReadonlyMap<string, Account>;
  categoryById: ReadonlyMap<string, Category>;
  debtById: ReadonlyMap<string, Debt>;
};

const DataContext = createContext<Data | null>(null);
export function useData(): Data {
  const data = useContext(DataContext);
  if (!data) throw new Error("useData phải nằm trong DataProvider");
  return data;
}
export const useMasked = () => useData().masked;

const byId = <T extends { id: string }>(items: readonly T[]) => new Map(items.map((i) => [i.id, i]));

/** Ngày hôm nay, tự đổi khi qua nửa đêm hoặc khi mở lại app. */
function useToday(): DayKey {
  const [today, setToday] = useState(() => dayKey());
  useEffect(() => {
    const tick = () => setToday(dayKey());
    const timer = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return today;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const today = useToday();
  const settingsRow = useLiveQuery(() => db.settings.get("app").then((row) => row ?? null));
  const accountRows = useLiveQuery(() => db.accounts.toArray());
  const categories = useLiveQuery(() => db.categories.toArray());
  const transactionRows = useLiveQuery(() => db.transactions.toArray());
  const budgets = useLiveQuery(() => db.budgets.toArray());
  const recurring = useLiveQuery(() => db.recurring.toArray());
  const debts = useLiveQuery(() => db.debts.toArray());

  const settings = useMemo(() => ({ ...defaultSettings, ...settingsRow }), [settingsRow]);
  const accounts = useMemo(() => (accountRows ?? []).toSorted(byOrder), [accountRows]);
  const history = useMemo(() => {
    const rows = transactionRows ?? [];
    return {
      transactions: sortNewest(rows.filter((t) => !t.deletedAt)),
      trash: rows.filter((t) => t.deletedAt).sort((a, b) => Date.parse(b.deletedAt!) - Date.parse(a.deletedAt!)),
    };
  }, [transactionRows]);
  const balances = useMemo(() => accountBalances(accounts, history.transactions), [accounts, history]);

  const value = useMemo<Data>(
    () => ({
      ready: Boolean(settingsRow !== undefined && accountRows && categories && transactionRows && budgets && recurring && debts),
      today,
      settings,
      masked: settingsRow ? settings.privacy : true,
      accounts,
      activeAccounts: accounts.filter((a) => !a.archived),
      categories: categories ?? [],
      ...history,
      budgets: (budgets ?? []).toSorted((a, b) => a.name.localeCompare(b.name, "vi")),
      recurring: (recurring ?? []).toSorted((a, b) => a.nextDate.localeCompare(b.nextDate)),
      debts: (debts ?? []).toSorted((a, b) => a.name.localeCompare(b.name, "vi")),
      balances,
      accountById: byId(accounts),
      categoryById: byId(categories ?? []),
      debtById: byId(debts ?? []),
    }),
    [settingsRow, accountRows, categories, transactionRows, budgets, recurring, debts, today, settings, accounts, history, balances],
  );
  useTheme(settingsRow ? settings.theme : undefined);
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

/** Đổi theme ở thẻ html và nhớ lại cho lần mở sau (theme.js đọc trước khi vẽ). */
function useTheme(theme: Settings["theme"] | undefined) {
  useLayoutEffect(() => {
    if (!theme) return;
    try {
      localStorage.setItem("tui-nho-theme", theme);
    } catch {
      /* bộ nhớ bị chặn */
    }
    const query = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && query.matches);
      document.documentElement.classList.toggle("dark", dark);
      const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
      window.dispatchEvent(new CustomEvent("tui-nho-theme", { detail: { dark, bg } }));
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [theme]);
}

export const togglePrivacy = (settings: Settings) => repo.updateSettings({ privacy: !settings.privacy });
