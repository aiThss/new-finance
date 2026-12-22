import { afterEach, describe, expect, it, vi } from "vitest";

const CHAIN = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"];
const flow = { income: 1, expense: 2, net: -1 };
const payload = { question: "Sao?", summary: { month: "2026-12", current: flow, previous: flow, categories: [], budgets: [] } };
const answer = JSON.stringify({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "Ổn." }] }] });
type Request = { id: string; path: string; body?: string; model?: string };

/** Dựng client với key cá nhân giả; `reply` nhận số thứ tự lần gọi, trả mã trạng thái. */
async function setup(platform: "web" | "android", reply: (attempt: number) => number | Promise<number>) {
  const tried: string[] = [];
  const answerTo = async (body: string) => {
    tried.push((JSON.parse(body) as { model: string }).model);
    const status = await reply(tried.length);
    return { status, body: status === 200 ? answer : "" };
  };
  const cancelled: string[] = [];
  vi.resetModules();
  vi.stubGlobal("navigator", { onLine: true });
  vi.doMock("@/lib/platform", () => ({ isAndroid: platform === "android", isNative: platform === "android" }));
  vi.doMock("@capacitor/core", () => ({
    registerPlugin: () => ({
      status: async () => ({ geminiKey: true, accessToken: false }),
      request: ({ body }: Request) => answerTo(body!),
      cancel: async ({ id }: Request) => void cancelled.push(id),
    }),
  }));
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const r = await answerTo(init.body as string);
    return new Response(r.body, { status: r.status });
  });
  const keys = await import("./keys");
  if (platform === "web") await keys.saveSecret("geminiKey", "key-gia-de-thu");
  await vi.waitFor(() => expect(keys.savedKeys().geminiKey).toBe(true));
  return { ...(await import("./client")), tried, cancelled };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock("@/lib/platform");
  vi.doUnmock("@capacitor/core");
});

describe.each(["web", "android"] as const)("key cá nhân trên %s", (platform) => {
  it.each([0, 1, 2])("%i model hết lượt thì model kế trả lời", async (busy) => {
    const { askInsights, tried } = await setup(platform, (n) => (n > busy ? 200 : 429));
    await expect(askInsights(payload)).resolves.toBe("Ổn.");
    expect(tried).toEqual(CHAIN.slice(0, busy + 1));
  });
  it("cả ba hết lượt thì báo rõ", async () => {
    const { askInsights, tried } = await setup(platform, () => 429);
    await expect(askInsights(payload)).rejects.toThrow("hết lượt ở mọi model");
    expect(tried).toEqual(CHAIN);
  });
  it.each([401, 500])("lỗi %i thì dừng ngay", async (status) => {
    const { askInsights, tried } = await setup(platform, () => status);
    await expect(askInsights(payload)).rejects.toThrow();
    expect(tried).toEqual(CHAIN.slice(0, 1));
  });
  it("bấm Hủy giữa chừng thì không gọi thêm model", async () => {
    const stop = new AbortController();
    const { askInsights, AiCancelled, tried } = await setup(platform, () => (stop.abort(), 429));
    await expect(askInsights(payload, stop.signal)).rejects.toBeInstanceOf(AiCancelled);
    await new Promise((r) => setTimeout(r, 20));
    expect(tried).toEqual(CHAIN.slice(0, 1));
  });
});
