/**
 * Ngày của giao dịch là ngày trên đồng hồ lúc ghi (phần trước chữ T), nên một bữa tối
 * không nhảy sang ngày khác khi người dùng đổi múi giờ. Chuỗi UTC ("Z") đổi về giờ máy.
 */
const pad = (n: number, size = 2) => String(n).padStart(size, "0");

export type DayKey = string; // YYYY-MM-DD
export type MonthKey = string; // YYYY-MM
export type FirstDay = "monday" | "sunday";

export function localIso(date: Date = new Date()): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function dayKey(date: Date = new Date()): DayKey {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const monthKey = (date: Date = new Date()): MonthKey => dayKey(date).slice(0, 7);

/** ISO bất kỳ -> ISO giờ máy, giữ nguyên thời điểm. */
export const toLocalIso = (iso: string): string => localIso(new Date(iso));

/** Ngày + giờ trên đồng hồ của máy -> ISO kèm offset đúng tại thời điểm đó. */
export function composeIso(day: DayKey, time: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm, ss = 0] = time.split(":").map(Number);
  return localIso(new Date(y, m - 1, d, hh, mm, ss));
}

export function dayOf(iso: string): DayKey {
  return iso.endsWith("Z") ? dayKey(new Date(iso)) : iso.slice(0, 10);
}
export const monthOf = (iso: string): MonthKey => dayOf(iso).slice(0, 7);
export function timeOf(iso: string): string {
  if (!iso.endsWith("Z")) return iso.slice(11, 16);
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function isDayKey(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [y, m, d] = match.slice(1).map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function addDays(day: DayKey, amount: number): DayKey {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + amount));
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function addMonths(month: MonthKey, amount: number): MonthKey {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + amount;
  return `${pad(Math.floor(index / 12), 4)}-${pad((((index % 12) + 12) % 12) + 1)}`;
}

export const monthStart = (month: MonthKey): DayKey => `${month}-01`;
export function monthEnd(month: MonthKey): DayKey {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${pad(daysInMonth(y, m))}`;
}

export function monthsBetween(from: MonthKey, to: MonthKey): MonthKey[] {
  const months: MonthKey[] = [];
  for (let month = from; month <= to; month = addMonths(month, 1)) months.push(month);
  return months;
}

export function weekRange(today: DayKey, firstDay: FirstDay): { from: DayKey; to: DayKey } {
  const [y, m, d] = today.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const from = addDays(today, -(firstDay === "monday" ? (weekday + 6) % 7 : weekday));
  return { from, to: addDays(from, 6) };
}

export function formatDay(day: DayKey): string {
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}
export function formatMonth(month: MonthKey): string {
  const [y, m] = month.split("-");
  return `Tháng ${Number(m)}/${y}`;
}
const WEEKDAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
export function weekdayName(day: DayKey): string {
  const [y, m, d] = day.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
export function relativeDay(day: DayKey, today: DayKey): string {
  if (day === today) return "Hôm nay";
  if (day === addDays(today, -1)) return "Hôm qua";
  if (day === addDays(today, 1)) return "Ngày mai";
  return weekdayName(day);
}
export const daysLeftInMonth = (today: DayKey): number =>
  daysInMonth(Number(today.slice(0, 4)), Number(today.slice(5, 7))) - Number(today.slice(8, 10));
