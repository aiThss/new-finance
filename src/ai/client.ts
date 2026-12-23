import { buildInteraction, draftSchema, MODELS, readInteraction, requestSchemas, type AiDraft, type AiKind, type AiPayload, type InsightsPayload, type ParsePayload, type ReceiptPayload } from "../../shared/ai-contract.mjs";
import { AiChainError, AiFailure, describeFailure, failureFromResponse, runChain, TOTAL_MS } from "../../shared/ai-errors.mjs";
import { isAndroid } from "../lib/platform";
import { accessToken, savedKeys, secureAi, webKey } from "./keys";

/** Máy chủ tự giới hạn ở TOTAL_MS; chờ thêm một chút để nhận được lời giải thích của nó. */
const PROXY_TIMEOUT_MS = TOTAL_MS + 5_000;
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";
const PROXY = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

/** `message`: nguyên nhân và cách xử lý. `detail`: dòng kỹ thuật để tra hoặc chụp gửi đi. */
export class AiError extends Error {
  constructor(
    message: string,
    readonly detail = "",
  ) {
    super(message);
  }
}
/** Người dùng tự bấm Hủy: không phải lỗi, không cần báo. */
export class AiCancelled extends Error {}

/** APK không khai báo máy chủ thì chỉ còn đường key cá nhân. */
export const hasProxy = Boolean(PROXY) || !isAndroid;
export const canUseAi = () => savedKeys().geminiKey || hasProxy;

type Reply = { status: number; body: string };

/** Chạy một yêu cầu có hạn giờ và hủy được. */
async function guarded<T>(signal: AbortSignal | undefined, limit: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (!navigator.onLine) throw new AiError("Bạn đang ngoại tuyến nên chưa dùng được AI. Ghi chép thủ công vẫn chạy bình thường.");
  const controller = new AbortController();
  let expired = false;
  const cancel = () => controller.abort();
  if (signal?.aborted) throw new AiCancelled();
  signal?.addEventListener("abort", cancel);
  const timer = setTimeout(() => {
    expired = true;
    cancel();
  }, limit);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (signal?.aborted) throw new AiCancelled();
    if (error instanceof AiChainError) {
      const { message, detail } = describeFailure(error.attempts, "personal");
      throw new AiError(message, detail);
    }
    if (expired) throw new AiError("AI phản hồi quá lâu. Thử lại nhé.");
    if (error instanceof AiError) throw error;
    throw new AiError("Không kết nối được tới AI. Kiểm tra mạng rồi thử lại.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

const web = async (url: string, init: RequestInit): Promise<Reply> => {
  const response = await fetch(url, { ...init, cache: "no-store", credentials: "omit", redirect: "error" });
  return { status: response.status, body: await response.text() };
};
/** Gọi Google bằng key cá nhân. Trên APK, phần native tự gắn key và chỉ gọi đúng một địa chỉ cố định. */
function google(body: string, signal: AbortSignal): Promise<Reply> {
  if (isAndroid) {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const stop = () => {
        secureAi.cancel({ id }).catch(() => {});
        reject(new Error("aborted"));
      };
      signal.addEventListener("abort", stop, { once: true });
      secureAi.request({ id, body }).then(resolve, reject);
    });
  }
  return web(`${GOOGLE}/interactions`, { method: "POST", headers: { "x-goog-api-key": webKey(), "content-type": "application/json" }, body, signal });
}

/** Một lần gọi một model. Ném AiFailure nếu Google từ chối. */
async function ask(request: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const reply = await google(JSON.stringify(request), signal);
  if (reply.status !== 200) throw failureFromResponse(reply.status, reply.body);
  try {
    return JSON.parse(reply.body);
  } catch {
    throw new AiFailure("unreadable", { status: 200, code: "not_json", retry: true });
  }
}

const invalid = () => new AiError("AI trả về dữ liệu chưa hợp lệ. Thử lại hoặc nhập thủ công.");
const NO_CONNECTION = "Chưa có kết nối AI. Thêm key Gemini của bạn để dùng.";

async function call(kind: AiKind, payload: AiPayload, signal?: AbortSignal): Promise<{ draft: AiDraft } | { text: string }> {
  if (savedKeys().geminiKey) {
    const checked = requestSchemas[kind].safeParse(payload);
    if (!checked.success) throw new AiError("Nội dung gửi không hợp lệ hoặc quá lớn.", `Trường: ${checked.error.issues[0]?.path.join(".")}`);
    return guarded(signal, TOTAL_MS, (s) => runChain(MODELS, async (model, own) => readInteraction(kind, await ask(buildInteraction(kind, payload, model), own)), { signal: s }));
  }
  if (!hasProxy) throw new AiError(NO_CONNECTION);
  const reply = await guarded(signal, PROXY_TIMEOUT_MS, async (s) => {
    const token = await accessToken();
    return web(`${PROXY}/api/ai/${kind}`, { method: "POST", headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify(payload), signal: s });
  });
  let data: { error?: unknown; detail?: unknown; draft?: unknown; text?: unknown };
  try {
    data = JSON.parse(reply.body);
  } catch {
    // Không có máy chủ thì web tĩnh trả trang HTML; còn lại là máy chủ hoặc reverse proxy đang hỏng.
    if ([200, 404, 405].includes(reply.status)) throw new AiError(NO_CONNECTION);
    throw new AiError("Máy chủ AI đang lỗi hoặc đang khởi động lại. Thử lại sau ít phút.", `Máy chủ trả HTTP ${reply.status}`);
  }
  if (reply.status !== 200) {
    throw new AiError(typeof data.error === "string" ? data.error : "Máy chủ AI báo lỗi.", typeof data.detail === "string" ? data.detail : `Máy chủ trả HTTP ${reply.status}`);
  }
  if (kind === "insights") {
    if (typeof data.text !== "string" || !data.text.trim()) throw invalid();
    return { text: data.text };
  }
  const draft = draftSchema.safeParse(data.draft);
  if (!draft.success) throw invalid();
  return { draft: draft.data };
}

export const parseTransaction = async (payload: ParsePayload, signal?: AbortSignal) => ((await call("parse-transaction", payload, signal)) as { draft: AiDraft }).draft;
export const parseReceipt = async (payload: ReceiptPayload, signal?: AbortSignal) => ((await call("receipt", payload, signal)) as { draft: AiDraft }).draft;
export const askInsights = async (payload: InsightsPayload, signal?: AbortSignal) => ((await call("insights", payload, signal)) as { text: string }).text;

export type ModelCheck = { model: string; ok: boolean; message: string; detail: string };

/** Gửi một câu rất ngắn tới từng model: biết ngay key, hạn mức và model nào dùng được. Có tính vào hạn mức. */
export const testPersonalKey = () =>
  guarded(undefined, TOTAL_MS, (signal) =>
    Promise.all(
      MODELS.map(async (model): Promise<ModelCheck> => {
        const ping = { model, input: "Trả lời đúng một chữ: OK", store: false, generation_config: { thinking_level: "low", max_output_tokens: 1024 } };
        try {
          await runChain([model], (_, own) => ask(ping, own), { signal });
          return { model, ok: true, message: "Dùng được", detail: "" };
        } catch (error) {
          if (!(error instanceof AiChainError)) throw error;
          return { model, ok: false, ...describeFailure(error.attempts, "personal") };
        }
      }),
    ),
  );
