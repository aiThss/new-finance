/** Mọi số tiền là số nguyên đồng. Cộng dồn bằng BigInt, chỉ đổi về number ở biên. */

export const MAX_MONEY = 1_000_000_000_000;

export class MoneyError extends Error {}

const LIMIT_MESSAGE = "Số tiền vượt giới hạn 1.000 tỷ đồng.";
const FORMAT_MESSAGE = "Nhập số tiền như 45.000, 45k hoặc 1,2m.";
const WHOLE_MESSAGE = "Số tiền phải tròn đồng, không có phần lẻ.";

const GROUPED = /^\d{1,3}(\.\d{3})+$/;

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Đọc chuỗi người dùng gõ thành số nguyên đồng.
 *
 * Không có hậu tố: dấu chấm chỉ được là dấu phân cách hàng nghìn (100.000).
 * Có hậu tố k/m: một dấu chấm hoặc phẩy là phần lẻ (12.5k, 1,2m); nhiều dấu chấm
 * đúng nhóm ba số là phân cách hàng nghìn (1.500.000k), có thể kèm phẩy lẻ.
 * "tr" là m, và cách nói 1tr2, 1k5 nghĩa là 1,2m và 1,5k.
 */
export function parseMoney(input: string): number {
  const text = input
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[\s₫đ]/g, "")
    .replace(/^([+-]?\d+)(tr|m|k)(\d{1,2})$/, "$1,$3$2")
    .replace(/tr$/, "m");
  if (!text || text.length > 40) throw new MoneyError(FORMAT_MESSAGE);

  const match = /^([+-]?)([\d.,]+)([km]?)$/.exec(text);
  if (!match) throw new MoneyError(FORMAT_MESSAGE);
  const [, sign, body, suffix] = match;

  // fraction = null nghĩa là không có phần lẻ; "" là gõ dở dang ("12.") và bị từ chối.
  let whole = body;
  let fraction: string | null = null;
  const comma = body.indexOf(",");
  if (comma >= 0) {
    whole = body.slice(0, comma);
    fraction = body.slice(comma + 1);
    if (GROUPED.test(whole)) whole = whole.replaceAll(".", "");
  } else if (GROUPED.test(body) && (!suffix || body.split(".").length > 2)) {
    whole = body.replaceAll(".", "");
  } else if (body.includes(".")) {
    const dot = body.indexOf(".");
    whole = body.slice(0, dot);
    fraction = body.slice(dot + 1);
  }
  if (!/^\d+$/.test(whole) || (fraction !== null && !/^\d+$/.test(fraction))) throw new MoneyError(FORMAT_MESSAGE);
  // "100,000" không phải cách viết Việt Nam: báo lỗi thay vì lặng lẽ hiểu thành 100 đồng.
  if (fraction !== null && !suffix) throw new MoneyError(WHOLE_MESSAGE);

  const scale = suffix === "m" ? 1_000_000n : suffix === "k" ? 1_000n : 1n;
  const denominator = 10n ** BigInt(fraction?.length ?? 0);
  const numerator = BigInt(whole + (fraction ?? "")) * scale;
  if (numerator % denominator !== 0n) throw new MoneyError(WHOLE_MESSAGE);
  const value = numerator / denominator;
  if (value > BigInt(MAX_MONEY)) throw new MoneyError(LIMIT_MESSAGE);
  const amount = Number(value);
  return sign === "-" && amount !== 0 ? -amount : amount;
}

export function tryParseMoney(input: string): number | null {
  try {
    return parseMoney(input);
  } catch {
    return null;
  }
}

/** 1234567 -> "1.234.567" */
export function groupDigits(value: number): string {
  if (!Number.isSafeInteger(value)) throw new MoneyError("Số tiền không hợp lệ.");
  return (value < 0 ? "-" : "") + group(String(Math.abs(value)));
}

/** 1234567 -> "1.234.567 ₫" (khoảng trắng không ngắt dòng) */
export function formatMoney(value: number): string {
  return `${groupDigits(value)}\u00a0₫`;
}

/** Nhãn rút gọn cho trục biểu đồ: 1,2 tr, 45k, 3 tỷ. */
export function compactMoney(value: number): string {
  const abs = Math.abs(value);
  const short = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: n < 10 ? 1 : 0 });
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}${short(abs / 1e9)} tỷ`;
  if (abs >= 1e6) return `${sign}${short(abs / 1e6)} tr`;
  if (abs >= 1e3) return `${sign}${short(abs / 1e3)}k`;
  return `${sign}${abs}`;
}

/** Nội dung ô nhập tiền. `manual` = người dùng tự gõ dấu chấm/phẩy, nên không tự nhóm lại. */
export type MoneyText = { text: string; manual: boolean };

/**
 * Trạng thái kế tiếp của ô nhập sau một lần gõ.
 * Số thường được tự thêm dấu chấm; gõ tắt (k, m) hoặc phần lẻ thì giữ nguyên chuỗi.
 */
export function editMoneyText(prev: MoneyText, raw: string): MoneyText {
  const next = raw.replace(/[₫đĐ\s]/g, "");
  if (/[a-z]/i.test(next)) {
    // "1.500" do ô tự nhóm rồi gõ thêm "k" nghĩa là 1500k, không phải 1,5k.
    if (!prev.manual && !/[a-z]/i.test(prev.text)) {
      const body = next.replace(/[a-z]+$/i, "");
      if (body === prev.text && /^-?\d{1,3}(\.\d{3})+$/.test(body)) {
        return { text: body.replaceAll(".", "") + next.slice(body.length), manual: false };
      }
    }
    return { text: next, manual: prev.manual };
  }
  const negative = next.startsWith("-") ? "-" : "";
  const unsigned = next.replace(/[+-]/g, "");
  const separators = (s: string) => (s.match(/[.,]/g) ?? []).length;
  // Người dùng tự gõ "1.234" rồi gõ tiếp "5": đó là phân cách hàng nghìn, nhóm lại thành 12.345.
  const regroup =
    prev.manual &&
    GROUPED.test(prev.text.replace("-", "")) &&
    separators(unsigned) === separators(prev.text) &&
    next.length > prev.text.length;
  const typedSeparator =
    !regroup && (separators(unsigned) > separators(prev.text) || (prev.manual && separators(unsigned) > 0));
  if (unsigned.includes(",") || (typedSeparator && !GROUPED.test(unsigned))) {
    return { text: negative + unsigned.replace(/[^\d.,]/g, ""), manual: true };
  }
  if (typedSeparator && prev.manual) return { text: negative + unsigned, manual: true };
  const digits = unsigned.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return { text: negative + group(digits), manual: false };
}

/** Ba gợi ý nhanh theo giá trị đang nhập. */
export function suggestAmounts(value: number | null): number[] {
  if (!value) return [10_000, 50_000, 100_000];
  if (value < 0 || !Number.isInteger(value) || value >= 1_000_000_000) return [];
  if (value < 1_000) return [value * 1_000, value * 10_000, value * 100_000];
  return [value, value * 10, value * 100].filter((n) => n <= MAX_MONEY);
}

/** Đổi tổng BigInt về number, báo lỗi nếu vượt vùng số nguyên an toàn. */
export function toSafeNumber(total: bigint): number {
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new MoneyError("Tổng số tiền vượt giới hạn tính toán an toàn.");
  }
  return Number(total);
}

export function sumMoney(values: Iterable<number>): number {
  let total = 0n;
  for (const value of values) total += BigInt(value);
  return toSafeNumber(total);
}
