import { createHash, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { AI_KINDS, buildInteraction, readInteraction, requestSchemas } from "../shared/ai-contract.mjs";

/** Tính chung cho cả chuỗi model, không phải từng model. */
const TIMEOUT_MS = 25_000;
/** Ưu tiên từ trái sang phải; mỗi model có hạn mức riêng nên model trước hết lượt thì model sau vẫn chạy. */
const MODELS = "gemini-4-hydrogen,gemini-3.8-flash,gemini-3.5-flash-lite";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";

/** Gọi model. Lỗi mang theo `status`, không bao giờ mang nội dung phản hồi gốc. */
async function callModel(body, { apiKey, signal }) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(body),
    redirect: "error",
    signal,
  });
  if (!response.ok) throw Object.assign(new Error("UPSTREAM"), { status: response.status });
  return response.json();
}

/** Thử lần lượt từng model. Chỉ nhảy sang model kế khi gặp 429; lỗi khác trả về ngay. */
async function firstAvailable(models, call) {
  for (const [i, model] of models.entries()) {
    try {
      return await call(model);
    } catch (error) {
      if (error?.status !== 429 || i === models.length - 1) throw error;
    }
  }
}

const digest = (text) => createHash("sha256").update(text).digest();

export function createApp({ env = process.env, generate = callModel, limits = {} } = {}) {
  const { perMinute = 10, perHour = 120 } = limits;
  const models = (env.GEMINI_MODEL?.trim() || MODELS).split(",").map((s) => s.trim()).filter(Boolean);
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

  for (const kind of AI_KINDS) {
    app.post(`/api/ai/${kind}`, async (req, res) => {
      const payload = requestSchemas[kind].safeParse(req.body);
      if (!payload.success) return res.status(400).json({ error: "Nội dung gửi không hợp lệ hoặc quá lớn." });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      res.on("close", () => !res.writableEnded && controller.abort());
      try {
        const raw = await firstAvailable(models, (model) =>
          generate(buildInteraction(kind, payload.data, model), { apiKey: env.GEMINI_API_KEY, signal: controller.signal }),
        );
        let result;
        try {
          result = readInteraction(kind, raw);
        } catch {
          return res.status(502).json({ error: "AI trả về dữ liệu chưa hợp lệ. Thử lại hoặc nhập thủ công." });
        }
        return res.json(result);
      } catch (error) {
        if (res.destroyed) return undefined;
        if (controller.signal.aborted) return res.status(504).json({ error: "AI phản hồi quá lâu. Thử lại nhé." });
        if (error?.status === 429) return res.status(429).json({ error: "AI đang bận. Thử lại sau ít phút." });
        return res.status(502).json({ error: "AI tạm thời không khả dụng. Dữ liệu của bạn không bị ảnh hưởng." });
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
