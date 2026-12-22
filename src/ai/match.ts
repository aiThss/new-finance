import { stripMarks } from "../domain/transactions";

const lower = (s: string) => s.normalize("NFC").toLocaleLowerCase("vi").trim();
const fold = (s: string) => stripMarks(lower(s)).replace(/\s+/g, " ");
const squash = (s: string) => fold(s).replace(/[^a-z0-9]/g, "");

/** Mỗi nhóm là các cách gọi của cùng một ngân hàng hoặc ví. */
const ALIASES = [
  ["vcb", "vietcombank"],
  ["tcb", "techcombank"],
  ["mb", "mbbank", "mb bank"],
  ["vtb", "vietinbank"],
  ["bidv"],
  ["acb"],
  ["tpb", "tpbank", "tp bank"],
  ["vpb", "vpbank", "vp bank"],
  ["stb", "sacombank"],
  ["agribank", "agb"],
  ["vib"],
  ["momo"],
  ["zalopay", "zalo pay"],
  ["shopeepay", "shopee pay", "airpay"],
  ["vnpay", "vn pay"],
  ["tien mat", "cash"],
].map((group) => group.map(fold));

/** Bí danh phải là một từ trọn vẹn: "mb" không được khớp trong "combo". */
const hasWord = (text: string, word: string) => ` ${text.replace(/[^a-z0-9]+/g, " ").trim()} `.includes(` ${word} `);
const aliasGroup = (text: string) => ALIASES.find((group) => group.some((alias) => hasWord(fold(text), alias) || squash(text) === squash(alias)));

/**
 * Ghép tên AI gợi ý với một mục có trên máy: khớp chính xác, bỏ dấu, chuỗi con,
 * rồi tới từ điển bí danh. Không đủ chắc thì trả undefined.
 */
export function matchByName<T extends { name: string }>(suggestion: string | null | undefined, items: readonly T[]): T | undefined {
  if (!suggestion?.trim()) return undefined;
  const exact = items.find((i) => lower(i.name) === lower(suggestion)) ?? items.find((i) => fold(i.name) === fold(suggestion));
  if (exact) return exact;

  const wanted = fold(suggestion);
  const partial = items
    .filter((i) => {
      const name = fold(i.name);
      return Math.min(name.length, wanted.length) >= 3 && (name.includes(wanted) || wanted.includes(name));
    })
    // Tên gần độ dài nhất là tên cụ thể nhất.
    .sort((a, b) => Math.abs(fold(a.name).length - wanted.length) - Math.abs(fold(b.name).length - wanted.length))[0];
  if (partial) return partial;

  const group = aliasGroup(suggestion);
  return group && items.find((i) => aliasGroup(i.name) === group);
}

export type Confidence = "high" | "medium" | "low";
export const confidenceLevel = (value: number): Confidence => (value >= 0.85 ? "high" : value >= 0.6 ? "medium" : "low");
export const confidenceLabels: Record<Confidence, string> = { high: "Độ tin cậy cao", medium: "Độ tin cậy trung bình", low: "Độ tin cậy thấp" };
