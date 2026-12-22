import { describe, expect, it } from "vitest";
import { buildInteraction, readInteraction } from "../../shared/ai-contract.mjs";
import { planImage } from "./image";
import { confidenceLevel, matchByName } from "./match";

const named = (...names: string[]) => names.map((name) => ({ name }));

describe("ghép tên", () => {
  const wallets = named("Ví MoMo", "Vietcombank", "Techcombank lương", "Tiền mặt", "MB Bank", "ShopeePay");
  it.each([
    ["ví momo", "Ví MoMo"],
    ["tien mat", "Tiền mặt"],
    ["Momo", "Ví MoMo"],
    ["VCB", "Vietcombank"],
    ["tcb", "Techcombank lương"],
    ["MBBank", "MB Bank"],
    ["mb", "MB Bank"],
    ["cash", "Tiền mặt"],
    ["Shopee Pay", "ShopeePay"],
    ["Ngân hàng Vietcombank - CN HCM", "Vietcombank"],
  ])("%s -> %s", (input, name) => expect(matchByName(input, wallets)?.name).toBe(name));
  it.each(["BIDV", "combo", "", null, undefined, "vi"])("%s không khớp bừa", (input) => expect(matchByName(input, wallets)).toBeUndefined());
  it("ưu tiên tên cụ thể nhất", () => expect(matchByName("cà phê sữa", named("Cà", "Cà phê"))?.name).toBe("Cà phê"));
});

it("mức tin cậy", () => expect([0.85, 0.849, 0.6, 0.59].map(confidenceLevel)).toEqual(["high", "medium", "medium", "low"]));

describe("tiền xử lý ảnh", () => {
  const png = { type: "image/png", size: 450 * 1024, width: 1600, height: 900, rotation: 0 };
  it("giữ PNG gốc khi nhỏ và không xoay", () => expect(planImage(png)).toEqual({ keep: true }));
  it.each([
    [{ ...png, size: 450 * 1024 + 1 }, 1600, 900],
    [{ ...png, rotation: 90 }, 900, 1600],
    [{ ...png, type: "image/jpeg" }, 1600, 900],
    [{ ...png, width: 4000, height: 3000 }, 1600, 1200],
    [{ ...png, width: 3000, height: 4000, rotation: 270 }, 1600, 1200],
    [{ ...png, type: "image/webp", width: 300, height: 200 }, 300, 200],
  ])("nén lại %o", (input, width, height) => expect(planImage(input)).toEqual({ keep: false, width, height }));
});

describe("hợp đồng AI", () => {
  const flow = { income: 1, expense: 2, net: -1 };
  const summary = { month: "2026-12", current: flow, previous: flow, categories: [], budgets: [] };
  it("không gửi được trường ngoài danh sách", () => {
    expect(() => buildInteraction("insights", { question: "?", summary: { ...summary, id: "x" } })).toThrow();
    expect(buildInteraction("insights", { question: "Sao?", summary })).toMatchObject({ store: false });
  });
  it("chỉ đọc phần trả lời cuối của model", () => {
    const response = { status: "completed", steps: [{ type: "thought", content: [{ type: "text", text: "nghĩ" }] }, { type: "model_output", content: [{ type: "text", text: "Ổn." }] }] };
    expect(readInteraction("insights", response)).toEqual({ text: "Ổn." });
    expect(() => readInteraction("insights", { ...response, status: "incomplete" })).toThrow();
  });
});
