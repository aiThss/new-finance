import { buildInteraction, draftSchema, MODELS, readInteraction, type AiDraft, type AiKind, type AiPayload, type InsightsPayload, type ParsePayload, type ReceiptPayload } from "../../shared/ai-contract.mjs";
import { isAndroid } from "../lib/platform";
import { accessToken, savedKeys, secureAi, webKey } from "./keys";

const TIMEOUT_MS = 28_000;
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";
const PROXY = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

export class AiError extends Error {}
/** Người dùng tự bấm Hủy: không phải lỗi, không cần báo. */
export class AiCancelled extends Error {}

/** APK không khai báo máy chủ thì chỉ còn đường key cá nhân. */
export const hasProxy = Boolean(PROXY) || !isAndroid;
export const canUseAi = () => savedKeys().geminiKey || hasProxy;

type Reply = { status: number; body: string };

/** Chạy một yêu cầu có hạn giờ và hủy được. */
async function guarded(signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<Reply>): Promise<Reply> {
  if (!navigator.onLine) throw new AiError("Bạn đang ngoại tuyến nên chưa dùng được AI. Ghi chép thủ công vẫn chạy bình thường.");
  const controller = new AbortController();
  let expired = false;
  const cancel = () => controller.abort();
  if (signal?.aborted) throw new AiCancelled();
  signal?.addEventListener("abort", cancel);
  const timer = setTimeout(() => {
    expired = true;
    cancel();
  }, TIMEOUT_MS);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (signal?.aborted) throw new AiCancelled();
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
/** Gọi Google bằng key cá nhân. Trên APK, phần native tự gắn key và chỉ gọi đúng hai địa chỉ cố định. */
function google(path: "interactions" | "models", body: string | undefined, signal: AbortSignal): Promise<Reply> {
  if (isAndroid) {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => {
        secureAi.cancel({ id }).catch(() => {});
        reject(new Error("aborted"));
      });
      secureAi.request({ id, path, ...(body ? { body } : { model: MODELS[0] }) }).then(resolve, reject);
    });
  }
  const headers = { "x-goog-api-key": webKey() };
  return body
    ? web(`${GOOGLE}/interactions`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body, signal })
    : web(`${GOOGLE}/models/${MODELS[0]}`, { headers, signal });
}

/** Gọi model ưu tiên trước, hết lượt (429) thì sang model kế. Mọi lần thử dùng chung một hạn giờ. */
async function firstAvailable(kind: AiKind, payload: AiPayload, signal: AbortSignal): Promise<Reply> {
  let reply: Reply = { status: 429, body: "" };
  for (const model of MODELS) {
    if (signal.aborted) throw new Error("aborted");
    reply = await google("interactions", JSON.stringify(buildInteraction(kind, payload, model)), signal);
    if (reply.status !== 429) break;
  }
  return reply;
}

function personalKeyError(status: number): AiError {
  if ([400, 401, 403].includes(status)) return new AiError("Key Gemini chưa đúng hoặc chưa được cấp quyền. Kiểm tra trong Cài đặt.");
  if (status === 429) return new AiError("Key đã hết lượt ở mọi model hoặc gọi quá nhanh. Thử lại sau ít phút.");
  return new AiError("AI tạm thời không khả dụng. Dữ liệu của bạn không bị ảnh hưởng.");
}
const invalid = () => new AiError("AI trả về dữ liệu chưa hợp lệ. Thử lại hoặc nhập thủ công.");

async function call(kind: AiKind, payload: AiPayload, signal?: AbortSignal): Promise<{ draft: AiDraft } | { text: string }> {
  if (savedKeys().geminiKey) {
    const reply = await guarded(signal, (s) => firstAvailable(kind, payload, s));
    if (reply.status !== 200) throw personalKeyError(reply.status);
    try {
      return readInteraction(kind, JSON.parse(reply.body));
    } catch {
      throw invalid();
    }
  }
  if (!hasProxy) throw new AiError("Chưa có kết nối AI. Thêm key Gemini của bạn để dùng.");
  const reply = await guarded(signal, async (s) => {
    const token = await accessToken();
    return web(`${PROXY}/api/ai/${kind}`, { method: "POST", headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify(payload), signal: s });
  });
  let data: { error?: string; draft?: unknown; text?: unknown };
  try {
    data = JSON.parse(reply.body);
  } catch {
    throw new AiError("Chưa có kết nối AI. Thêm key Gemini của bạn để dùng.");
  }
  if (reply.status !== 200) throw new AiError(typeof data.error === "string" ? data.error : "AI tạm thời không khả dụng. Dữ liệu của bạn không bị ảnh hưởng.");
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

/** Gọi thử một yêu cầu đọc thông tin model: không tốn lượt tạo nội dung. */
export async function testPersonalKey() {
  const reply = await guarded(undefined, (s) => google("models", undefined, s));
  if (reply.status !== 200) throw personalKeyError(reply.status);
}
