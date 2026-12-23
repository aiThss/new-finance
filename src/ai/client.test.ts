import { afterEach, describe, expect, it, vi } from "vitest";

const CHAIN = ["gemini-helium", "gemini-4-hydrogen", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const flow = { income: 1, expense: 2, net: -1 };
const payload = { question: "Sao?", summary: { month: "2026-12", current: flow, previous: flow, categories: [], budgets: [] } };
const answer = JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Ổn." }] } }] });
type Request = { id: string; model?: string; body?: string };

type Fake = number | { status: number; body: string };

/** Dựng client với key cá nhân giả; `reply` nhận số thứ tự lần gọi, trả mã trạng thái hoặc cả phản hồi. */
async function setup(platform: "web" | "android", reply: (attempt: number, info: { model: string; body: Record<string, unknown> }) => Fake | Promise<Fake>) {
  const tried: string[] = [];
  const answerTo = async (model: string, body: string) => {
    tried.push(model);
    const made = await reply(tried.length, { model, body: JSON.parse(body) as Record<string, unknown> });
    return typeof made === "number" ? { status: made, body: made === 200 ? answer : "" } : made;
  };
  const cancelled: string[] = [];
  vi.resetModules();
  vi.stubGlobal("navigator", { onLine: true });
  vi.doMock("@/lib/platform", () => ({ isAndroid: platform === "android", isNative: platform === "android" }));
  vi.doMock("@capacitor/core", () => ({
    registerPlugin: () => ({
      status: async () => ({ geminiKey: true, accessToken: false }),
      request: ({ model, body }: Request) => answerTo(model!, body!),
      cancel: async ({ id }: Request) => void cancelled.push(id),
    }),
  }));
  // Như fetch thật: bị hủy thì ném lỗi, kể cả khi máy chủ chưa trả lời.
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const match = String(url).match(/\/v1beta\/models\/([^:]+):generateContent$/);
    const model = decodeURIComponent(match?.[1] ?? "");
    const aborted = new Promise<never>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
    return Promise.race([aborted, answerTo(model, init.body as string).then((r) => new Response(r.body, { status: r.status }))]);
  });
  const keys = await import("./keys");
  if (platform === "web") await keys.saveSecret("geminiKey", "key-gia-de-thu");
  await vi.waitFor(() => expect(keys.savedKeys().geminiKey).toBe(true));
  return { ...(await import("./client")), tried, cancelled };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.doUnmock("@/lib/platform");
  vi.doUnmock("@capacitor/core");
});

