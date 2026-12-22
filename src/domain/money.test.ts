import { describe, expect, it } from "vitest";
import { editMoneyText, formatMoney, MAX_MONEY, parseMoney, suggestAmounts, sumMoney, type MoneyText } from "./money";

const type = (keys: string, start: MoneyText = { text: "", manual: false }) =>
  [...keys].reduce((state, key) => editMoneyText(state, key === "<" ? state.text.slice(0, -1) : state.text + key), start);

describe("parseMoney", () => {
  it.each([
    ["100.000", 100_000],
    ["45000", 45_000],
    ["45k", 45_000],
    ["12.5k", 12_500],
    ["12,5k", 12_500],
    ["1.2m", 1_200_000],
    ["1,2m", 1_200_000],
    ["18tr", 18_000_000],
    ["1tr2", 1_200_000],
    ["1TR25", 1_250_000],
    ["2,5tr", 2_500_000],
    ["1k5", 1_500],
    ["1.2M", 1_200_000],
    ["1.500.000k", 1_500_000_000],
    ["1.234,5k", 1_234_500],
    [" 45.000 đ ", 45_000],
    ["45.000 ₫", 45_000],
    ["-200.000", -200_000],
    ["0", 0],
    ["1.000.000.000.000", MAX_MONEY],
    ["1000000m", MAX_MONEY],
  ])("đọc %s", (input, expected) => expect(parseMoney(input)).toBe(expected));

  it.each(["", "abc", "12.", "1.2.3", "1,2,3k", "k", "12kk", "1.2345k", "12.5", "100,000", "1000000000001", "1000001m", "--5", "tr", "1tr200", "1,2tr3", "5trk"])(
    "từ chối %j",
    (input) => expect(() => parseMoney(input)).toThrow(),
  );
});

describe("editMoneyText", () => {
  it.each([
    ["45000", "45.000"],
    ["1234567", "1.234.567"],
    ["007", "7"],
    ["45k", "45k"],
    ["12.5k", "12.5k"],
    ["12,5k", "12,5k"],
    ["1.2m", "1.2m"],
    ["1234<", "123"],
    ["-5000", "-5.000"],
  ])("gõ %s thành %s", (keys, text) => expect(type(keys).text).toBe(text));

  it("số đã tự nhóm rồi gõ k vẫn giữ đúng giá trị", () => {
    expect(parseMoney(type("1500k").text)).toBe(1_500_000);
    expect(parseMoney(type("1500000k").text)).toBe(1_500_000_000);
    expect(type("1500k<").text).toBe("1.500");
  });
  it("tự gõ dấu chấm hàng nghìn rồi gõ tiếp thì nhóm lại", () => expect(type("1.2345").text).toBe("12.345"));
  it("dán số có sẵn dấu chấm", () => expect(editMoneyText({ text: "", manual: false }, "100.000 đ").text).toBe("100.000"));
});

describe("suggestAmounts", () => {
  it.each([
    [null, [10_000, 50_000, 100_000]],
    [0, [10_000, 50_000, 100_000]],
    [5, [5_000, 50_000, 500_000]],
    [999, [999_000, 9_990_000, 99_900_000]],
    [1_000, [1_000, 10_000, 100_000]],
    [45_000, [45_000, 450_000, 4_500_000]],
    [999_999_999, [999_999_999, 9_999_999_990, 99_999_999_900]],
    [1_000_000_000, []],
    [-5, []],
  ])("%s", (n, expected) => expect(suggestAmounts(n)).toEqual(expected));
});

describe("tổng và định dạng", () => {
  it("định dạng kiểu Việt", () => {
    expect(formatMoney(1_234_567)).toBe("1.234.567\u00a0₫");
    expect(formatMoney(-500)).toBe("-500\u00a0₫");
  });
  it("báo lỗi khi tổng vượt vùng an toàn", () => {
    expect(sumMoney(Array(9_007).fill(MAX_MONEY))).toBe(9_007 * MAX_MONEY);
    expect(() => sumMoney(Array(9_008).fill(MAX_MONEY))).toThrow(/an toàn/);
  });
});
