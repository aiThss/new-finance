import { describe, expect, it } from "vitest";
import { buildGenerateRequest, buildGenerationConfig, parseAvailableModels, readGenerateResponse, resolveModelChain } from "../../shared/ai-contract.mjs";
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
  const draft = { type: "expense", amountMinor: 55000, title: "Phở", suggestedCategory: "Ăn uống", suggestedAccount: "MoMo", occurredAt: "2026-12-22T12:00:00+07:00", confidence: 0.9 };

  it("không gửi được trường ngoài danh sách", () => {
    expect(() => buildGenerateRequest("insights", { question: "?", summary: { ...summary, id: "x" } })).toThrow();
    expect(buildGenerateRequest("insights", { question: "Sao?", summary }, "gemini-4-hydrogen")).toMatchObject({
      contents: [{ role: "user" }],
      generationConfig: { maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "low" } },
    });
  });
  it("chọn đúng thinkingConfig theo dòng model (chuẩn check-in-love)", () => {
    const h4 = buildGenerationConfig("gemini-4-hydrogen", "parse-transaction");
    expect(h4.thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(h4.temperature).toBeUndefined();
    expect(h4.maxOutputTokens).toBe(8192);
    expect(buildGenerationConfig("gemini-helium", "parse-transaction").thinkingConfig).toEqual({ thinkingLevel: "minimal" });
    expect(buildGenerationConfig("gemini-helium", "batch").thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(buildGenerationConfig("gemini-3.6-flash", "parse-transaction").thinkingConfig).toEqual({ thinkingLevel: "minimal" });
    expect(buildGenerationConfig("gemini-3.6-flash", "batch").thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(buildGenerationConfig("gemini-3.5-flash-lite", "parse-transaction").thinkingConfig).toEqual({ thinkingLevel: "minimal" });
    expect(buildGenerationConfig("gemini-3.1-flash-lite", "parse-transaction").thinkingConfig).toEqual({ thinkingLevel: "minimal" });
    expect(buildGenerationConfig("gemini-3.8-flash", "parse-transaction").thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(buildGenerationConfig("gemini-2.5-flash", "parse-transaction").thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(buildGenerationConfig("gemini-4-hydrogen", "parse-transaction", false).thinkingConfig).toBeUndefined();
  });
  it("chỉ đọc phần trả lời thật, bỏ part.thought và bóc markdown json", () => {
    const response = {
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              { thought: true, text: "đang suy nghĩ..." },
              { text: "Ổn." },
            ],
          },
        },
      ],
    };
    expect(readGenerateResponse("insights", response)).toEqual({ text: "Ổn." });
    expect(() => readGenerateResponse("insights", { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "Cắt cụt" }] } }] })).toThrow();
    expect(() => readGenerateResponse("insights", { promptFeedback: { blockReason: "SAFETY" } })).toThrow();
    const fenced = { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "```json\n" + JSON.stringify(draft) + "\n```" }] } }] };
    expect(readGenerateResponse("parse-transaction", fenced)).toEqual({ draft });
  });
  it("nhiều giao dịch: gửi ảnh kèm lời kể, dòng hỏng bị loại riêng", () => {
    const context = { now: "2026-12-22T20:00:00+07:00", timezone: "Asia/Ho_Chi_Minh", accounts: ["MoMo"], categories: [] };
    const request = buildGenerateRequest("batch", { image: "A".repeat(20), mimeType: "image/png", hint: "2 trừ 3 cộng", context }, "gemini-4-hydrogen");
    expect(request).toMatchObject({
      contents: [{ parts: [{ inlineData: { mimeType: "image/png" } }, { text: expect.stringContaining("2 trừ 3 cộng") }] }],
      generationConfig: { maxOutputTokens: 16_384, responseJsonSchema: { required: ["transactions"] } },
    });
    const answer = (transactions: unknown) => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ transactions }) }] } }] });
    expect(readGenerateResponse("batch", answer([draft, { ...draft, amountMinor: 0 }, { ...draft, type: "income" }]))).toEqual({
      drafts: [draft, { ...draft, type: "income" }],
      skipped: 1,
    });
    expect(() => readGenerateResponse("batch", answer([]))).toThrow("noRows");
  });
  it("lọc danh sách model từ /v1beta/models và gom chuỗi fallback không trùng", () => {
    expect(
      parseAvailableModels({
        models: [
          { name: "models/gemini-4-hydrogen", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-embedding-2", supportedGenerationMethods: ["embedContent"] },
          { name: "models/gemma-4-31b-it", supportedGenerationMethods: ["generateContent"] },
        ],
      }),
    ).toEqual(["gemini-4-hydrogen", "gemma-4-31b-it"]);
    expect(resolveModelChain("gemini-4-hydrogen", "gemini-3.5-flash-lite")).toEqual(["gemini-4-hydrogen", "gemini-3.5-flash-lite"]);
    expect(resolveModelChain("gemini-4-hydrogen, gemini-3.6-flash", "gemini-3.6-flash, gemini-3.5-flash-lite")).toEqual([
      "gemini-4-hydrogen",
      "gemini-3.6-flash",
      "gemini-3.5-flash-lite",
    ]);
  });
});
