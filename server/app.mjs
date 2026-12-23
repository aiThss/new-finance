import { createHash, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import {
  AI_KINDS,
  DEFAULT_GEMINI_BASE_URL,
  buildGenerateRequest,
  buildPingRequest,
  geminiGenerateUrl,
  geminiModelsUrl,
  isThinkingConfigError,
  normalizeBaseUrl,
  parseAvailableModels,
  readGenerateResponse,
  requestSchemas,
  resolveModelChain,
} from "../shared/ai-contract.mjs";
import { AiChainError, AiFailure, ATTEMPT_MS, TOTAL_MS, attemptLine, describeFailure, failureFromResponse, runChain } from "../shared/ai-errors.mjs";

function buildGeminiHeaders(apiKey, { baseUrl, proxySecret } = {}) {
  const headers = { "content-type": "application/json", "x-goog-api-key": apiKey };
  const effectiveBase = normalizeBaseUrl(baseUrl);
  if (proxySecret && effectiveBase !== DEFAULT_GEMINI_BASE_URL) {
    headers["x-proxy-secret"] = proxySecret;
  }
  return headers;
}

const isProxyRetryable = (error) => {
  if (!(error instanceof AiFailure)) return true;
  return error.status === 0 || error.status === 403 || error.status === 502 || error.status === 504;
};

/** Gọi một lần tới endpoint generateContent. Từ thân lỗi của Google chỉ giữ mã và một câu giải thích đã lọc. */
async function callGenerateOnce(model, body, { apiKey, baseUrl, proxySecret, signal, fetcher = fetch }) {
  const response = await fetcher(geminiGenerateUrl(model, baseUrl), {
    method: "POST",
    headers: buildGeminiHeaders(apiKey, { baseUrl, proxySecret }),
    body: JSON.stringify(body),
    redirect: "error",
    signal,
  });
  const text = await response.text();
  if (!response.ok) throw failureFromResponse(response.status, text);
  try {
    return JSON.parse(text);
  } catch {
    throw new AiFailure("unreadable", { status: 200, code: "not_json", retry: true });
  }
}

/** Gọi model qua proxy (nếu cấu hình); nếu proxy gặp lỗi 502/504/403 hoặc rớt mạng thì tự lùi sang Google trực tiếp (giống check-in-love). */
async function callModel(model, body, { apiKey, baseUrl = DEFAULT_GEMINI_BASE_URL, proxySecret = "", signal, log, fetcher = fetch } = {}) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  try {
    return await callGenerateOnce(model, body, { apiKey, baseUrl: cleanBase, proxySecret, signal, fetcher });
  } catch (error) {
    if (signal?.aborted || cleanBase === DEFAULT_GEMINI_BASE_URL || !isProxyRetryable(error)) throw error;
    log?.(`[ai] proxy ${cleanBase} lỗi (${error?.status || "network"}) cho ${model}, thử trực tiếp Google`);
    return callGenerateOnce(model, body, { apiKey, baseUrl: DEFAULT_GEMINI_BASE_URL, signal, fetcher });
  }
}

async function fetchAvailableModels({ apiKey, baseUrl = DEFAULT_GEMINI_BASE_URL, proxySecret = "", signal, fetcher = fetch }) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const tryFetch = async (targetBase, secret) => {
    const res = await fetcher(geminiModelsUrl(targetBase), {
      method: "GET",
      headers: buildGeminiHeaders(apiKey, { baseUrl: targetBase, proxySecret: secret }),
      redirect: "error",
      signal,
    });
    if (!res.ok) return null;
    return parseAvailableModels(await res.json());
  };
  try {
    const viaPrimary = await tryFetch(cleanBase, proxySecret);
    if (viaPrimary) return viaPrimary;
    if (cleanBase !== DEFAULT_GEMINI_BASE_URL) {
      return (await tryFetch(DEFAULT_GEMINI_BASE_URL, "")) ?? [];
    }
    return [];
  } catch {
    if (cleanBase !== DEFAULT_GEMINI_BASE_URL && !signal?.aborted) {
      try {
        return (await tryFetch(DEFAULT_GEMINI_BASE_URL, "")) ?? [];
      } catch {
        return [];
      }
    }
    return [];
  }
}

