import { dayOf, monthEnd, monthStart, weekRange, type DayKey, type FirstDay } from "./dates";
import type { Category, CategoryType, Transaction, TransactionType } from "./schema";

/** Mới nhất trước. Ngày xếp trước để nhóm theo ngày luôn liền mạch, kể cả khi lệch múi giờ. */
export function sortNewest(transactions: readonly Transaction[]): Transaction[] {
  return transactions
    .map((t) => ({ t, day: dayOf(t.occurredAt), at: Date.parse(t.occurredAt), created: Date.parse(t.createdAt) }))
    .sort((a, b) => (a.day === b.day ? b.at - a.at || b.created - a.created : a.day < b.day ? 1 : -1))
    .map(({ t }) => t);
}

export type Filters = {
  query: string;
  type: TransactionType | "all";
  accountId: string;
  categoryId: string;
  from: DayKey | "";
  to: DayKey | "";
};
export const emptyFilters: Filters = { query: "", type: "all", accountId: "", categoryId: "", from: "", to: "" };

// Tiếng Việt không có quy tắc hoa thường riêng, nên dùng bản thường: toLocaleLowerCase chậm hơn hàng chục lần.
const lower = (s: string) => s.normalize("NFC").toLowerCase();

export const stripMarks = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFC");

/** Chữ dùng để tìm của mỗi giao dịch, tính một lần. Giao dịch được sửa là một đối tượng mới. */
const haystacks = new WeakMap<Transaction, { marked: string; plain: string }>();
function haystack(t: Transaction) {
  let text = haystacks.get(t);
  if (!text) {
    const marked = lower([t.title, t.merchant ?? "", t.note ?? ""].join("\n"));
    haystacks.set(t, (text = { marked, plain: stripMarks(marked) }));
  }
  return text;
}

/** Gõ không dấu ("ca phe") vẫn tìm ra "Cà phê"; gõ có dấu thì khớp đúng dấu. */
export function queryMatcher(query: string): (t: Transaction) => boolean {
  const needle = lower(query.trim());
  if (!needle) return () => true;
  const plain = stripMarks(needle) === needle;
  return (t) => haystack(t)[plain ? "plain" : "marked"].includes(needle);
}

export function filterTransactions(transactions: readonly Transaction[], filters: Filters): Transaction[] {
  const matches = queryMatcher(filters.query);
  return transactions.filter((t) => {
    if (t.deletedAt) return false;
    if (filters.type !== "all" && t.type !== filters.type) return false;
    if (filters.accountId && ![t.accountId, t.fromAccountId, t.toAccountId].includes(filters.accountId)) return false;
    if (filters.categoryId && t.categoryId !== filters.categoryId) return false;
    const day = dayOf(t.occurredAt);
    if (filters.from && day < filters.from) return false;
    if (filters.to && day > filters.to) return false;
    return matches(t);
  });
}

export type QuickRange = "today" | "week" | "month" | "all";
export function quickRange(range: QuickRange, today: DayKey, firstDay: FirstDay): { from: DayKey | ""; to: DayKey | "" } {
  if (range === "today") return { from: today, to: today };
  if (range === "week") return weekRange(today, firstDay);
  if (range === "month") return { from: monthStart(today.slice(0, 7)), to: monthEnd(today.slice(0, 7)) };
  return { from: "", to: "" };
}

export const PAGE_SIZE = 60;

export function groupByDay(transactions: readonly Transaction[]): { day: DayKey; items: Transaction[] }[] {
  const groups: { day: DayKey; items: Transaction[] }[] = [];
  for (const t of transactions) {
    const day = dayOf(t.occurredAt);
    const last = groups.at(-1);
    if (last?.day === day) last.items.push(t);
    else groups.push({ day, items: [t] });
  }
  return groups;
}

const DAILY = ["Ăn uống", "Cà phê", "Di chuyển", "Mua sắm", "Gia đình", "Tiền nhà"];

/** Hay dùng nhất, rồi nhóm hàng ngày, rồi theo chữ cái tiếng Việt. */
export function rankCategories(categories: readonly Category[], transactions: readonly Transaction[], type: CategoryType): Category[] {
  const uses = new Map<string, number>();
  for (const t of transactions) {
    if (!t.deletedAt && t.categoryId) uses.set(t.categoryId, (uses.get(t.categoryId) ?? 0) + 1);
  }
  const daily = (c: Category) => {
    const index = DAILY.indexOf(c.name);
    return index < 0 ? DAILY.length : index;
  };
  return categories
    .filter((c) => c.type === type && !c.archived)
    .sort(
      (a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || daily(a) - daily(b) || a.name.localeCompare(b.name, "vi"),
    );
}

