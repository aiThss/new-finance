/**
 * Nguyên nhân lỗi AI và quy tắc đổi model, dùng chung cho máy chủ và chế độ key cá nhân.
 * Theo tài liệu Gemini API (mục Troubleshooting, API errors). Lỗi thật của Google có hai dạng:
 * `{error:{code:"rate_limit_exceeded",message}}` và `[{error:{code:400,status,message,details:[{reason}]}}]`.
 */

/** Mỗi model (trừ model cuối) chỉ được chừng này, để còn giờ cho model sau. */
export const ATTEMPT_MS = 20_000;
/** Tính chung cho cả chuỗi model (đủ dư để cứu khi 2 model đầu quá tải 503 hoặc chậm với ảnh nhiều dòng). */
export const TOTAL_MS = 60_000;

/** `code`: thứ sẽ thấy ở dòng chi tiết. `keyed`: phải sửa ở key hoặc dự án Google. */
export const CAUSES = {
  key: { code: "400 API_KEY_INVALID, 401", keyed: true, title: "Key Gemini không đúng", fix: "Key dán thiếu, đã bị xóa, đã hết hạn hoặc vừa tạo chưa tới 1 phút. Dán lại key lấy ở aistudio.google.com/apikey." },
  leaked: { code: "403", keyed: true, title: "Google đã khóa key vì bị lộ", fix: "Tạo key mới và đừng đưa key lên GitHub, chat hay ảnh chụp màn hình." },
  restricted: { code: "403", keyed: true, title: "Key không được phép gọi Gemini", fix: "Thường do key kiểu cũ chưa giới hạn riêng cho Gemini API (Google đã chặn loại này), key bị giới hạn theo IP, website hay ứng dụng, hoặc Generative Language API đang tắt. Tạo key mới trong AI Studio là nhanh nhất." },
  verify: { code: "403 FREE_TIER_VERIFICATION_REQUIRED", keyed: true, title: "Dự án Google của key cần xác minh", fix: "Xác minh dự án hoặc bật thanh toán trong AI Studio. Tạo key mới trong cùng dự án không giải quyết được." },
  billing: { code: "402", keyed: true, title: "Dự án Google đã hết tiền trả trước", fix: "Nạp thêm hoặc dùng key của dự án khác." },
  precondition: { code: "400 FAILED_PRECONDITION", keyed: true, title: "Dự án Google chưa đủ điều kiện", fix: "Thường do chưa bật thanh toán. Xem trạng thái dự án trong AI Studio." },
  region: { code: "400, 403", title: "Khu vực gọi không được Gemini hỗ trợ", fix: "Google xét theo IP nơi gọi. Tắt hoặc đổi VPN; nếu dùng máy chủ riêng thì đặt máy chủ ở nước được hỗ trợ." },
  quota: { code: "429", title: "Hết lượt hoặc gọi quá nhanh", fix: "Đợi một phút rồi thử lại. Nếu vẫn lỗi là đã hết lượt trong ngày, đặt lại lúc 14–15 giờ Việt Nam. Hạn mức tính theo dự án Google nên tạo thêm key không tăng lượt." },
  overload: { code: "503", title: "Model của Google đang quá tải", fix: "Không phải lỗi của bạn. Thử lại sau vài phút." },
  google: { code: "500", title: "Google gặp lỗi nội bộ", fix: "Thử lại sau vài phút." },
  model: { code: "404", title: "Model không dùng được", fix: "Model đã đổi tên, bị ngừng hoặc key này chưa được cấp. Đối chiếu danh sách model trên AI Studio." },
  slow: { code: "408, 504", title: "AI phản hồi quá lâu", fix: "Thử lại. Ảnh lớn thì cắt bớt cho nhẹ." },
  large: { code: "413", title: "Ảnh hoặc nội dung quá lớn", fix: "Cắt bớt ảnh rồi thử lại." },
  request: { code: "400", title: "Google từ chối yêu cầu vì sai tham số", fix: "Lỗi của app hoặc của tên model đã cấu hình, không phải do ảnh hay key. Chụp dòng chi tiết để sửa." },
  blocked: { code: "safety, spii…", title: "Google chặn nội dung này", fix: "Do bộ lọc an toàn hoặc có thông tin cá nhân nhạy cảm. Che số tài khoản, số giấy tờ trong ảnh rồi thử lại, hoặc nhập tay." },
  incomplete: { code: "incomplete", title: "AI trả lời dở dang", fix: "Thử lại. Nếu vẫn vậy, dùng ảnh rõ và gọn hơn." },
  noAmount: { code: "amountMinor", title: "AI không tìm thấy số tiền", fix: "Chụp rõ dòng tổng tiền, xoay ảnh cho đúng chiều, hoặc nói thêm cho AI." },
  noRows: { code: "transactions rỗng", title: "AI không tìm thấy giao dịch nào", fix: "Chụp rõ danh sách giao dịch và xoay ảnh cho đúng chiều." },
  draft: { code: "tên trường bị sai", title: "Bản nháp AI thiếu hoặc sai dữ liệu", fix: "Thử lại hoặc nhập thủ công." },
  unreadable: { code: "empty_output, not_json", title: "AI trả về dữ liệu không đọc được", fix: "Thử lại hoặc nhập thủ công." },
  network: { code: "không có mã HTTP", title: "Không kết nối được tới Google", fix: "Kiểm tra mạng, VPN hoặc trình chặn quảng cáo rồi thử lại." },
  unknown: { code: "mã khác", title: "Google trả lỗi chưa rõ", fix: "Chụp dòng chi tiết để kiểm tra." },
};

