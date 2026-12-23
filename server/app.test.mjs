import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createApp } from "./app.mjs";

const servers = [];
after(() => servers.forEach((s) => s.close()));
const draft = { type: "expense", amountMinor: 55000, title: "Phở", suggestedCategory: "Ăn uống", suggestedAccount: "MoMo", occurredAt: "2026-12-22T12:00:00+07:00", confidence: 0.9 };
const reply = (value) => ({
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: typeof value === "string" ? value : JSON.stringify(value) }] } }],
});
const context = { now: "2026-12-22T20:00:00+07:00", timezone: "Asia/Ho_Chi_Minh", accounts: ["MoMo"], categories: ["Ăn uống"] };
const flow = { income: 1, expense: 1, net: 0 };
const summary = { month: "2026-12", current: flow, previous: flow, categories: [], budgets: [] };
const CHAIN = ["gemini-helium", "gemini-4-hydrogen", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

async function start({ env = {}, generate = async () => reply(draft), fetcher, limits, log = () => {} } = {}) {
  const app = createApp({ env: { GEMINI_API_KEY: "test", ALLOWED_ORIGINS: "https://localhost", ...env }, generate: generate === "google" ? undefined : generate, fetcher, limits, log });
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, body, headers = {}) =>
    fetch(base + path, body === undefined ? { headers } : { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
}

describe("máy chủ AI", { concurrency: true }, () => {
  it("health, no-store và 404", async () => {
    const call = await start();
    const health = await call("/api/health");
    assert.deepEqual(await health.json(), { ok: true, aiConfigured: true });
    assert.equal(health.headers.get("cache-control"), "no-store");
    assert.equal((await call("/api/x")).status, 404);
  });
  it("chỉ cho nguồn trong danh sách", async () => {
    const call = await start();
    assert.equal((await call("/api/health", undefined, { origin: "https://evil.example" })).status, 403);
    assert.equal((await call("/api/health", undefined, { origin: "https://localhost" })).headers.get("access-control-allow-origin"), "https://localhost");
  });
  it("trích xuất chuẩn generateContent và không gửi thừa", async () => {
    let sent;
    const call = await start({ generate: async (model, body) => ((sent = { model, body }), reply(draft)) });
    const response = await call("/api/ai/parse-transaction", { text: "phở 55k momo", context });
    assert.deepEqual(await response.json(), { draft });
    assert.equal(sent.model, "gemini-helium");
    assert.equal(sent.body.generationConfig.thinkingConfig.thinkingLevel, "minimal");
    assert.equal(sent.body.generationConfig.temperature, undefined);
    assert.equal(sent.body.generationConfig.responseMimeType, "application/json");
    assert.equal((await call("/api/ai/parse-transaction", { text: "a", context, transactions: [] })).status, 400);
  });
  it("hóa đơn: kiểm tra ảnh và gửi inlineData", async () => {
    let sentBody;
    const call = await start({ generate: async (_model, body) => ((sentBody = body), reply(draft)) });
    const image = Buffer.from("x".repeat(60)).toString("base64");
    assert.equal((await call("/api/ai/receipt", { image, mimeType: "image/png", hint: "chia đôi", context })).status, 200);
    assert.deepEqual(sentBody.contents[0].parts[0], { inlineData: { mimeType: "image/png", data: image } });
    assert.equal((await call("/api/ai/receipt", { image, mimeType: "image/gif", context })).status, 400);
    assert.equal((await call("/api/ai/receipt", { image: "data:image/png;base64,abc", mimeType: "image/png", context })).status, 400);
  });
  it("insights chỉ nhận số liệu tổng hợp", async () => {
    const call = await start({ generate: async () => reply("Bạn chi ít hơn tháng trước.") });
    assert.deepEqual(await (await call("/api/ai/insights", { question: "Thế nào?", summary })).json(), { text: "Bạn chi ít hơn tháng trước." });
    assert.equal((await call("/api/ai/insights", { question: "?", summary: { ...summary, transactions: [{ title: "Phở" }] } })).status, 400);
    assert.equal((await call("/api/ai/insights", { question: "a".repeat(1001), summary })).status, 400);
  });
  it("model trả sai schema hoặc lỗi thì báo 502, 429", async () => {
    for (const bad of ["không phải json", { ...draft, amountMinor: 0 }, { ...draft, amountMinor: 1.5 }, { ...draft, extra: 1 }, { ...draft, occurredAt: "2026-12-22" }]) {
      const call = await start({ generate: async () => reply(bad) });
      assert.equal((await call("/api/ai/parse-transaction", { text: "a", context })).status, 502);
    }
    const busy = await start({ generate: async () => { throw Object.assign(new Error("key=SECRET"), { status: 429 }); } });
    const response = await busy("/api/ai/parse-transaction", { text: "a", context });
    assert.equal(response.status, 429);
    assert.ok(!(await response.text()).includes("SECRET"));
  });
  it("gặp 429 thì nhảy lần lượt qua năm model", async () => {
    for (const free of [0, 1, 2, 3, 4, 5]) {
      const tried = [];
      const call = await start({
        generate: async (model) => {
          tried.push(model);
          if (tried.length <= free) throw Object.assign(new Error("QUOTA"), { status: 429 });
          return reply(draft);
        },
      });
      const response = await call("/api/ai/parse-transaction", { text: "a", context });
      assert.equal(response.status, free === 5 ? 429 : 200);
      assert.deepEqual(tried, CHAIN.slice(0, free + 1));
    }
  });
  it("model lỗi hoặc quá tải thì model kế trả lời, và có ghi log", async () => {
    for (const status of [404, 500, 503]) {
      const tried = [];
      const logs = [];
      const call = await start({
        log: (line) => logs.push(line),
        generate: async (model) => {
          tried.push(model);
          if (tried.length === 1) throw Object.assign(new Error("UPSTREAM"), { status });
          return reply(draft);
        },
      });
      assert.equal((await call("/api/ai/parse-transaction", { text: "a", context })).status, 200);
      assert.equal(tried.length, 2);
      assert.match(logs[0], new RegExp(`gemini-helium · HTTP ${status}`));
    }
  });
  it("model treo thì chuyển model; hết giờ cả chuỗi thì 504", async () => {
    const hang = (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    let calls = 0;
    const call = await start({ limits: { attemptMs: 30, totalMs: 5000 }, generate: async (_model, _body, { signal }) => (++calls === 1 ? hang(signal) : reply(draft)) });
    assert.equal((await call("/api/ai/parse-transaction", { text: "a", context })).status, 200);
    assert.equal(calls, 2);
    const slow = await start({ limits: { attemptMs: 30, totalMs: 100 }, generate: async (_model, _body, { signal }) => hang(signal) });
    const response = await slow("/api/ai/parse-transaction", { text: "a", context });
    assert.equal(response.status, 504);
    assert.match((await response.json()).error, /quá lâu/);
  });
  it("nói rõ nguyên nhân khi Google từ chối key, không lộ key", async () => {
    const google = [{ error: { code: 400, message: "API key not valid: AIzaSyNOTAREALKEY0000000000", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } }];
    const call = await start({
      generate: "google",
      fetcher: async () => Response.json(google, { status: 400 }),
    });
    const response = await call("/api/ai/parse-transaction", { text: "a", context });
    const data = await response.json();
    assert.equal(response.status, 502);
    assert.match(data.error, /Key Gemini không đúng.*GEMINI_API_KEY/);
    assert.match(data.detail, /API_KEY_INVALID/);
    assert.ok(!data.detail.includes("AIzaSy"));
  });
  it("SG proxy gắn x-proxy-secret và tự lùi về Google trực tiếp khi proxy lỗi 502", async () => {
    const seen = [];
    const call = await start({
      env: { GEMINI_API_BASE_URL: "https://gemini-proxy.aiths.cloud", GEMINI_PROXY_SECRET: "proxy-sec-123" },
      generate: "google",
      fetcher: async (url, init) => {
        const target = String(url);
        seen.push({ url: target, headers: init.headers });
        if (target.includes("gemini-proxy.aiths.cloud")) {
          return new Response("Bad Gateway", { status: 502 });
        }
        return Response.json(reply(draft), { status: 200 });
      },
    });
    const response = await call("/api/ai/parse-transaction", { text: "phở 55k", context });
    assert.equal(response.status, 200);
    assert.equal(seen.length, 2);
    assert.match(seen[0].url, /gemini-proxy\.aiths\.cloud\/v1beta\/models\/gemini-helium:generateContent$/);
    assert.equal(seen[0].headers["x-proxy-secret"], "proxy-sec-123");
    assert.match(seen[1].url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-helium:generateContent$/);
    assert.equal(seen[1].headers["x-proxy-secret"], undefined);
  });
  it("tự thử lại cùng model không kèm thinkingConfig khi Google báo 400 thinking level", async () => {
    const bodies = [];
    const call = await start({
      generate: "google",
      fetcher: async (_url, init) => {
        const parsed = JSON.parse(init.body);
        bodies.push(parsed);
        if (bodies.length === 1) {
          return Response.json({ error: { code: 400, status: "INVALID_ARGUMENT", message: "Thinking level MINIMAL is not supported for this model." } }, { status: 400 });
        }
        return Response.json(reply(draft), { status: 200 });
      },
    });
    const response = await call("/api/ai/parse-transaction", { text: "phở 55k", context });
    assert.equal(response.status, 200);
    assert.equal(bodies.length, 2);
    assert.ok(bodies[0].generationConfig.thinkingConfig);
    assert.equal(bodies[1].generationConfig.thinkingConfig, undefined);
  });
  it("một ảnh nhiều giao dịch", async () => {
    const image = Buffer.from("x".repeat(60)).toString("base64");
    const call = await start({ generate: async () => reply({ transactions: [draft, { ...draft, title: "" }] }) });
    const response = await call("/api/ai/batch", { image, mimeType: "image/png", hint: "2 trừ 3 cộng", context });
    assert.deepEqual(await response.json(), { drafts: [draft], skipped: 1 });
    const none = await start({ generate: async () => reply({ transactions: [] }) });
    assert.match((await (await none("/api/ai/batch", { image, mimeType: "image/png", context })).json()).error, /không tìm thấy giao dịch/);
  });
  it("không tìm thấy số tiền thì nói thẳng", async () => {
    const call = await start({ generate: async () => reply({ ...draft, amountMinor: 0 }) });
    const data = await (await call("/api/ai/parse-transaction", { text: "a", context })).json();
    assert.match(data.error, /không tìm thấy số tiền/);
  });
  it("lỗi của key hay của yêu cầu thì không nhảy model", async () => {
    for (const status of [400, 401, 402, 403]) {
      let calls = 0;
      const call = await start({ generate: async () => { calls++; throw Object.assign(new Error("UPSTREAM"), { status }); } });
      assert.equal((await call("/api/ai/parse-transaction", { text: "a", context })).status, 502);
      assert.equal(calls, 1);
    }
  });
  it("GEMINI_MODEL và GEMINI_FALLBACK_MODEL thay được chuỗi model", async () => {
    const tried = [];
    const call = await start({
      env: { GEMINI_MODEL: " model-a , model-b,", GEMINI_FALLBACK_MODEL: "model-b, model-c" },
      generate: async (model) => {
        tried.push(model);
        throw Object.assign(new Error("QUOTA"), { status: 429 });
      },
    });
    assert.equal((await call("/api/ai/parse-transaction", { text: "a", context })).status, 429);
    assert.deepEqual(tried, ["model-a", "model-b", "model-c"]);
  });
  it("POST /api/ai/health kiểm tra từng tầng model và không lộ key", async () => {
    const call = await start({
      env: { GEMINI_API_KEY: "AIzaSySUPERSECRET99999999", GEMINI_MODEL: "gemini-4-hydrogen", GEMINI_FALLBACK_MODEL: "gemini-3.5-flash-lite" },
      generate: async (model) => {
        if (model === "gemini-3.5-flash-lite") throw Object.assign(new Error("QUOTA"), { status: 429 });
        return reply("OK");
      },
    });
    const res = await call("/api/ai/health", {});
    const text = await res.text();
    const data = JSON.parse(text);
    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.deepEqual(data.models, ["gemini-4-hydrogen", "gemini-3.5-flash-lite"]);
    assert.equal(data.tiers[0].ok, true);
    assert.equal(data.tiers[1].ok, false);
    assert.ok(!text.includes("SUPERSECRET"));
  });
  it("Bearer token tùy chọn", async () => {
    const call = await start({ env: { AI_ACCESS_TOKEN: "abc" } });
    const body = { text: "a", context };
    assert.equal((await call("/api/ai/parse-transaction", body)).status, 401);
    assert.equal((await call("/api/ai/parse-transaction", body, { authorization: "Bearer abd" })).status, 401);
    assert.equal((await call("/api/ai/parse-transaction", body, { authorization: "Bearer abc" })).status, 200);
  });
  it("chưa có key thì 503", async () => {
    const call = await start({ env: { GEMINI_API_KEY: "" } });
    assert.equal((await call("/api/ai/parse-transaction", { text: "a", context })).status, 503);
  });
  it("giới hạn 10 lần mỗi phút mỗi IP và tổng toàn máy chủ", async () => {
    const call = await start();
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await call("/api/ai/parse-transaction", { text: "a", context })).status);
    assert.deepEqual(codes, [...Array(10).fill(200), 429]);
    const small = await start({ limits: { perMinute: 100, perHour: 2 } });
    const total = [];
    for (let i = 0; i < 3; i++) total.push((await small("/api/ai/parse-transaction", { text: "a", context })).status);
    assert.deepEqual(total, [200, 200, 429]);
  });
  it("chặn thân quá 6 MB", async () => {
    const call = await start();
    assert.equal((await call("/api/ai/receipt", JSON.stringify({ image: "A".repeat(6.1 * 1024 * 1024) }))).status, 413);
  });
});
