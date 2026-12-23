/**
 * Thử lời nhắc "nhiều giao dịch" với ảnh thật mà không cần mở app:
 *   npm run ai:batch -- anh.png "2 khoản trừ là ăn trưa, đổ xăng. 3 khoản cộng là lương, trả nợ, bán đồ"
 * Đi qua đúng máy chủ (đổi model, proxy, kiểm tra dữ liệu) nên kết quả giống trong app. Cần GEMINI_API_KEY trong .env.
 * Khác app một điểm: ảnh được gửi nguyên cỡ, không thu nhỏ, nên tối đa khoảng 3 MB.
 */
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { createApp } from "../server/app.mjs";

const [file = "", hint = ""] = process.argv.slice(2);
const mimeType = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" }[extname(file).toLowerCase()];
if (!mimeType) {
  console.error('Cách dùng: npm run ai:batch -- <ảnh .jpg|.png|.webp> "lời kể"');
  process.exit(1);
}

const payload = {
  image: (await readFile(file)).toString("base64"),
  mimeType,
  ...(hint.trim() && { hint: hint.trim() }),
  context: {
    now: new Date(Date.now() + 7 * 3_600_000).toISOString().replace("Z", "+07:00"),
    timezone: "Asia/Ho_Chi_Minh",
    accounts: ["Tiền mặt", "Vietcombank", "MoMo"],
    categories: ["Ăn uống", "Cà phê", "Di chuyển", "Mua sắm", "Gia đình", "Tiền nhà", "Điện nước", "Giải trí", "Sức khỏe", "Học tập", "Quà tặng", "Du lịch", "Khác", "Lương", "Thưởng", "Thu nhập khác"],
  },
};

const server = createApp({ env: { ...process.env, AI_ACCESS_TOKEN: "" } }).listen(0, "127.0.0.1", async () => {
  const startedAt = Date.now();
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/batch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json();
    if (!response.ok) {
      console.error(`HTTP ${response.status}: ${data.error}\n${data.detail ?? ""}`);
      process.exitCode = 1;
      return;
    }
    console.table(
      data.drafts.map((d) => ({ loại: d.type, số_tiền: d.amountMinor, nội_dung: d.title, danh_mục: d.suggestedCategory, ví: d.suggestedAccount, lúc: d.occurredAt, tin_cậy: d.confidence })),
    );
    console.log(`${data.drafts.length} khoản, bỏ qua ${data.skipped}, mất ${((Date.now() - startedAt) / 1000).toFixed(1)} giây.`);
  } finally {
    server.close();
  }
});