export class AiFailure extends Error {
  constructor(kind, { status = 0, code = "", info = "", retry = false } = {}) {
    super(kind);
    Object.assign(this, { kind, status, code, info, retry });
  }
}
export class AiChainError extends Error {
  constructor(attempts) {
    super("AI_CHAIN");
    this.attempts = attempts;
  }
}

/** Mã lỗi hợp lệ mới được hiện ra; chuỗi lạ bị bỏ. */
export const safeCode = (value) => (typeof value === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(value) ? value : "");

/** Gỡ thứ giống key hoặc số dự án khỏi lời của Google trước khi cho người dùng xem. */
export const scrub = (text) =>
  String(text ?? "")
    .replace(/AIza[\w-]{10,}|AQ\.[\w-]{10,}/g, "•••")
    .replace(/projects\/[\w-]+/g, "projects/•••")
    .replace(/\d{8,}/g, "•••")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);

function classify(status, code, message) {
  const text = `${code} ${message}`;
  if (/leaked/i.test(message)) return "leaked";
  if (/FREE_TIER_VERIFICATION_REQUIRED/i.test(text)) return "verify";
  if (status === 402) return "billing";
  if (status === 401 || /API_KEY_INVALID|api key (not valid|expired)/i.test(text)) return "key";
  if (/user location|(country|region).{0,40}not (supported|available)/i.test(message)) return "region";
  if (status === 403) return "restricted";
  if (/failed_precondition/i.test(code)) return "precondition";
  if (status === 404) return "model";
  if (status === 408 || status === 504) return "slow";
  if (status === 413) return "large";
  if (status === 429) return "quota";
  if (status === 503) return "overload";
  if (status >= 500) return "google";
  return status === 400 ? "request" : "unknown";
}

/** Lỗi có thể chỉ riêng model đang gọi: đổi model còn cơ may chạy được. Lỗi của key hay của yêu cầu thì không. */
const worthAnotherModel = (status) => status === 404 || status === 408 || status === 429 || status >= 500;

export function failureFromResponse(status, body) {
  let error;
  try {
    const json = JSON.parse(body);
    error = (Array.isArray(json) ? json[0] : json)?.error;
  } catch {
    // Thân rỗng hoặc trang HTML của proxy: chỉ còn mã HTTP.
  }
  const reason = Array.isArray(error?.details) ? error.details.find((d) => d?.reason)?.reason : undefined;
  const code = safeCode(reason) || safeCode(error?.code) || safeCode(error?.status);
  const info = scrub(error?.message);
  return new AiFailure(classify(status, code, info), { status, code, info, retry: worthAnotherModel(status) });
}

/** Lỗi ném ra ngoài dự tính (mất mạng, DNS…): không lấy `message` vì có thể chứa bí mật. */
function toFailure(error) {
  if (error instanceof AiFailure) return error;
  if (Number.isInteger(error?.status)) return failureFromResponse(error.status, "");
  return new AiFailure("network", { code: safeCode(error?.cause?.code) || safeCode(error?.code) });
}

/** Thử lần lượt từng model. `call(model, signal)` trả kết quả hoặc ném lỗi; hết đường thì ném AiChainError. */
export async function runChain(models, call, { signal, attemptMs = ATTEMPT_MS, onFail }) {
  const attempts = [];
  for (const [i, model] of models.entries()) {
    if (signal.aborted) break;
    const last = i === models.length - 1;
    const own = new AbortController();
    const stop = () => own.abort();
    signal.addEventListener("abort", stop);
    const timer = last ? undefined : setTimeout(stop, attemptMs);
    try {
      return await call(model, own.signal);
    } catch (error) {
      const { kind, status, code, info, retry } = own.signal.aborted ? new AiFailure("slow", { retry: true }) : toFailure(error);
      const attempt = { model, kind, status, code, info, retry };
      attempts.push(attempt);
      onFail?.(attempt);
      if (!retry) break;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  }
  throw new AiChainError(attempts);
}

export const attemptLine = ({ model, kind, status, code }) => `${[model, status && `HTTP ${status}`, code].filter(Boolean).join(" · ")}: ${CAUSES[kind].title}`;

/** `message`: nguyên nhân và cách xử lý. `detail`: từng model đã thử, kèm lời gốc của Google. */
export function describeFailure(attempts, owner) {
  const last = attempts.at(-1);
  // Lỗi không đổi model được chính là nguyên nhân; còn nếu mỗi model hỏng một kiểu thì không chọn đại một cái.
  const mixed = last?.retry && attempts.some((a) => a.kind !== last.kind);
  const cause = CAUSES[last?.kind ?? "unknown"];
  const where = owner === "server" ? " (Đang dùng GEMINI_API_KEY của máy chủ.)" : " (Đang dùng key cá nhân trong Cài đặt.)";
  const fix = last?.kind === "network" && owner === "server" ? "Kiểm tra mạng và DNS của máy chủ." : cause.fix;
  const message = mixed ? `Cả ${attempts.length} model đều không trả lời được, mỗi model một lỗi (xem bên dưới). Thử lại sau ít phút.` : `${cause.title}. ${fix}${cause.keyed ? where : ""}`;
  const seen = new Set();
  const detail = attempts.flatMap((attempt) => {
    const lines = [attemptLine(attempt)];
    if (attempt.info && !seen.has(attempt.info)) lines.push(`↳ Google: ${attempt.info}`);
    seen.add(attempt.info);
    return lines;
  });
  return { message, detail: detail.join("\n") };
}
