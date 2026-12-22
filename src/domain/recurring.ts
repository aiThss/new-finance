import { addDays, addMonths, daysInMonth, type DayKey } from "./dates";
import type { RecurringRule, Transaction } from "./schema";

export const occurrenceKey = (ruleId: string, date: DayKey): string => `${ruleId}:${date}`;

export const isDue = (rule: RecurringRule, today: DayKey): boolean => rule.enabled && rule.nextDate <= today;

/** Kỳ kế tiếp; ngày bị kẹp theo tháng đích nhưng luôn nhớ ngày gốc (31 -> 28/2 -> 31/3). */
export function nextOccurrence(rule: Pick<RecurringRule, "frequency" | "interval" | "nextDate" | "anchorDay">): DayKey {
  if (rule.frequency === "weekly") return addDays(rule.nextDate, rule.interval * 7);
  const months = rule.frequency === "yearly" ? rule.interval * 12 : rule.interval;
  const month = addMonths(rule.nextDate.slice(0, 7), months);
  const anchor = rule.anchorDay ?? Number(rule.nextDate.slice(8, 10));
  const day = Math.min(anchor, daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7))));
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** Lý do không thể ghi kỳ này, hoặc null nếu hợp lệ. */
export function confirmProblem(
  rule: RecurringRule | undefined,
  date: DayKey,
  today: DayKey,
  existing: Transaction | undefined,
): string | null {
  if (!rule) return "Lịch này không còn tồn tại.";
  if (!rule.enabled) return "Lịch đang tắt. Bật lại trước khi ghi.";
  if (rule.nextDate !== date) return "Kỳ này đã thay đổi. Mở lại trang Định kỳ để xem kỳ mới.";
  if (date > today) return "Chưa đến ngày của kỳ này.";
  if (existing) return existing.deletedAt ? "Kỳ này đã ghi và đang nằm trong Thùng rác." : "Kỳ này đã được ghi rồi.";
  return null;
}

/** Sửa lịch mà không đổi ngày thì giữ ngày gốc, để 31 không bị rút thành 28 mãi mãi. */
export function anchorFor(nextDate: DayKey, previous?: RecurringRule): number {
  if (previous && previous.nextDate === nextDate && previous.anchorDay) return previous.anchorDay;
  return Number(nextDate.slice(8, 10));
}