describe.each(["web", "android"] as const)("key cá nhân trên %s", (platform) => {
  it.each([0, 1, 2, 3, 4])("%i model hết lượt thì model kế trả lời", async (busy) => {
    const { askInsights, tried } = await setup(platform, (n) => (n > busy ? 200 : 429));
    await expect(askInsights(payload)).resolves.toBe("Ổn.");
    expect(tried).toEqual(CHAIN.slice(0, busy + 1));
  });
  it("cả năm hết lượt thì báo rõ", async () => {
    const { askInsights, tried } = await setup(platform, () => 429);
    await expect(askInsights(payload)).rejects.toThrow("Hết lượt hoặc gọi quá nhanh");
    expect(tried).toEqual(CHAIN);
  });
  it.each([404, 500, 503])("lỗi %i thì model kế trả lời", async (status) => {
    const { askInsights, tried } = await setup(platform, (n) => (n === 1 ? status : 200));
    await expect(askInsights(payload)).resolves.toBe("Ổn.");
    expect(tried).toEqual(CHAIN.slice(0, 2));
  });
  it.each([400, 401, 402, 403])("lỗi %i thì dừng ngay", async (status) => {
    const { askInsights, tried } = await setup(platform, () => status);
    await expect(askInsights(payload)).rejects.toThrow();
    expect(tried).toEqual(CHAIN.slice(0, 1));
  });
  it("key sai: đọc được lỗi thật của Google và không lộ key", async () => {
    // Đúng dạng Google trả khi key sai: mảng, HTTP 400 chứ không phải 401.
    const body = JSON.stringify([{ error: { code: 400, message: "API key not valid: AIzaSyNOTAREALKEY0000000000", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } }]);
    const { askInsights } = await setup(platform, () => ({ status: 400, body }));
    const error = await askInsights(payload).catch((e) => e);
    expect(error.message).toContain("Key Gemini không đúng");
    expect(error.detail).toContain("gemini-helium · HTTP 400 · API_KEY_INVALID");
    expect(error.detail).toContain("API key not valid");
    expect(error.detail).not.toContain("AIzaSy");
  });
  it("tự thử lại không kèm thinkingConfig khi Google từ chối thinkingLevel", async () => {
    const seenThinking: boolean[] = [];
    const { askInsights, tried } = await setup(platform, (n, { body }) => {
      const cfg = body.generationConfig as { thinkingConfig?: unknown };
      seenThinking.push(Boolean(cfg.thinkingConfig));
      if (n === 1) {
        return {
          status: 400,
          body: JSON.stringify({ error: { code: 400, status: "INVALID_ARGUMENT", message: "Thinking level LOW is not supported" } }),
        };
      }
      return 200;
    });
    await expect(askInsights(payload)).resolves.toBe("Ổn.");
    expect(tried).toEqual(["gemini-helium", "gemini-helium"]);
    expect(seenThinking).toEqual([true, false]);
  });
  it("mỗi model hỏng một kiểu thì kể đủ từng model", async () => {
    const { askInsights } = await setup(platform, (n) => [503, 429, 404, 500, 502][n - 1]!);
    const error = await askInsights(payload).catch((e) => e);
    expect(error.message).toContain("mỗi model một lỗi");
    expect(error.detail.split("\n")).toHaveLength(5);
  });
  it("trả lời dở dang (MAX_TOKENS) thì thử model kế", async () => {
    const half = { status: 200, body: JSON.stringify({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "Cắt" }] } }] }) };
    const { askInsights, tried } = await setup(platform, (n) => (n === 1 ? half : 200));
    await expect(askInsights(payload)).resolves.toBe("Ổn.");
    expect(tried).toEqual(CHAIN.slice(0, 2));
  });
  it("model treo quá 20 giây thì thử model kế", async () => {
    const { askInsights, tried, cancelled } = await setup(platform, (n) => (n === 1 ? new Promise<number>(() => {}) : 200));
    vi.useFakeTimers();
    const result = askInsights(payload);
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(result).resolves.toBe("Ổn.");
    expect(tried).toEqual(CHAIN.slice(0, 2));
    expect(cancelled).toHaveLength(platform === "android" ? 1 : 0);
  });
  it("thử key báo riêng từng model", async () => {
    const { testPersonalKey, tried } = await setup(platform, (n) => (n === 2 ? 429 : 200));
    const checks = await testPersonalKey();
    expect(tried).toEqual(CHAIN);
    expect(checks.map((c) => c.ok)).toEqual([true, false, true, true, true]);
  });
  it("một ảnh nhiều giao dịch trả cả loạt", async () => {
    const draft = { type: "income", amountMinor: 1000, title: "Lương", suggestedCategory: null, suggestedAccount: null, occurredAt: "2026-12-22T12:00:00+07:00", confidence: 0.9 };
    const body = JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ transactions: [draft, draft] }) }] } }] });
    const { parseBatch } = await setup(platform, () => ({ status: 200, body }));
    const context = { now: "2026-12-22T20:00:00+07:00", timezone: "Asia/Ho_Chi_Minh", accounts: [], categories: [] };
    await expect(parseBatch({ image: "A".repeat(20), mimeType: "image/png", context })).resolves.toEqual({ drafts: [draft, draft], skipped: 0 });
  });
  it("bấm Hủy giữa chừng thì không gọi thêm model", async () => {
    const stop = new AbortController();
    const { askInsights, AiCancelled, tried } = await setup(platform, () => (stop.abort(), 429));
    await expect(askInsights(payload, stop.signal)).rejects.toBeInstanceOf(AiCancelled);
    await new Promise((r) => setTimeout(r, 20));
    expect(tried).toEqual(CHAIN.slice(0, 1));
  });
});