/** Mã HTTP trả cho app: giữ 429 và 504 để còn phân biệt được từ bên ngoài. */
const httpStatus = (attempts) => (attempts.at(-1)?.kind === "slow" ? 504 : attempts.length && attempts.every((a) => a.kind === "quota") ? 429 : 502);

const digest = (text) => createHash("sha256").update(text).digest();

export function createApp({ env = process.env, generate = callModel, fetcher = fetch, limits = {}, log = console.warn } = {}) {
  const { perMinute = 10, perHour = 120, attemptMs = ATTEMPT_MS, totalMs = TOTAL_MS } = limits;
  const models = resolveModelChain(env.GEMINI_MODEL, env.GEMINI_FALLBACK_MODEL);
  const geminiBaseUrl = normalizeBaseUrl(env.GEMINI_API_BASE_URL);
  const geminiProxySecret = (env.GEMINI_PROXY_SECRET ?? "").trim();

  async function invokeWithThinkingFallback(model, makeBody, signal) {
    const opts = { apiKey: env.GEMINI_API_KEY, baseUrl: geminiBaseUrl, proxySecret: geminiProxySecret, signal, log, fetcher };
    try {
      return await generate(model, makeBody(true), opts);
    } catch (error) {
      if (!signal.aborted && isThinkingConfigError(error)) {
        log(`[ai] ${model} từ chối thinkingConfig, thử lại không kèm thinkingConfig`);
        return generate(model, makeBody(false), opts);
      }
      throw error;
    }
  }

  const app = express();
  // Chỉ tin reverse proxy nội bộ; không tin X-Forwarded-For do người gọi tự đặt.
  app.set("trust proxy", env.TRUST_PROXY || "loopback, linklocal, uniquelocal");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "blob:"],
          connectSrc: ["'self'", "https://api.github.com", "https://raw.githubusercontent.com", "https://generativelanguage.googleapis.com"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  const origins = new Set((env.ALLOWED_ORIGINS || "http://localhost:3000,http://127.0.0.1:5173").split(",").map((s) => s.trim()));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const { origin } = req.headers;
    if (origin) {
      res.vary("Origin");
      if (!origins.has(origin)) return res.status(403).json({ error: "Nguồn truy cập chưa được cho phép." });
      res.set({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      });
    }
    return req.method === "OPTIONS" ? res.sendStatus(204) : next();
  });

  app.get("/api/health", (_req, res) => res.json({ ok: true, aiConfigured: Boolean(env.GEMINI_API_KEY) }));

  const limiter = (windowMs, limit, error, keyGenerator) =>
    rateLimit({ windowMs, limit, standardHeaders: "draft-8", legacyHeaders: false, message: { error }, ...(keyGenerator && { keyGenerator }) });
  app.use("/api/ai", limiter(60_000, perMinute, "Bạn gửi hơi nhanh. Thử lại sau một phút."));
  app.use("/api/ai", limiter(3_600_000, perHour, "AI đã đạt giới hạn trong giờ này. Thử lại sau.", () => "server"));

  app.use("/api/ai", (req, res, next) => {
    if (env.AI_ACCESS_TOKEN) {
      // So sánh bản băm: độ dài token không lộ qua thời gian phản hồi.
      if (!timingSafeEqual(digest(req.headers.authorization ?? ""), digest(`Bearer ${env.AI_ACCESS_TOKEN}`))) {
        return res.status(401).json({ error: "Mã truy cập AI chưa đúng. Kiểm tra trong Cài đặt." });
      }
    }
    if (!env.GEMINI_API_KEY) return res.status(503).json({ error: "Máy chủ chưa cấu hình AI. Ghi chép thủ công vẫn dùng bình thường." });
    return next();
  });
  app.use("/api/ai", express.json({ limit: "6mb" }));

  app.post("/api/ai/health", async (_req, res) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), totalMs);
    res.on("close", () => !res.writableEnded && controller.abort());
    try {
      const [tiers, availableModels] = await Promise.all([
        Promise.all(
          models.map(async (model, index) => {
            const startedAt = Date.now();
            try {
              const out = await runChain(
                [model],
                async (m, signal) => readGenerateResponse("ping", await invokeWithThinkingFallback(m, (inc) => buildPingRequest(m, { includeThinking: inc }), signal)),
                { signal: controller.signal, attemptMs },
              );
              return { tier: index + 1, model, ok: true, latencyMs: Date.now() - startedAt, sample: out.text.slice(0, 60) };
            } catch (error) {
              const attempts = error instanceof AiChainError ? error.attempts : [];
              const { message, detail } = describeFailure(attempts, "server");
              return { tier: index + 1, model, ok: false, latencyMs: Date.now() - startedAt, error: message, detail };
            }
          }),
        ),
        generate === callModel
          ? fetchAvailableModels({ apiKey: env.GEMINI_API_KEY, baseUrl: geminiBaseUrl, proxySecret: geminiProxySecret, signal: controller.signal, fetcher })
          : Promise.resolve([]),
      ]);
      if (res.destroyed) return undefined;
      return res.json({
        ok: tiers.some((t) => t.ok),
        geminiBaseUrl,
        models,
        availableModels,
        tiers,
      });
    } finally {
      clearTimeout(timer);
    }
  });

  for (const kind of AI_KINDS) {
    app.post(`/api/ai/${kind}`, async (req, res) => {
      const payload = requestSchemas[kind].safeParse(req.body);
      if (!payload.success) return res.status(400).json({ error: "Nội dung gửi không hợp lệ hoặc quá lớn.", detail: `Trường: ${payload.error.issues[0]?.path.join(".")}` });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), totalMs);
      res.on("close", () => !res.writableEnded && controller.abort());
      try {
        const result = await runChain(
          models,
          async (model, signal) =>
            readGenerateResponse(
              kind,
              await invokeWithThinkingFallback(model, (includeThinking) => buildGenerateRequest(kind, payload.data, model, { includeThinking }), signal),
            ),
          // Ghi cả lần thử hỏng mà model sau cứu được, để nhìn log là biết fallback có đang chạy.
          { signal: controller.signal, attemptMs, onFail: (attempt) => !res.destroyed && log(`[ai] ${kind} · ${attemptLine(attempt)}${attempt.info && ` · ${attempt.info}`}`) },
        );
        return res.json(result);
      } catch (error) {
        if (res.destroyed) return undefined;
        const attempts = error?.attempts ?? [];
        if (!attempts.length) log(`[ai] ${kind} · lỗi máy chủ: ${error?.name}`);
        const { message, detail } = describeFailure(attempts, "server");
        return res.status(httpStatus(attempts)).json({ error: message, detail });
      } finally {
        clearTimeout(timer);
      }
    });
  }
  app.use("/api", (_req, res) => res.status(404).json({ error: "Không tìm thấy API." }));

  const dist = resolve(import.meta.dirname, "../dist");
  app.use(
    express.static(dist, {
      setHeaders: (res, path) =>
        res.set("Cache-Control", /[\\/]assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : "no-cache"),
    }),
  );
  app.get("/{*path}", (_req, res) => res.sendFile(resolve(dist, "index.html")));

  app.use((error, _req, res, _next) => {
    const tooLarge = error?.type === "entity.too.large";
    res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? "Nội dung gửi vượt quá 6 MB." : "Yêu cầu không hợp lệ." });
  });
  return app;
}
