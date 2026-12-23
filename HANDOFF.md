# HANDOFF — Túi Nhỏ (`new finance`)

## Yêu cầu người dùng gần nhất (nguyên văn)
- [x] "bạn đã có kinh nghiệm trong việc add các model api key gemini, add giúp tôi vào prj này với, tham khảo từ check-in-love"

## Trạng thái hiện tại (2026-12-23)
- Đã chuyển toàn bộ tầng gọi Gemini (shared contract, Express server, web client, Android `SecureAiPlugin.java`) từ `/v1beta/interactions` (thiếu `Api-Revision` và không khớp proxy) sang chuẩn **`/v1beta/models/{model}:generateContent`** tham khảo trực tiếp từ `D:\memory\check-in-love\apps\api\src\services\gemini-boi.ts`.
- **Chuỗi model mặc định** (`shared/ai-contract.mjs` -> `MODELS`):
  1. `gemini-4-hydrogen` (`thinkingLevel: "low"`, bỏ `temperature`/`topP`, `maxOutputTokens: 8192`)
  2. `gemini-3.6-flash` (`thinkingLevel: "minimal"`, thay `gemini-3.8-flash` hay timeout ở `check-in-love`)
  3. `gemini-3.5-flash-lite` (`thinkingLevel: "minimal"`)
  4. `gemini-3.1-flash-lite` (`thinkingLevel: "minimal"`)
  - Ngoài ra `buildGenerationConfig` hỗ trợ sẵn `gemini-helium`, `gemini-3.*`, `gemini-2.5-*` nếu người dùng cấu hình qua `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL`.
- **Tính năng đối chiếu từ `check-in-love`**:
  - Lọc bỏ `part.thought` khi đọc `candidates[0].content.parts`, tự bóc vỏ markdown ```` ```json ```` nếu có.
  - Tự thử lại 1 lần **không kèm `thinkingConfig`** khi Google trả HTTP 400 liên quan `thinking` (`isThinkingConfigError`) cho cả máy chủ và key cá nhân.
  - Máy chủ (`server/app.mjs`) hỗ trợ **`GEMINI_API_BASE_URL`** (vd: `https://gemini-proxy.aiths.cloud`) + **`GEMINI_PROXY_SECRET`** (header `x-proxy-secret`, chỉ gửi tới proxy tùy chỉnh, không bao giờ gửi tới Google trực tiếp) + tự lùi sang `https://generativelanguage.googleapis.com` khi proxy gặp 502/504/403/lỗi mạng.
  - Máy chủ hỗ trợ cả `GEMINI_MODEL` (danh sách phẩy) lẫn `GEMINI_FALLBACK_MODEL` và thêm endpoint chẩn đoán **`POST /api/ai/health`** (kiểm tra từng tầng model + gọi `GET /v1beta/models?pageSize=100`, không lộ key).
  - Android `SecureAiPlugin.java` nâng cấp gọi `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` có whitelist ký tự tên model (`[a-zA-Z0-9._-]{1,80}`, chặn `..`), giữ nguyên mã hóa Android Keystore và xóa key khỏi error stream.

## Lệnh build & kiểm tra
```powershell
Set-Location 'd:\memory\new finance'
npm run check   # typecheck + eslint + vitest + node:test server + version check
npm run build   # build PWA/web vào dist/
```

## Lưu ý / Gotchas
- Trên Windows, luôn chạy `npm run test` / `npm run check` với working directory là `d:\memory\new finance` (không chạy `npm --prefix` từ thư mục khác vì Vitest v5 bị lỗi resolve runner).
- Không đặt bí mật (`GEMINI_API_KEY`, `GEMINI_PROXY_SECRET`) vào biến `VITE_*` hay commit file `.env`.
- Khi deploy Dokploy, điền `GEMINI_API_KEY` (và tùy chọn `GEMINI_API_BASE_URL=https://gemini-proxy.aiths.cloud`, `GEMINI_PROXY_SECRET=...`) vào `.env` hoặc biến môi trường Dokploy.
- Nếu cần phát hành APK mới (vì `SecureAiPlugin.java` đã đổi sang `:generateContent`), chạy `npm run version:bump patch` -> `npm run apk` -> `npm run release`.
